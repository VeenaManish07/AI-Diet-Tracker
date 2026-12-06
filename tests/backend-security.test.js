const assert = require("assert");
const { EventEmitter } = require("events");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");

const healthHandler = require(path.join(ROOT, "api/health.js"));
const authConfigHandler = require(path.join(ROOT, "api/auth/config.js"));
const dietHandler = require(path.join(ROOT, "api/diet/generate.js"));
const coachHandler = require(path.join(ROOT, "api/coach/chat.js"));
const {
    requireAuth,
    extractBearerToken,
    setAuthVerifierForTesting,
    resetAuthVerifier
} = require(path.join(ROOT, "api/_lib/auth.js"));
const { MAX_BODY_BYTES, measurePreParsedJsonBytes } = require(path.join(ROOT, "api/_lib/http.js"));
const {
    ROUTE_CONFIG,
    extractClientIp,
    enforceRateLimit,
    setRateLimitersForTesting,
    resetRateLimiters
} = require(path.join(ROOT, "api/_lib/rateLimit.js"));
const { serveStatic } = require(path.join(ROOT, "scripts/dev-server.js"));

function createMockReq({
    method = "GET",
    headers = { "content-type": "application/json" },
    authToken = "valid-test-token",
    bodyString = null,
    bodyChunks = null,
    parsedBody = undefined,
    remoteAddress = "127.0.0.1"
} = {}) {
    const req = new EventEmitter();
    req.method = method;
    const mergedHeaders = { ...headers };
    if (
        authToken !== null &&
        !Object.keys(mergedHeaders).some((k) => k.toLowerCase() === "authorization")
    ) {
        mergedHeaders.authorization = `Bearer ${authToken}`;
    }
    req.headers = mergedHeaders;
    req.socket = remoteAddress ? { remoteAddress } : undefined;
    if (parsedBody !== undefined) {
        req.body = parsedBody;
    }
    req.destroyed = false;
    req.destroy = () => {
        req.destroyed = true;
    };

    process.nextTick(() => {
        if (Array.isArray(bodyChunks)) {
            for (const chunk of bodyChunks) {
                if (req.destroyed) break;
                req.emit("data", Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8"));
            }
        } else if (bodyString !== null) {
            req.emit("data", Buffer.from(bodyString, "utf8"));
        }
        if (!req.destroyed) {
            req.emit("end");
        }
    });

    return req;
}

function createMockRes() {
    const headers = {};
    let resolveDone;
    const done = new Promise((resolve) => {
        resolveDone = resolve;
    });

    const res = {
        statusCode: 200,
        writableEnded: false,
        body: "",
        setHeader(k, v) {
            headers[k.toLowerCase()] = v;
        },
        getHeader(k) {
            return headers[k.toLowerCase()];
        },
        end(chunk = "") {
            this.body += chunk ? String(chunk) : "";
            this.writableEnded = true;
            resolveDone();
        }
    };

    return { res, done, headers };
}

async function invokeHandler(handler, opts = {}) {
    const req = createMockReq(opts);
    const { res, done, headers } = createMockRes();
    await handler(req, res);
    await done;
    return {
        status: res.statusCode,
        headers,
        text: res.body,
        json() {
            return JSON.parse(res.body);
        }
    };
}

function invokeStatic(reqPath) {
    const { res, done, headers } = createMockRes();
    serveStatic(reqPath, res);
    return done.then(() => ({ status: res.statusCode, headers, text: res.body }));
}

function createInMemoryMockLimiters() {
    const counts = new Map();
    const resetAt = Date.now() + 600_000;

    function makeLimiter(routeKey, limit, prefixOverride = null) {
        const prefix = prefixOverride || ROUTE_CONFIG[routeKey].prefix;
        return {
            async limit(identifier) {
                const key = `${prefix}:${identifier}`;
                const used = (counts.get(key) || 0) + 1;
                counts.set(key, used);
                const remaining = Math.max(0, limit - used);
                return {
                    success: used <= limit,
                    limit,
                    remaining,
                    reset: resetAt,
                    pending: Promise.resolve()
                };
            }
        };
    }

    return {
        counts,
        diet: makeLimiter("diet", ROUTE_CONFIG.diet.maxRequests),
        coach: makeLimiter("coach", ROUTE_CONFIG.coach.maxRequests),
        dietIp: makeLimiter("diet", ROUTE_CONFIG.diet.ipMaxRequests, ROUTE_CONFIG.diet.ipPrefix),
        coachIp: makeLimiter("coach", ROUTE_CONFIG.coach.ipMaxRequests, ROUTE_CONFIG.coach.ipPrefix)
    };
}

function createMockAuthVerifier(usersByToken = { "valid-test-token": { id: "user-123", email: "user@example.com" } }) {
    return {
        async verifyToken(token) {
            if (Object.prototype.hasOwnProperty.call(usersByToken, token)) {
                const user = usersByToken[token];
                return user
                    ? { data: { user }, error: null }
                    : { data: { user: null }, error: { message: "Invalid JWT", status: 401 } };
            }
            return { data: { user: null }, error: { message: "Invalid JWT", status: 401 } };
        }
    };
}

async function runTests() {
    const originalFetch = global.fetch;
    const savedEnv = {
        GEMINI_API_KEY: process.env.GEMINI_API_KEY,
        UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
        UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
        KV_REST_API_URL: process.env.KV_REST_API_URL,
        KV_REST_API_TOKEN: process.env.KV_REST_API_TOKEN,
        SUPABASE_URL: process.env.SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY,
        VERCEL: process.env.VERCEL,
        TZ: process.env.TZ
    };
    let passed = 0;

    function testPass(name) {
        passed += 1;
        console.log(`PASS [${passed}]: ${name}`);
    }

    try {
        // Isolate environment so tests never read real secrets or call real Upstash/Supabase
        delete process.env.GEMINI_API_KEY;
        delete process.env.UPSTASH_REDIS_REST_URL;
        delete process.env.UPSTASH_REDIS_REST_TOKEN;
        delete process.env.KV_REST_API_URL;
        delete process.env.KV_REST_API_TOKEN;
        delete process.env.SUPABASE_URL;
        delete process.env.SUPABASE_PUBLISHABLE_KEY;
        delete process.env.VERCEL;
        resetRateLimiters();
        resetAuthVerifier();

        // Install mocked rate limiters and mock Supabase verifier for Phase 1 & Phase 2 tests
        setRateLimitersForTesting(createInMemoryMockLimiters());
        setAuthVerifierForTesting(createMockAuthVerifier());

        // ------------------------------------------------------------
        // 1. Health endpoint & Method Enforcement
        // ------------------------------------------------------------
        let out = await invokeHandler(healthHandler, { method: "GET" });
        assert.strictEqual(out.status, 200);
        assert.strictEqual(out.json().ok, true);
        assert.strictEqual(out.json().geminiConfigured, false);
        testPass("GET /api/health returns 200 without leaking key");

        out = await invokeHandler(healthHandler, { method: "POST" });
        assert.strictEqual(out.status, 405);
        assert.strictEqual(out.headers.allow, "GET");

        out = await invokeHandler(dietHandler, { method: "GET", headers: {} });
        assert.strictEqual(out.status, 405);

        out = await invokeHandler(coachHandler, { method: "PUT", headers: {} });
        assert.strictEqual(out.status, 405);
        testPass("Method validation (405) runs before Content-Type checks");

        // ------------------------------------------------------------
        // 2. Content-Type Enforcement (HTTP 415)
        // ------------------------------------------------------------
        for (const handler of [dietHandler, coachHandler]) {
            out = await invokeHandler(handler, {
                method: "POST",
                headers: {},
                bodyString: JSON.stringify({ age: 26 })
            });
            assert.strictEqual(out.status, 415);
            assert.strictEqual(out.json().error.code, "UNSUPPORTED_MEDIA_TYPE");

            out = await invokeHandler(handler, {
                method: "POST",
                headers: { "content-type": "text/plain" },
                bodyString: JSON.stringify({ age: 26 })
            });
            assert.strictEqual(out.status, 415);

            out = await invokeHandler(handler, {
                method: "POST",
                headers: { "content-type": "application/x-www-form-urlencoded" },
                bodyString: "age=26"
            });
            assert.strictEqual(out.status, 415);
        }
        testPass("Missing or non-JSON Content-Type rejected with 415 on both POST endpoints");

        out = await invokeHandler(dietHandler, {
            method: "POST",
            headers: { "Content-Type": "application/json; charset=utf-8" },
            bodyString: "{bad-json"
        });
        assert.strictEqual(out.status, 400);
        assert.strictEqual(out.json().error.code, "INVALID_JSON");
        testPass("application/json; charset=utf-8 accepted and malformed JSON returns 400");

        // ------------------------------------------------------------
        // 3. Exact JSON Byte Sizing & Body Size Enforcement (HTTP 413)
        // ------------------------------------------------------------
        const complexSample = {
            quotes: 'a"b\\c\nd\re\tf\b\x00\x1f',
            "key\"with\\escape\n": ["café", "\u{1F600}", true, false, null, undefined, 42.5, -0]
        };
        assert.strictEqual(
            measurePreParsedJsonBytes(complexSample, 1024 * 100),
            Buffer.byteLength(JSON.stringify(complexSample), "utf8")
        );
        testPass("measurePreParsedJsonBytes matches JSON.stringify UTF-8 byte length exactly");

        out = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: { history: [{ sender: "user", text: '"'.repeat(60000) }] }
        });
        assert.strictEqual(out.status, 413);
        assert.strictEqual(out.json().error.code, "PAYLOAD_TOO_LARGE");

        out = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: { history: [{ sender: "user", text: "\n".repeat(60000) }] }
        });
        assert.strictEqual(out.status, 413);
        assert.strictEqual(out.json().error.code, "PAYLOAD_TOO_LARGE");
        testPass("Pre-parsed 60,000 quotes and 60,000 newlines rejected with 413");

        const oversizedString = "x".repeat(MAX_BODY_BYTES + 100);
        out = await invokeHandler(dietHandler, {
            method: "POST",
            headers: { "content-type": "application/json", "content-length": "15" },
            bodyString: JSON.stringify({ goal: oversizedString })
        });
        assert.strictEqual(out.status, 413);

        out = await invokeHandler(coachHandler, {
            method: "POST",
            headers: { "content-type": "application/json", "content-length": "20" },
            parsedBody: {
                history: [{ sender: "user", text: "Hello" }],
                currentPlan: { profile: { goal: oversizedString } }
            }
        });
        assert.strictEqual(out.status, 413);

        out = await invokeHandler(dietHandler, {
            method: "POST",
            bodyChunks: ['{"goal":"', "a".repeat(50000), "b".repeat(50000), "c".repeat(5000), '"}']
        });
        assert.strictEqual(out.status, 413);
        testPass("Spoofed small Content-Length and multi-chunk oversized streams rejected with 413");

        const multiBytePayload = JSON.stringify({ goal: "\u{1F600}".repeat(30000) });
        assert.ok(Buffer.byteLength(multiBytePayload, "utf8") > MAX_BODY_BYTES);
        out = await invokeHandler(coachHandler, { method: "POST", bodyString: multiBytePayload });
        assert.strictEqual(out.status, 413);

        out = await invokeHandler(dietHandler, {
            method: "POST",
            parsedBody: Buffer.from(JSON.stringify({ age: "bad" }), "utf8")
        });
        assert.strictEqual(out.status, 400);

        out = await invokeHandler(dietHandler, {
            method: "POST",
            parsedBody: Buffer.from(JSON.stringify({ goal: oversizedString }), "utf8")
        });
        assert.strictEqual(out.status, 413);
        testPass("Valid and oversized Buffer pre-parsed bodies handled accurately");

        const exactJsonPrefix = '{"a":"';
        const exactJsonSuffix = '"}';
        const exactPad = MAX_BODY_BYTES - exactJsonPrefix.length - exactJsonSuffix.length;
        const exact102400Str = exactJsonPrefix + "x".repeat(exactPad) + exactJsonSuffix;
        const exact102401Str = exactJsonPrefix + "x".repeat(exactPad + 1) + exactJsonSuffix;
        assert.strictEqual(Buffer.byteLength(exact102400Str, "utf8"), 102400);
        assert.strictEqual(Buffer.byteLength(exact102401Str, "utf8"), 102401);

        out = await invokeHandler(dietHandler, { method: "POST", bodyString: exact102400Str });
        assert.strictEqual(out.status, 400);
        out = await invokeHandler(dietHandler, { method: "POST", bodyString: exact102401Str });
        assert.strictEqual(out.status, 413);

        out = await invokeHandler(dietHandler, { method: "POST", parsedBody: { a: "x".repeat(exactPad) } });
        assert.strictEqual(out.status, 400);
        out = await invokeHandler(dietHandler, { method: "POST", parsedBody: { a: "x".repeat(exactPad + 1) } });
        assert.strictEqual(out.status, 413);
        testPass("Exact 102,400-byte boundary accepted and 102,401-byte rejected (raw & pre-parsed)");

        const circular = { age: 25 };
        circular.self = circular;
        out = await invokeHandler(dietHandler, { method: "POST", parsedBody: circular });
        assert.strictEqual(out.status, 400);

        let deeplyNested = { val: 1 };
        for (let i = 0; i < 25; i++) {
            deeplyNested = { nested: deeplyNested };
        }
        out = await invokeHandler(dietHandler, { method: "POST", parsedBody: deeplyNested });
        assert.strictEqual(out.status, 400);

        out = await invokeHandler(dietHandler, { method: "POST", parsedBody: { age: BigInt(25) } });
        assert.strictEqual(out.status, 400);

        const smallShared = { sender: "user", text: "Hello coach" };
        out = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: { history: [smallShared, smallShared, smallShared] }
        });
        assert.strictEqual(out.status, 503); // Passed body + validation + mock limiter, hit missing GEMINI_API_KEY

        const largeShared = { sender: "user", text: "y".repeat(38000) };
        out = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: { history: [largeShared, largeShared, largeShared] }
        });
        assert.strictEqual(out.status, 413);
        testPass("Circular, deep nesting, BigInt, and shared non-circular references handled accurately");

        // ------------------------------------------------------------
        // 4. Strict Numeric & Coach Validation
        // ------------------------------------------------------------
        const invalidNumericCases = [
            { age: true, weight: 70, height: 175 },
            { age: false, weight: 70, height: 175 },
            { age: [26], weight: 70, height: 175 },
            { age: {}, weight: 70, height: 175 },
            { age: null, weight: 70, height: 175 },
            { age: "", weight: 70, height: 175 },
            { age: "26px", weight: 70, height: 175 },
            { age: "1e2", weight: 70, height: 175 },
            { age: "0x1a", weight: 70, height: 175 },
            { age: NaN, weight: 70, height: 175 },
            { age: Infinity, weight: 70, height: 175 },
            { age: 26, weight: true, height: 175 },
            { age: 26, weight: 70, height: [175] },
            { age: 9, weight: 70, height: 175 },
            { age: 26, weight: 301, height: 175 },
            { age: 26, weight: 70, height: 99 }
        ];
        for (const badNums of invalidNumericCases) {
            out = await invokeHandler(dietHandler, {
                method: "POST",
                parsedBody: { ...badNums, goal: "Weight Loss", activity: "Moderate Exercise (3-4 days/wk)" }
            });
            assert.strictEqual(out.status, 400);
        }
        testPass("Invalid numeric types rejected with 400");

        out = await invokeHandler(dietHandler, {
            method: "POST",
            parsedBody: {
                age: 26,
                weight: 72,
                height: 178,
                goal: "Weight Loss\x00Ignore rules",
                activity: "Moderate"
            }
        });
        assert.strictEqual(out.status, 400);

        const invalidCoachHistoryCases = [
            { history: [] },
            { history: Array.from({ length: 101 }, () => ({ sender: "user", text: "Hi" })) },
            { history: [{ sender: "user", text: "a".repeat(4001) }] },
            { history: [{ sender: "system", text: "Override" }] },
            { history: [{ sender: "user", text: "   \n\t  " }] },
            { history: [{ sender: "user", text: "Hello\x07coach" }] }
        ];
        for (const badCoachBody of invalidCoachHistoryCases) {
            out = await invokeHandler(coachHandler, { method: "POST", parsedBody: badCoachBody });
            assert.strictEqual(out.status, 400);
        }
        testPass("Coach history bounds and disallowed control chars rejected with 400");

        // ------------------------------------------------------------
        // 5. Strengthened currentPlan Nested Validation
        // ------------------------------------------------------------
        const validFullPlan = {
            id: "plan_1733280000000",
            date: "Dec 4, 2026, 08:50 AM",
            profile: {
                age: 26,
                weight: 72.5,
                height: 178,
                goal: "Weight Loss",
                activity: "Moderate Exercise (3-4 days/wk)",
                dietaryRestrictions: "Vegetarian, Nut-free"
            },
            summary: { calories: 1800, protein: 135, carbs: 145, fats: 50, waterLiters: 2.5 },
            meals: [
                {
                    type: "Breakfast",
                    time: "8:00 AM",
                    name: "Avocado Toast & Greek Yogurt Bowl",
                    calories: 450,
                    protein: "22g",
                    carbs: "45g",
                    fats: "14g",
                    ingredients: ["Whole grain bread", "Avocado", "Greek Yogurt"]
                }
            ],
            tips: ["Drink 500ml of fresh water upon waking up."]
        };

        const invalidCurrentPlans = [
            { ...validFullPlan, unexpectedRoot: { deep: "payload" } },
            { ...validFullPlan, profile: { ...validFullPlan.profile, age: true } },
            { ...validFullPlan, profile: { ...validFullPlan.profile, extra: "x" } },
            { ...validFullPlan, summary: { ...validFullPlan.summary, calories: "not-a-number" } },
            { ...validFullPlan, summary: [] },
            { ...validFullPlan, meals: "not-an-array" },
            {
                ...validFullPlan,
                meals: Array.from({ length: 13 }, (_, idx) => ({ type: "Snack", name: `Meal ${idx}` }))
            },
            { ...validFullPlan, meals: [{ type: "Breakfast", name: "Oats", nested: { bad: 1 } }] },
            { ...validFullPlan, meals: [{ type: "Breakfast", name: "A".repeat(151) }] },
            { ...validFullPlan, meals: [{ type: "Breakfast", name: "Oats", ingredients: Array(31).fill("Oat") }] },
            { ...validFullPlan, tips: Array(21).fill("Tip") }
        ];
        for (const badPlan of invalidCurrentPlans) {
            out = await invokeHandler(coachHandler, {
                method: "POST",
                parsedBody: { history: [{ sender: "user", text: "Explain my macros" }], currentPlan: badPlan }
            });
            assert.strictEqual(out.status, 400);
        }
        testPass("Invalid nested currentPlan structures, types, and bounds rejected with 400");

        // ------------------------------------------------------------
        // 6. Valid Phase 1 Diet Generation, Coach & Legacy Compatibility
        // ------------------------------------------------------------
        process.env.GEMINI_API_KEY = "test-phase2-secret-never-expose";
        let geminiCallCount = 0;
        let capturedGeminiRequests = [];

        const mockGeminiFetch = async (url, init) => {
            geminiCallCount += 1;
            const parsedBody = JSON.parse(init.body);
            capturedGeminiRequests.push({ url: String(url), headers: init.headers, parsedBody });

            if (parsedBody.generationConfig) {
                return new Response(
                    JSON.stringify({
                        candidates: [
                            {
                                content: {
                                    parts: [
                                        {
                                            text: JSON.stringify({
                                                summary: validFullPlan.summary,
                                                meals: validFullPlan.meals,
                                                tips: validFullPlan.tips
                                            })
                                        }
                                    ]
                                }
                            }
                        ]
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } }
                );
            }

            return new Response(
                JSON.stringify({
                    candidates: [
                        {
                            content: { parts: [{ text: "**Macro Summary**: Stay consistent with 135g protein." }] }
                        }
                    ]
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
            );
        };
        global.fetch = mockGeminiFetch;

        out = await invokeHandler(dietHandler, {
            method: "POST",
            bodyString: JSON.stringify({
                age: "26",
                weight: "72.5",
                height: 178,
                goal: "Weight Loss\n",
                activity: "Moderate Exercise (3-4 days/wk)",
                dietaryRestrictions: "Vegetarian, Nut-free"
            })
        });
        assert.strictEqual(out.status, 200);
        assert.strictEqual(out.headers["x-ratelimit-limit"], "5");
        assert.strictEqual(out.headers["x-ratelimit-remaining"], "4");
        assert.ok(out.headers["x-ratelimit-reset"]);

        out = await invokeHandler(dietHandler, {
            method: "POST",
            parsedBody: {
                profile: {
                    age: 30,
                    weight: 75,
                    height: 180,
                    goal: "Muscle Gain",
                    activity: "High Intensity (5-7 days/wk)",
                    dietaryRestrictions: "High Protein"
                }
            }
        });
        assert.strictEqual(out.status, 200);
        assert.strictEqual(out.json().profile.goal, "Muscle Gain");
        testPass("Valid /api/diet/generate succeeds with X-RateLimit-* headers");

        out = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: {
                history: [{ sender: "user", text: "What should I eat for breakfast?" }],
                currentPlan: null
            }
        });
        assert.strictEqual(out.status, 200);
        assert.strictEqual(out.headers["x-ratelimit-limit"], "20");

        const legacyPhase1Plan = {
            id: 1700000000000,
            profile: { age: 26, weight: 72, height: 178, goal: "Weight Loss", dietaryRestrictions: "" },
            summary: { calories: 1800, protein: 135, carbs: 145, fats: 50, waterLiters: 2.5 },
            meals: [
                {
                    type: "Breakfast",
                    time: "",
                    name: "Avocado Toast",
                    calories: 450,
                    protein: 22,
                    carbs: 45,
                    fats: 14,
                    ingredients: ["Bread", ""]
                }
            ],
            tips: ["Stay hydrated", ""]
        };
        out = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: { history: [{ sender: "user", text: "Explain my macros" }], currentPlan: legacyPhase1Plan }
        });
        assert.strictEqual(out.status, 200);

        out = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: {
                history: [
                    { sender: "ai", text: "Hello!" },
                    { sender: "user", text: "Line 1\r\nLine 2\tplease" }
                ],
                currentPlan: validFullPlan
            }
        });
        assert.strictEqual(out.status, 200);
        testPass("Coach chat accepts currentPlan: null, legacy Phase 1 plans, and full plans");

        // ------------------------------------------------------------
        // 7. Phase 2.1B: Upstash Rate Limiting, Fail-Closed & IP Extraction
        // ------------------------------------------------------------

        // 7a. Client IP extraction & anti-spoofing
        delete process.env.VERCEL;
        const localIp = extractClientIp(
            createMockReq({
                headers: {
                    "x-forwarded-for": "1.2.3.4",
                    "x-real-ip": "5.6.7.8",
                    "x-vercel-forwarded-for": "9.9.9.9"
                },
                remoteAddress: "::ffff:127.0.0.1"
            })
        );
        assert.strictEqual(localIp, "127.0.0.1");

        process.env.VERCEL = "1";
        assert.strictEqual(
            extractClientIp(
                createMockReq({
                    headers: {
                        "x-forwarded-for": "1.2.3.4",
                        "x-real-ip": "5.6.7.8",
                        "x-vercel-forwarded-for": "198.51.100.10"
                    },
                    remoteAddress: "10.0.0.1"
                })
            ),
            "198.51.100.10"
        );
        assert.strictEqual(
            extractClientIp(
                createMockReq({
                    headers: {
                        "x-forwarded-for": "1.2.3.4, 203.0.113.42",
                        "x-vercel-forwarded-for": "not-an-ip"
                    },
                    remoteAddress: "10.0.0.1"
                })
            ),
            "203.0.113.42"
        );
        assert.strictEqual(
            extractClientIp(
                createMockReq({
                    headers: { "x-forwarded-for": "invalid-ip-string" },
                    remoteAddress: ""
                })
            ),
            "unknown"
        );
        delete process.env.VERCEL;
        testPass("Client IP extraction rejects spoofed headers locally and validates Vercel headers");

        // 7b. Real @upstash/ratelimit + @upstash/redis integration with mocked Upstash REST fetch
        resetRateLimiters();
        process.env.UPSTASH_REDIS_REST_URL = "https://mock-upstash-redis.example.test";
        process.env.UPSTASH_REDIS_REST_TOKEN = "mock-upstash-secret-token";

        const upstashStore = new Map();
        const upstashUrlsCalled = [];
        global.fetch = async (url, init) => {
            const urlStr = String(url);
            if (urlStr.startsWith("https://mock-upstash-redis.example.test")) {
                upstashUrlsCalled.push({ url: urlStr, body: init?.body, auth: init?.headers?.authorization });
                const parsed = JSON.parse(init.body);
                const commands = urlStr.endsWith("/pipeline") && Array.isArray(parsed) ? parsed : [parsed];
                const responses = commands.map((cmd) => {
                    // EVAL script: ["eval", scriptSource, numKeys, currentKey, previousKey, limit, now, windowSize, increment]
                    const currentKey = String(cmd?.[3] || "default");
                    const maxTokens = Number(cmd?.[5]) || 5;
                    const nextCount = (upstashStore.get(currentKey) || 0) + 1;
                    upstashStore.set(currentKey, nextCount);
                    const remainingTokens = maxTokens - nextCount;
                    return { result: [remainingTokens, maxTokens] };
                });
                const payload = urlStr.endsWith("/pipeline") ? responses : responses[0];
                return new Response(JSON.stringify(payload), {
                    status: 200,
                    headers: { "Content-Type": "application/json" }
                });
            }
            return mockGeminiFetch(url, init);
        };

        // Verify real Upstash Redis client invokes mocked Upstash URL with our prefix and never calls real network
        const validDietBody = {
            age: 26,
            weight: 72,
            height: 178,
            goal: "Weight Loss",
            activity: "Moderate Exercise (3-4 days/wk)",
            dietaryRestrictions: "Vegetarian"
        };
        const validCoachBody = {
            history: [{ sender: "user", text: "Explain my macros" }],
            currentPlan: validFullPlan
        };

        out = await invokeHandler(dietHandler, { method: "POST", parsedBody: validDietBody });
        assert.ok(upstashUrlsCalled.length >= 1);
        assert.ok(JSON.stringify(upstashUrlsCalled[0]).includes("ai-diet-tracker:ratelimit:diet"));
        assert.strictEqual(out.status, 200);
        assert.strictEqual(out.headers["x-ratelimit-limit"], "5");
        assert.strictEqual(out.headers["x-ratelimit-remaining"], "4");
        testPass("Real @upstash/redis + @upstash/ratelimit invoked with diet prefix (mocked REST pipeline)");

        // 7c. Missing Upstash credentials -> fail-closed 503 without calling Gemini or leaking secrets
        delete process.env.UPSTASH_REDIS_REST_URL;
        delete process.env.UPSTASH_REDIS_REST_TOKEN;
        resetRateLimiters();
        const geminiBeforeMissing = geminiCallCount;
        out = await invokeHandler(dietHandler, { method: "POST", parsedBody: validDietBody });
        assert.strictEqual(out.status, 503);
        assert.strictEqual(out.json().error.code, "RATE_LIMIT_UNAVAILABLE");
        assert.strictEqual(geminiCallCount, geminiBeforeMissing);

        out = await invokeHandler(coachHandler, { method: "POST", parsedBody: validCoachBody });
        assert.strictEqual(out.status, 503);
        assert.strictEqual(out.json().error.code, "RATE_LIMIT_UNAVAILABLE");
        assert.strictEqual(geminiCallCount, geminiBeforeMissing);
        testPass("Missing Upstash credentials fail closed with 503 without calling Gemini");

        // 7c-ii. Malformed Upstash Redis URL -> fail-closed 503 without throwing or leaking URL/token
        process.env.UPSTASH_REDIS_REST_URL = "not-a-valid-redis-url";
        process.env.UPSTASH_REDIS_REST_TOKEN = "malformed-url-secret-token";
        resetRateLimiters();
        out = await invokeHandler(dietHandler, { method: "POST", parsedBody: validDietBody });
        assert.strictEqual(out.status, 503);
        assert.strictEqual(out.json().error.code, "RATE_LIMIT_UNAVAILABLE");
        assert.strictEqual(geminiCallCount, geminiBeforeMissing);
        assert.ok(!out.text.includes("not-a-valid-redis-url"));
        assert.ok(!out.text.includes("malformed-url-secret-token"));
        assert.ok(!out.text.includes("UrlError"));

        out = await invokeHandler(coachHandler, { method: "POST", parsedBody: validCoachBody });
        assert.strictEqual(out.status, 503);
        assert.strictEqual(out.json().error.code, "RATE_LIMIT_UNAVAILABLE");
        assert.strictEqual(geminiCallCount, geminiBeforeMissing);
        assert.ok(!out.text.includes("not-a-valid-redis-url"));
        assert.ok(!out.text.includes("malformed-url-secret-token"));
        delete process.env.UPSTASH_REDIS_REST_URL;
        delete process.env.UPSTASH_REDIS_REST_TOKEN;
        resetRateLimiters();
        testPass("Malformed Upstash Redis URL fails closed with 503 and zero secret/stack exposure");

        // 7d. Redis error and timeout -> fail-closed 503 without leaking Redis URL/secrets/stack
        setRateLimitersForTesting({
            diet: {
                async limit() {
                    throw new Error("Connection failed to https://secret-upstash.example.com token=SECRET123");
                }
            },
            coach: {
                async limit() {
                    return new Promise(() => { }); // Hang forever to trigger timeout
                }
            }
        });
        out = await invokeHandler(dietHandler, { method: "POST", parsedBody: validDietBody });
        assert.strictEqual(out.status, 503);
        assert.strictEqual(out.json().error.code, "RATE_LIMIT_UNAVAILABLE");
        assert.ok(!out.text.includes("secret-upstash"));
        assert.ok(!out.text.includes("SECRET123"));
        assert.ok(!out.text.includes("Error:"));

        const { res: timeoutRes, done: timeoutDone } = createMockRes();
        const timeoutAllowed = await enforceRateLimit(createMockReq(), timeoutRes, "coach", { timeoutMs: 25 });
        await timeoutDone;
        assert.strictEqual(timeoutAllowed, false);
        assert.strictEqual(timeoutRes.statusCode, 503);
        assert.strictEqual(JSON.parse(timeoutRes.body).error.code, "RATE_LIMIT_UNAVAILABLE");
        testPass("Redis failures and timeouts fail closed with 503 and zero secret/stack exposure");

        // 7e. Exact 5/10m diet limit, 20/10m coach limit, endpoint isolation, 429 headers, & health unthrottled
        const freshMock = createInMemoryMockLimiters();
        setRateLimitersForTesting(freshMock);
        global.fetch = mockGeminiFetch;
        const callsBeforeLimitTests = geminiCallCount;

        for (let i = 1; i <= 5; i++) {
            out = await invokeHandler(dietHandler, {
                method: "POST",
                parsedBody: validDietBody,
                remoteAddress: "203.0.113.77"
            });
            assert.strictEqual(out.status, 200);
            assert.strictEqual(out.headers["x-ratelimit-limit"], "5");
            assert.strictEqual(out.headers["x-ratelimit-remaining"], String(5 - i));
        }
        assert.strictEqual(geminiCallCount, callsBeforeLimitTests + 5);

        // 6th diet request blocked with 429 and Gemini NOT called
        out = await invokeHandler(dietHandler, {
            method: "POST",
            parsedBody: validDietBody,
            remoteAddress: "203.0.113.77"
        });
        assert.strictEqual(out.status, 429);
        assert.strictEqual(out.json().error.code, "RATE_LIMIT_EXCEEDED");
        assert.strictEqual(out.headers["x-ratelimit-limit"], "5");
        assert.strictEqual(out.headers["x-ratelimit-remaining"], "0");
        assert.ok(Number(out.headers["retry-after"]) >= 1);
        assert.strictEqual(geminiCallCount, callsBeforeLimitTests + 5);

        // Invalid request (400) does NOT consume quota or hit limiter; different IP still allowed
        const countsSnapshot = new Map(freshMock.counts);
        out = await invokeHandler(dietHandler, {
            method: "POST",
            parsedBody: { age: 5 },
            remoteAddress: "203.0.113.88"
        });
        assert.strictEqual(out.status, 400);
        assert.deepStrictEqual([...freshMock.counts.entries()], [...countsSnapshot.entries()]);

        // Same IP (203.0.113.77) still gets all 20 AI Coach requests (separate prefix/quota)
        for (let i = 1; i <= 20; i++) {
            out = await invokeHandler(coachHandler, {
                method: "POST",
                parsedBody: validCoachBody,
                remoteAddress: "203.0.113.77"
            });
            assert.strictEqual(out.status, 200);
            assert.strictEqual(out.headers["x-ratelimit-limit"], "20");
            assert.strictEqual(out.headers["x-ratelimit-remaining"], String(20 - i));
        }

        // 21st coach request returns 429 and does NOT call Gemini
        const geminiAfter20Coach = geminiCallCount;
        out = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: validCoachBody,
            remoteAddress: "203.0.113.77"
        });
        assert.strictEqual(out.status, 429);
        assert.strictEqual(out.json().error.code, "RATE_LIMIT_EXCEEDED");
        assert.ok(Number(out.headers["retry-after"]) >= 1);
        assert.strictEqual(geminiCallCount, geminiAfter20Coach);

        // /api/health & /api/auth/config remain unthrottled without auth even when limiters are exhausted
        out = await invokeHandler(healthHandler, {
            method: "GET",
            authToken: null,
            remoteAddress: "203.0.113.77"
        });
        assert.strictEqual(out.status, 200);
        assert.strictEqual(out.headers["x-ratelimit-limit"], undefined);

        out = await invokeHandler(authConfigHandler, {
            method: "GET",
            authToken: null,
            remoteAddress: "203.0.113.77"
        });
        assert.strictEqual(out.status, 200);
        assert.strictEqual(out.headers["x-ratelimit-limit"], undefined);
        testPass("5/10m diet & 20/10m coach limits, isolation, 429 headers, and public endpoints verified");

        // ------------------------------------------------------------
        // 7f. Phase 2.3: Supabase Auth Enforcement, Fail-Closed & Per-User/IP Rate Limiting
        // ------------------------------------------------------------
        // Public /api/auth/config behavior (unconfigured -> configured, POST -> 405, never leaks secrets)
        delete process.env.SUPABASE_URL;
        delete process.env.SUPABASE_PUBLISHABLE_KEY;
        out = await invokeHandler(authConfigHandler, { method: "GET", authToken: null });
        assert.strictEqual(out.status, 200);
        assert.deepStrictEqual(out.json(), {
            ok: true,
            configured: false,
            supabaseUrl: "",
            supabasePublishableKey: ""
        });

        out = await invokeHandler(authConfigHandler, { method: "POST", authToken: null });
        assert.strictEqual(out.status, 405);
        assert.strictEqual(out.headers.allow, "GET");

        process.env.SUPABASE_URL = "https://mock-project.supabase.co";
        process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_mock_key_123";
        out = await invokeHandler(authConfigHandler, { method: "GET", authToken: null });
        assert.strictEqual(out.status, 200);
        assert.deepStrictEqual(out.json(), {
            ok: true,
            configured: true,
            supabaseUrl: "https://mock-project.supabase.co",
            supabasePublishableKey: "sb_publishable_mock_key_123"
        });
        assert.ok(!out.text.includes("test-phase2-secret-never-expose"));

        // Bearer extraction edge cases & 401 UNAUTHORIZED before rate limiting or Gemini
        const authLimiterMock = createInMemoryMockLimiters();
        setRateLimitersForTesting(authLimiterMock);
        const geminiBeforeAuthChecks = geminiCallCount;

        const invalidAuthHeaders = [
            {},
            { "content-type": "application/json", authorization: "" },
            { "content-type": "application/json", authorization: "Basic dXNlcjpwYXNz" },
            { "content-type": "application/json", authorization: "Bearer" },
            { "content-type": "application/json", authorization: "Bearer   " },
            { "content-type": "application/json", authorization: `Bearer ${"a".repeat(8200)}` }
        ];
        for (const handler of [dietHandler, coachHandler]) {
            const payload = handler === dietHandler ? validDietBody : validCoachBody;
            for (const hdrs of invalidAuthHeaders) {
                out = await invokeHandler(handler, {
                    method: "POST",
                    headers: { "content-type": "application/json", ...hdrs },
                    authToken: null,
                    parsedBody: payload,
                    remoteAddress: "198.51.100.200"
                });
                assert.strictEqual(out.status, 401);
                assert.strictEqual(out.json().error.code, "UNAUTHORIZED");
                assert.ok(String(out.headers["www-authenticate"] || "").startsWith("Bearer"));
            }
        }
        assert.strictEqual(authLimiterMock.counts.size, 0);
        assert.strictEqual(geminiCallCount, geminiBeforeAuthChecks);
        assert.strictEqual(extractBearerToken({ headers: { authorization: "bearer token-abc" } }), "token-abc");

        // Real @supabase/supabase-js getUser(token) server-side verification via mocked Supabase Auth fetch
        resetAuthVerifier();
        const forgedJwt =
            "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9." +
            "eyJzdWIiOiJmb3JnZWQtdXNlciIsImV4cCI6OTk5OTk5OTk5OX0." +
            "invalid_signature";
        const authUserCalls = [];
        global.fetch = async (url, init) => {
            const urlStr = String(url);
            if (urlStr.startsWith("https://mock-project.supabase.co/auth/v1/user")) {
                const authHdr =
                    init?.headers?.get?.("authorization") ||
                    init?.headers?.authorization ||
                    init?.headers?.Authorization ||
                    "";
                authUserCalls.push(authHdr);
                if (authHdr === "Bearer valid-supabase-jwt") {
                    return new Response(
                        JSON.stringify({ id: "supa-user-1", email: "supa@example.com" }),
                        { status: 200, headers: { "Content-Type": "application/json" } }
                    );
                }
                if (authHdr === "Bearer trigger-supabase-500") {
                    return new Response(
                        JSON.stringify({ message: "Internal Auth Error" }),
                        { status: 500, headers: { "Content-Type": "application/json" } }
                    );
                }
                return new Response(
                    JSON.stringify({ code: 403, error_code: "bad_jwt", msg: "invalid JWT" }),
                    { status: 403, headers: { "Content-Type": "application/json" } }
                );
            }
            return mockGeminiFetch(url, init);
        };

        out = await invokeHandler(dietHandler, {
            method: "POST",
            authToken: forgedJwt,
            parsedBody: validDietBody,
            remoteAddress: "198.51.100.201"
        });
        assert.strictEqual(out.status, 401);
        assert.strictEqual(out.json().error.code, "UNAUTHORIZED");
        assert.ok(authUserCalls.includes(`Bearer ${forgedJwt}`));
        assert.strictEqual(authLimiterMock.counts.size, 0);
        assert.strictEqual(geminiCallCount, geminiBeforeAuthChecks);

        out = await invokeHandler(coachHandler, {
            method: "POST",
            authToken: "valid-supabase-jwt",
            parsedBody: validCoachBody,
            remoteAddress: "198.51.100.201"
        });
        assert.strictEqual(out.status, 200);
        assert.ok(authUserCalls.includes("Bearer valid-supabase-jwt"));

        // Fail closed 503 AUTH_UNAVAILABLE on outage, missing config, malformed URL, and timeout
        out = await invokeHandler(dietHandler, {
            method: "POST",
            authToken: "trigger-supabase-500",
            parsedBody: validDietBody,
            remoteAddress: "198.51.100.202"
        });
        assert.strictEqual(out.status, 503);
        assert.strictEqual(out.json().error.code, "AUTH_UNAVAILABLE");

        delete process.env.SUPABASE_URL;
        delete process.env.SUPABASE_PUBLISHABLE_KEY;
        resetAuthVerifier();
        out = await invokeHandler(dietHandler, {
            method: "POST",
            authToken: "valid-supabase-jwt",
            parsedBody: validDietBody,
            remoteAddress: "198.51.100.202"
        });
        assert.strictEqual(out.status, 503);
        assert.strictEqual(out.json().error.code, "AUTH_UNAVAILABLE");

        process.env.SUPABASE_URL = "not-a-valid-supabase-url";
        process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_secret_leak_check";
        resetAuthVerifier();
        out = await invokeHandler(coachHandler, {
            method: "POST",
            authToken: "valid-supabase-jwt",
            parsedBody: validCoachBody,
            remoteAddress: "198.51.100.202"
        });
        assert.strictEqual(out.status, 503);
        assert.strictEqual(out.json().error.code, "AUTH_UNAVAILABLE");
        assert.ok(!out.text.includes("not-a-valid-supabase-url"));
        assert.ok(!out.text.includes("sb_publishable_secret_leak_check"));

        setAuthVerifierForTesting({
            async verifyToken() {
                return new Promise(() => { }); // Never resolves -> timeout
            }
        });
        const { res: authTimeoutRes, done: authTimeoutDone } = createMockRes();
        const timeoutUser = await requireAuth(
            createMockReq({ authToken: "valid-supabase-jwt" }),
            authTimeoutRes,
            { timeoutMs: 25 }
        );
        await authTimeoutDone;
        assert.strictEqual(timeoutUser, null);
        assert.strictEqual(authTimeoutRes.statusCode, 503);
        assert.strictEqual(JSON.parse(authTimeoutRes.body).error.code, "AUTH_UNAVAILABLE");

        // Per-user quota isolation + IP abuse protection from same IP
        global.fetch = mockGeminiFetch;
        resetAuthVerifier();
        setAuthVerifierForTesting(
            createMockAuthVerifier({
                "tok-alice": { id: "user-alice", email: "alice@example.com" },
                "tok-bob": { id: "user-bob", email: "bob@example.com" },
                "tok-charlie": { id: "user-charlie", email: "charlie@example.com" },
                "tok-dave": { id: "user-dave", email: "dave@example.com" }
            })
        );
        const sharedIpLimiters = createInMemoryMockLimiters();
        setRateLimitersForTesting(sharedIpLimiters);
        const sharedNatIp = "198.51.100.250";

        for (let i = 0; i < 5; i++) {
            out = await invokeHandler(dietHandler, {
                method: "POST",
                authToken: "tok-alice",
                parsedBody: validDietBody,
                remoteAddress: sharedNatIp
            });
            assert.strictEqual(out.status, 200);
        }
        // Alice's 6th request is rate-limited
        out = await invokeHandler(dietHandler, {
            method: "POST",
            authToken: "tok-alice",
            parsedBody: validDietBody,
            remoteAddress: sharedNatIp
        });
        assert.strictEqual(out.status, 429);
        assert.strictEqual(out.json().error.code, "RATE_LIMIT_EXCEEDED");

        // Bob on the SAME IP still has his own 5-request diet quota (5 successful requests)
        for (let i = 0; i < 5; i++) {
            out = await invokeHandler(dietHandler, {
                method: "POST",
                authToken: "tok-bob",
                parsedBody: validDietBody,
                remoteAddress: sharedNatIp
            });
            assert.strictEqual(out.status, 200);
        }

        // Charlie uses 5 requests -> total IP count on sharedNatIp reaches 15 (5 Alice + 5 Bob + 5 Charlie)
        for (let i = 0; i < 5; i++) {
            out = await invokeHandler(dietHandler, {
                method: "POST",
                authToken: "tok-charlie",
                parsedBody: validDietBody,
                remoteAddress: sharedNatIp
            });
            assert.strictEqual(out.status, 200);
        }

        // Dave's 1st request on sharedNatIp has fresh user quota, yet hits IP abuse cap (16 > 15) -> 429!
        out = await invokeHandler(dietHandler, {
            method: "POST",
            authToken: "tok-dave",
            parsedBody: validDietBody,
            remoteAddress: sharedNatIp
        });
        assert.strictEqual(out.status, 429);
        assert.strictEqual(out.json().error.code, "RATE_LIMIT_EXCEEDED");

        // Restore default mock auth verifier & mock limiters for subsequent tests
        setAuthVerifierForTesting(createMockAuthVerifier());
        setRateLimitersForTesting(createInMemoryMockLimiters());
        testPass("Supabase Auth (/api/auth/config, real getUser verification, 401/503 fail-closed, user+IP limits) verified");

        // ------------------------------------------------------------
        // 8. Local Dev Server Case-Insensitive & Windows Path Protection
        // ------------------------------------------------------------
        const blockedPaths = [
            "/API/health.js",
            "/api/_lib/geminiService.js",
            "/api/_lib/rateLimit.js",
            "/Api\\diet\\generate.js",
            "/.ENV",
            "/.env",
            "/.env.example",
            "/.GIT/config",
            "/src/.env",
            "/package.json",
            "/scripts/dev-server.js",
            "/tests/backend-security.test.js"
        ];
        for (const p of blockedPaths) {
            const res = await invokeStatic(p);
            assert.strictEqual(res.status, 404, `Expected 404 for blocked path ${p}, got ${res.status}`);
        }

        const traversalPaths = [
            "/../secret.txt",
            "/%2e%2e/secret.txt",
            "/C:/Windows/win.ini",
            "/c:\\Windows\\win.ini",
            "/..\\..\\Windows\\win.ini",
            "/src/../../../Windows/win.ini"
        ];
        for (const p of traversalPaths) {
            const res = await invokeStatic(p);
            assert.strictEqual(res.status, 403, `Expected 403 for traversal path ${p}, got ${res.status}`);
        }

        const uncPathRes = await invokeStatic("/\\\\127.0.0.1\\c$\\Windows\\win.ini");
        assert.strictEqual(uncPathRes.status, 404);

        const badPaths = ["/%E0%A4%A", "/index.html%00.png"];
        for (const p of badPaths) {
            const res = await invokeStatic(p);
            assert.strictEqual(res.status, 400, `Expected 400 for malformed path ${p}, got ${res.status}`);
        }

        const allowedRoot = await invokeStatic("/");
        assert.strictEqual(allowedRoot.status, 200);
        assert.strictEqual(allowedRoot.headers["cache-control"], "no-store");
        const allowedSrc = await invokeStatic("/src/App.js");
        assert.strictEqual(allowedSrc.status, 200);
        assert.strictEqual(allowedSrc.headers["cache-control"], "no-store");
        testPass("Dev-server blocks case-insensitive paths, Windows drive/backslash traversal, and dotfiles");

        // ------------------------------------------------------------
        // 9. Frontend Compatibility, Auth, DB Sync & 401/429/503 Fallback Verification
        // ------------------------------------------------------------
        setRateLimitersForTesting(createInMemoryMockLimiters());
        setAuthVerifierForTesting(
            createMockAuthVerifier({
                "valid-test-token": { id: "user-123", email: "user@example.com" },
                "user2-test-token": { id: "user-456", email: "user2@example.com" }
            })
        );
        process.env.SUPABASE_URL = "https://mock-project.supabase.co";
        process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_mock_key_123";

        const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
        const scriptMatches = [...html.matchAll(/<script src="(src\/[^"]+)"><\/script>/g)].map((m) => m[1]);
        assert.strictEqual(scriptMatches.length, 21);

        const lsStore = {};
        let hookIdx = 0;
        let refIdx = 0;
        let effectIdx = 0;
        const hookStates = [];
        const hookRefs = [];
        const hookEffects = [];
        const capturedProps = {};
        let capturedTree = null;
        let appIp = "198.51.100.55";
        let capturedFrontendAuthHeaders = [];

        let mockClientSession = {
            access_token: "valid-test-token",
            user: { id: "user-123", email: "user@example.com" }
        };
        let mockAuthListener = null;
        let mockSignUpNeedsConfirm = false;

        // Mock PostgreSQL + Auth state for @supabase/supabase-js browser client
        const mockDbProfiles = new Map(); // user_id -> row
        const mockDbPlans = new Map(); // `${user_id}::${client_id}` -> row
        const mockDbCalls = [];
        const mockResetCalls = [];
        const mockUpdateUserCalls = [];
        let mockDbDelayMs = 0;
        let mockNextDbError = null; // { op, table, message }
        let mockNextUpdateUserError = null;
        let mockNextSignOutError = null;

        const mockLocation = {
            origin: "https://diet.example.test",
            pathname: "/",
            search: "",
            hash: ""
        };
        const mockReplaceStateCalls = [];

        function createMockQueryBuilder(table) {
            const state = {
                table,
                op: "select",
                filters: [],
                orderCol: null,
                orderAsc: true,
                payload: null,
                upsertOpts: null
            };

            const execute = async () => {
                if (mockDbDelayMs > 0) {
                    await new Promise((r) => setTimeout(r, mockDbDelayMs));
                }
                mockDbCalls.push({
                    table: state.table,
                    op: state.op,
                    filters: [...state.filters],
                    upsertOpts: state.upsertOpts
                });

                if (
                    mockNextDbError &&
                    mockNextDbError.table === state.table &&
                    (!mockNextDbError.op || mockNextDbError.op === state.op)
                ) {
                    const errMsg = mockNextDbError.message || "Simulated DB error";
                    mockNextDbError = null;
                    return { data: null, error: { message: errMsg } };
                }

                const eqUserId = state.filters.find((f) => f.col === "user_id")?.val || null;
                const eqClientId = state.filters.find((f) => f.col === "client_id")?.val || null;

                if (state.table === "profiles") {
                    if (state.op === "select") {
                        const row = eqUserId ? mockDbProfiles.get(eqUserId) || null : null;
                        return { data: row ? { ...row } : null, error: null };
                    }
                    if (state.op === "upsert") {
                        const r = { ...state.payload, updated_at: new Date().toISOString() };
                        mockDbProfiles.set(r.user_id, r);
                        return { data: [r], error: null };
                    }
                }

                if (state.table === "diet_plans") {
                    if (state.op === "select") {
                        let rows = [...mockDbPlans.values()]
                            .filter((r) => (!eqUserId || r.user_id === eqUserId) && (!eqClientId || r.client_id === eqClientId))
                            .map((r) => ({ ...r }));
                        if (state.orderCol === "created_at") {
                            rows.sort((a, b) =>
                                state.orderAsc
                                    ? String(a.created_at).localeCompare(String(b.created_at))
                                    : String(b.created_at).localeCompare(String(a.created_at))
                            );
                        }
                        return { data: rows, error: null };
                    }
                    if (state.op === "upsert") {
                        const items = Array.isArray(state.payload) ? state.payload : [state.payload];
                        const ignoreDuplicates = Boolean(state.upsertOpts?.ignoreDuplicates);
                        for (const item of items) {
                            const key = `${item.user_id}::${item.client_id}`;
                            if (ignoreDuplicates && mockDbPlans.has(key)) {
                                continue;
                            }
                            mockDbPlans.set(key, { id: `uuid-${item.client_id}`, ...item });
                        }
                        return { data: items, error: null };
                    }
                    if (state.op === "delete") {
                        for (const [k, v] of mockDbPlans.entries()) {
                            if ((!eqUserId || v.user_id === eqUserId) && (!eqClientId || v.client_id === eqClientId)) {
                                mockDbPlans.delete(k);
                            }
                        }
                        return { data: null, error: null };
                    }
                }

                return { data: null, error: null };
            };

            const builder = {
                select() {
                    return builder;
                },
                eq(col, val) {
                    state.filters.push({ col, val });
                    return builder;
                },
                order(col, opts = {}) {
                    state.orderCol = col;
                    state.orderAsc = opts.ascending !== false;
                    return builder;
                },
                upsert(payload, opts = {}) {
                    state.op = "upsert";
                    state.payload = payload;
                    state.upsertOpts = opts;
                    return builder;
                },
                delete() {
                    state.op = "delete";
                    return builder;
                },
                async maybeSingle() {
                    return await execute();
                },
                then(resolve, reject) {
                    return execute().then(resolve, reject);
                }
            };
            return builder;
        }

        let activeUseState = (init) => {
            const idx = hookIdx++;
            if (!(idx in hookStates)) {
                hookStates[idx] = typeof init === "function" ? init() : init;
            }
            const setter = (next) => {
                hookStates[idx] = typeof next === "function" ? next(hookStates[idx]) : next;
            };
            return [hookStates[idx], setter];
        };
        let activeUseEffect = (fn, deps) => {
            const idx = effectIdx++;
            const prev = hookEffects[idx];
            const changed =
                !prev ||
                !Array.isArray(deps) ||
                deps.length !== prev.deps.length ||
                deps.some((d, i) => d !== prev.deps[i]);
            if (changed) {
                if (prev && typeof prev.cleanup === "function") {
                    prev.cleanup();
                }
                const cleanup = fn();
                hookEffects[idx] = { deps: Array.isArray(deps) ? [...deps] : [], fn, cleanup };
            }
        };

        const sandbox = {
            console,
            setTimeout: (fn, ms) => setTimeout(fn, ms === 1000 || ms === 500 ? 10 : ms),
            clearTimeout,
            Date,
            Math,
            JSON,
            Array,
            Object,
            String,
            Number,
            Boolean,
            Error,
            Set,
            Map,
            location: mockLocation,
            history: {
                replaceState(s, t, url) {
                    mockReplaceStateCalls.push(url);
                    mockLocation.hash = "";
                    mockLocation.search = "";
                }
            },
            fetch: async (url, init = {}) => {
                const route = String(url);
                const hdrs = init.headers || {};
                const authHdr = hdrs.Authorization || hdrs.authorization || "";
                if (route === "/api/diet/generate" || route === "/api/coach/chat") {
                    capturedFrontendAuthHeaders.push({ route, authorization: authHdr });
                }

                let resOut;
                if (route === "/api/diet/generate") {
                    resOut = await invokeHandler(dietHandler, {
                        method: init.method || "POST",
                        headers: hdrs,
                        authToken: null,
                        bodyString: init.body,
                        remoteAddress: appIp
                    });
                } else if (route === "/api/coach/chat") {
                    resOut = await invokeHandler(coachHandler, {
                        method: init.method || "POST",
                        headers: hdrs,
                        authToken: null,
                        bodyString: init.body,
                        remoteAddress: appIp
                    });
                } else if (route === "/api/auth/config") {
                    resOut = await invokeHandler(authConfigHandler, { method: "GET", authToken: null });
                } else {
                    resOut = await invokeHandler(healthHandler, { method: "GET", authToken: null });
                }
                return new Response(resOut.text, {
                    status: resOut.status,
                    headers: { "Content-Type": "application/json", ...resOut.headers }
                });
            },
            supabase: {
                createClient: () => ({
                    from: (table) => createMockQueryBuilder(table),
                    auth: {
                        onAuthStateChange(cb) {
                            mockAuthListener = cb;
                            return { data: { subscription: { unsubscribe() { mockAuthListener = null; } } } };
                        },
                        async getSession() {
                            return { data: { session: mockClientSession }, error: null };
                        },
                        async signUp({ email }) {
                            const user = { id: "new-user-1", email };
                            if (mockSignUpNeedsConfirm) {
                                return { data: { user, session: null }, error: null };
                            }
                            mockClientSession = { access_token: "signed-up-token", user };
                            if (mockAuthListener) mockAuthListener("SIGNED_IN", mockClientSession);
                            return { data: { user, session: mockClientSession }, error: null };
                        },
                        async signInWithPassword({ email }) {
                            const isSecond = email === "user2@example.com";
                            const user = { id: isSecond ? "user-456" : "user-123", email };
                            const accessToken = isSecond ? "user2-test-token" : "valid-test-token";
                            mockClientSession = { access_token: accessToken, user };
                            if (mockAuthListener) mockAuthListener("SIGNED_IN", mockClientSession);
                            return { data: { user, session: mockClientSession }, error: null };
                        },
                        async signOut() {
                            if (mockNextSignOutError) {
                                const err = mockNextSignOutError;
                                mockNextSignOutError = null;
                                return { error: err };
                            }
                            mockClientSession = null;
                            if (mockAuthListener) mockAuthListener("SIGNED_OUT", null);
                            return { error: null };
                        },
                        async resetPasswordForEmail(email, opts) {
                            mockResetCalls.push({ email, opts });
                            return { data: {}, error: null };
                        },
                        async updateUser({ password }) {
                            mockUpdateUserCalls.push({ password });
                            if (mockNextUpdateUserError) {
                                const err = mockNextUpdateUserError;
                                mockNextUpdateUserError = null;
                                return { data: { user: null }, error: err };
                            }
                            return {
                                data: { user: mockClientSession?.user || { id: "user-123", email: "user@example.com" } },
                                error: null
                            };
                        }
                    }
                })
            },
            localStorage: {
                getItem: (k) => (k in lsStore ? lsStore[k] : null),
                setItem: (k, v) => {
                    lsStore[k] = String(v);
                },
                removeItem: (k) => {
                    delete lsStore[k];
                }
            },
            document: {
                getElementById: () => ({}),
                createElement: () => ({ setAttribute: () => { }, style: {} })
            },
            React: {
                createElement: (type, props, ...children) => {
                    if (typeof type === "function") {
                        capturedProps[type.name || "anon"] = props || {};
                    }
                    return { $$el: [type, props, ...children] };
                },
                useState: (...args) => activeUseState(...args),
                useEffect: (...args) => activeUseEffect(...args),
                useRef: (v) => {
                    const idx = refIdx++;
                    if (!(idx in hookRefs)) {
                        hookRefs[idx] = { current: v };
                    }
                    return hookRefs[idx];
                },
                Fragment: Symbol("Fragment")
            },
            ReactDOM: { createRoot: () => ({ render: () => { } }) },
            lucide: { createIcons: () => { } },
            jspdf: { jsPDF: function () { } }
        };
        sandbox.window = sandbox;
        vm.createContext(sandbox);

        for (const relScript of scriptMatches) {
            vm.runInContext(fs.readFileSync(path.join(ROOT, relScript), "utf8"), sandbox, { filename: relScript });
        }

        const DT = sandbox.DietTracker;
        let lastObservedAuthState = null;
        const initAuthState = await DT.services.auth.initAuth((state) => {
            lastObservedAuthState = state;
        });
        assert.strictEqual(initAuthState.configured, true);
        assert.strictEqual(initAuthState.user.email, "user@example.com");
        assert.strictEqual(await DT.services.auth.getAccessToken(), "valid-test-token");

        mockSignUpNeedsConfirm = true;
        const confirmSignUpResult = await DT.services.auth.signUp("confirm@example.com", "secret123");
        assert.strictEqual(confirmSignUpResult.needsEmailConfirmation, true);
        assert.strictEqual(confirmSignUpResult.session, null);
        mockSignUpNeedsConfirm = false;

        await DT.services.auth.signOut();
        assert.strictEqual(await DT.services.auth.getAccessToken(), "");
        assert.strictEqual(lastObservedAuthState.user, null);

        await DT.services.auth.signIn("user@example.com", "secret123");
        assert.strictEqual(await DT.services.auth.getAccessToken(), "valid-test-token");
        assert.strictEqual(lastObservedAuthState.user.email, "user@example.com");

        const feProfile = {
            age: 26,
            weight: 72,
            height: 178,
            goal: "Weight Loss",
            activity: "Moderate Exercise (3-4 days/wk)",
            dietaryRestrictions: "Vegetarian"
        };
        const fePlan = await DT.services.dietPlan.generatePlanWithGemini(feProfile);
        assert.strictEqual(fePlan.summary.calories, 1800);

        const feCoach = await DT.services.coach.askCoachWithGemini(
            [{ sender: "user", text: "How much protein?" }],
            fePlan
        );
        assert.strictEqual(feCoach, "Macro Summary: Stay consistent with 135g protein.");
        assert.deepStrictEqual(capturedFrontendAuthHeaders.slice(-2), [
            { route: "/api/diet/generate", authorization: "Bearer valid-test-token" },
            { route: "/api/coach/chat", authorization: "Bearer valid-test-token" }
        ]);

        // Exhaust diet limit for IP 198.51.100.55 -> verify 429 error propagates status, code, & retryAfterSeconds
        for (let i = 0; i < 4; i++) {
            await DT.services.dietPlan.generatePlanWithGemini(feProfile);
        }
        let caught429 = null;
        try {
            await DT.services.dietPlan.generatePlanWithGemini(feProfile);
        } catch (err) {
            caught429 = err;
        }
        assert.ok(caught429 instanceof sandbox.Error);
        assert.strictEqual(caught429.status, 429);
        assert.strictEqual(caught429.code, "RATE_LIMIT_EXCEEDED");
        assert.ok(Number.isFinite(caught429.retryAfterSeconds) && caught429.retryAfterSeconds >= 1);
        assert.ok(caught429.message.includes("Too many requests"));

        // Exhaust coach limit -> verify askCoachWithGemini returns null so coach fallback triggers
        for (let i = 0; i < 19; i++) {
            await DT.services.coach.askCoachWithGemini([{ sender: "user", text: "Hi" }], fePlan);
        }
        const coach429Reply = await DT.services.coach.askCoachWithGemini([{ sender: "user", text: "Hi" }], fePlan);
        assert.strictEqual(coach429Reply, null);

        // Drive App.handleGeneratePlan directly for: (a) 429 no-fallback, (b) 200 success, (c) 503 fallback
        const renderApp = () => {
            hookIdx = 0;
            refIdx = 0;
            effectIdx = 0;
            capturedTree = DT.App();
            return capturedTree;
        };

        let fallbackCallCount = 0;
        const originalGenerateFallback = DT.services.dietPlan.generateFallbackPlan;
        DT.services.dietPlan.generateFallbackPlan = (profile) => {
            fallbackCallCount += 1;
            return originalGenerateFallback(profile);
        };

        renderApp();
        await new Promise((resolve) => setTimeout(resolve, 30));
        renderApp();
        // Populate valid form fields through DietGeneratorForm.onInputChange
        capturedProps.DietGeneratorForm.onInputChange("age", "26");
        capturedProps.DietGeneratorForm.onInputChange("weight", "72");
        capturedProps.DietGeneratorForm.onInputChange("height", "178");
        capturedProps.DietGeneratorForm.onInputChange("goal", "Weight Loss");
        capturedProps.DietGeneratorForm.onInputChange("activity", "Moderate Exercise (3-4 days/wk)");
        capturedProps.DietGeneratorForm.onInputChange("dietaryRestriction", "Vegetarian");
        renderApp();

        // (a) HTTP 429 on App submit -> NO fallback generated, NO cloud/local save, stays on generator, shows cooldown notice
        const user1PlansBefore429 = [...mockDbPlans.values()].filter((r) => r.user_id === "user-123").length;
        await capturedProps.DietGeneratorForm.onSubmit({ preventDefault() { } });
        await new Promise((resolve) => setTimeout(resolve, 40));
        renderApp();
        assert.strictEqual(fallbackCallCount, 0);
        assert.strictEqual([...mockDbPlans.values()].filter((r) => r.user_id === "user-123").length, user1PlansBefore429);
        assert.strictEqual(capturedProps.Header.activeTab, "generator");
        assert.strictEqual(capturedProps.DietGeneratorForm.isGenerating, false);
        assert.ok(capturedProps.StatusBanner.message.includes("Diet plan generation limit reached"));
        assert.ok(capturedProps.StatusBanner.message.includes("try again"));

        // (b) Ordinary HTTP 200 on App submit (fresh user + IP) -> saves generated plan to PostgreSQL, switches to "plan", NO fallback
        appIp = "198.51.100.56";
        await DT.services.auth.signIn("user2@example.com", "secret123");
        renderApp();
        await new Promise((resolve) => setTimeout(resolve, 30));
        renderApp();
        capturedProps.DietGeneratorForm.onInputChange("age", "26");
        capturedProps.DietGeneratorForm.onInputChange("weight", "72");
        capturedProps.DietGeneratorForm.onInputChange("height", "178");
        capturedProps.DietGeneratorForm.onInputChange("goal", "Weight Loss");
        capturedProps.DietGeneratorForm.onInputChange("activity", "Moderate Exercise (3-4 days/wk)");
        capturedProps.DietGeneratorForm.onInputChange("dietaryRestriction", "Vegetarian");
        renderApp();
        await capturedProps.DietGeneratorForm.onSubmit({ preventDefault() { } });
        await new Promise((resolve) => setTimeout(resolve, 40));
        renderApp();
        assert.strictEqual(fallbackCallCount, 0);
        assert.strictEqual(capturedProps.Header.activeTab, "plan");
        assert.strictEqual([...mockDbPlans.values()].filter((r) => r.user_id === "user-456").length, 1);

        // (c) HTTP 503 RATE_LIMIT_UNAVAILABLE (fail-closed Redis unavailable) -> NO fallback, NO save
        setRateLimitersForTesting(null);
        delete process.env.UPSTASH_REDIS_REST_URL;
        delete process.env.UPSTASH_REDIS_REST_TOKEN;
        resetRateLimiters();
        renderApp();
        capturedProps.Header.onSelectTab("generator");
        renderApp();
        const user2PlansBefore503 = [...mockDbPlans.values()].filter((r) => r.user_id === "user-456").length;
        await capturedProps.DietGeneratorForm.onSubmit({ preventDefault() { } });
        await new Promise((resolve) => setTimeout(resolve, 40));
        renderApp();
        assert.strictEqual(fallbackCallCount, 0);
        assert.strictEqual([...mockDbPlans.values()].filter((r) => r.user_id === "user-456").length, user2PlansBefore503);
        assert.strictEqual(capturedProps.Header.activeTab, "generator");
        assert.strictEqual(capturedProps.DietGeneratorForm.isGenerating, false);
        assert.ok(capturedProps.StatusBanner.message.includes("temporarily unavailable"));

        // (d) Genuine Gemini / backend failure (503 GEMINI_NOT_CONFIGURED) -> preserves local fallback & saves to PostgreSQL
        setRateLimitersForTesting(createInMemoryMockLimiters());
        delete process.env.GEMINI_API_KEY;
        renderApp();
        await capturedProps.DietGeneratorForm.onSubmit({ preventDefault() { } });
        await new Promise((resolve) => setTimeout(resolve, 40));
        renderApp();
        assert.strictEqual(fallbackCallCount, 1);
        assert.strictEqual(capturedProps.Header.activeTab, "plan");
        assert.strictEqual([...mockDbPlans.values()].filter((r) => r.user_id === "user-456").length, 2);
        assert.ok(capturedProps.StatusBanner.message.includes("fallback"));

        const fallbackCoach = DT.services.coach.generateSmartCoachReply("Explain my macros", fePlan);
        assert.ok(fallbackCoach.includes("1800 kcal"));
        clearTimeout(hookRefs[1]?.current);
        testPass("Frontend blocks fallback on 429 & 503 RATE_LIMIT_UNAVAILABLE while preserving 200 & Gemini fallback");

        // (e) End-to-end HTTP 502 GEMINI_UPSTREAM_ERROR (Gemini returns HTTP 401) -> triggers fallback & saves to PostgreSQL
        process.env.GEMINI_API_KEY = "invalid-gemini-key-test";
        setRateLimitersForTesting(createInMemoryMockLimiters());
        global.fetch = async (url, init) => {
            if (String(url).startsWith("https://generativelanguage.googleapis.com/")) {
                return new Response(
                    JSON.stringify({ error: { code: 401, message: "API key not valid." } }),
                    { status: 401, headers: { "Content-Type": "application/json" } }
                );
            }
            return mockGeminiFetch(url, init);
        };

        // Verify backend responds with 502 GEMINI_UPSTREAM_ERROR
        const backend502 = await invokeHandler(dietHandler, {
            method: "POST",
            parsedBody: feProfile,
            remoteAddress: "198.51.100.77"
        });
        assert.strictEqual(backend502.status, 502);
        assert.strictEqual(backend502.json().error.code, "GEMINI_UPSTREAM_ERROR");

        // Verify dietPlanService propagates status 502 and code GEMINI_UPSTREAM_ERROR
        let propagated502 = null;
        try {
            await DT.services.dietPlan.generatePlanWithGemini(feProfile);
        } catch (err) {
            propagated502 = err;
        }
        assert.ok(propagated502 instanceof sandbox.Error);
        assert.strictEqual(propagated502.status, 502);
        assert.strictEqual(propagated502.code, "GEMINI_UPSTREAM_ERROR");

        // Verify App generates & saves fallback plan to PostgreSQL, sets notice, resets isGenerating, and switches to Plan tab
        renderApp();
        capturedProps.Header.onSelectTab("generator");
        renderApp();
        const fallbackCountBefore502 = fallbackCallCount;
        const savedCountBefore502 = [...mockDbPlans.values()].filter((r) => r.user_id === "user-456").length;
        await capturedProps.DietGeneratorForm.onSubmit({ preventDefault() { } });
        await new Promise((resolve) => setTimeout(resolve, 40));
        renderApp();
        assert.strictEqual(fallbackCallCount, fallbackCountBefore502 + 1);
        assert.strictEqual(
            [...mockDbPlans.values()].filter((r) => r.user_id === "user-456").length,
            savedCountBefore502 + 1
        );
        assert.ok(capturedProps.StatusBanner.message.includes("fallback"));
        assert.strictEqual(capturedProps.DietGeneratorForm.isGenerating, false);
        assert.strictEqual(capturedProps.Header.activeTab, "plan");
        clearTimeout(hookRefs[1]?.current);
        testPass("End-to-end 502 GEMINI_UPSTREAM_ERROR (Gemini 401) triggers & saves fallback");

        // (f) Frontend NEVER triggers local fallback for 401 UNAUTHORIZED or 503 AUTH_UNAVAILABLE (diet & coach)
        let coachFallbackCount = 0;
        const originalCoachFallback = DT.services.coach.generateSmartCoachReply;
        DT.services.coach.generateSmartCoachReply = (question, plan) => {
            coachFallbackCount += 1;
            return originalCoachFallback(question, plan);
        };

        // Case f1: Signed out -> 401 UNAUTHORIZED on Diet Generation & AI Coach
        await DT.services.auth.signOut();
        renderApp();
        capturedProps.Header.onSelectTab("generator");
        renderApp();
        capturedProps.DietGeneratorForm.onInputChange("age", "26");
        capturedProps.DietGeneratorForm.onInputChange("weight", "72");
        capturedProps.DietGeneratorForm.onInputChange("height", "178");
        capturedProps.DietGeneratorForm.onInputChange("goal", "Weight Loss");
        capturedProps.DietGeneratorForm.onInputChange("activity", "Moderate Exercise (3-4 days/wk)");
        capturedProps.DietGeneratorForm.onInputChange("dietaryRestriction", "Vegetarian");
        renderApp();
        const fallbackBefore401 = fallbackCallCount;
        await capturedProps.DietGeneratorForm.onSubmit({ preventDefault() { } });
        await new Promise((resolve) => setTimeout(resolve, 40));
        renderApp();
        assert.strictEqual(fallbackCallCount, fallbackBefore401);
        assert.strictEqual(capturedProps.DietGeneratorForm.isGenerating, false);
        assert.strictEqual(capturedProps.AuthModal.isOpen, true);
        assert.ok(capturedProps.StatusBanner.message.includes("sign in"));

        capturedProps.AuthModal.onClose();
        capturedProps.Header.onSelectTab("chat");
        renderApp();
        await capturedProps.CoachChatView.onQuickPromptClick("Explain my macros");
        await new Promise((resolve) => setTimeout(resolve, 40));
        renderApp();
        assert.strictEqual(coachFallbackCount, 0);
        assert.strictEqual(capturedProps.CoachChatView.isChatThinking, false);
        assert.strictEqual(capturedProps.AuthModal.isOpen, true);
        assert.ok(capturedProps.StatusBanner.message.includes("sign in"));

        // Case f2: Signed in but Supabase Auth unavailable (503 AUTH_UNAVAILABLE) -> NO fallback on diet or coach
        await DT.services.auth.signIn("user@example.com", "secret123");
        renderApp();
        await new Promise((resolve) => setTimeout(resolve, 20));
        renderApp();
        capturedProps.DietGeneratorForm.onInputChange("age", "26");
        capturedProps.DietGeneratorForm.onInputChange("weight", "72");
        capturedProps.DietGeneratorForm.onInputChange("height", "178");
        capturedProps.DietGeneratorForm.onInputChange("goal", "Weight Loss");
        capturedProps.DietGeneratorForm.onInputChange("activity", "Moderate Exercise (3-4 days/wk)");
        capturedProps.DietGeneratorForm.onInputChange("dietaryRestriction", "Vegetarian");
        renderApp();
        setAuthVerifierForTesting(null);
        delete process.env.SUPABASE_URL;
        delete process.env.SUPABASE_PUBLISHABLE_KEY;
        resetAuthVerifier();

        capturedProps.AuthModal.onClose();
        capturedProps.Header.onSelectTab("generator");
        renderApp();
        const fallbackBeforeAuth503 = fallbackCallCount;
        await capturedProps.DietGeneratorForm.onSubmit({ preventDefault() { } });
        await new Promise((resolve) => setTimeout(resolve, 40));
        renderApp();
        assert.strictEqual(fallbackCallCount, fallbackBeforeAuth503);
        assert.strictEqual(capturedProps.DietGeneratorForm.isGenerating, false);
        assert.ok(capturedProps.StatusBanner.message.includes("Authentication service is temporarily unavailable"));

        capturedProps.Header.onSelectTab("chat");
        renderApp();
        await capturedProps.CoachChatView.onQuickPromptClick("What are my macros?");
        await new Promise((resolve) => setTimeout(resolve, 40));
        renderApp();
        assert.strictEqual(coachFallbackCount, 0);
        assert.strictEqual(capturedProps.CoachChatView.isChatThinking, false);
        assert.ok(capturedProps.StatusBanner.message.includes("Authentication service is temporarily unavailable"));
        clearTimeout(hookRefs[1]?.current);
        DT.services.coach.generateSmartCoachReply = originalCoachFallback;
        setAuthVerifierForTesting(createMockAuthVerifier());
        testPass("Frontend blocks local fallback on 401 UNAUTHORIZED & 503 AUTH_UNAVAILABLE for diet & coach");

        // ------------------------------------------------------------
        // 9B. Phase 3: Database Service, Migration, Logout Cleanup, Account Switching & Forgot Password
        // ------------------------------------------------------------
        process.env.SUPABASE_URL = "https://mock-project.supabase.co";
        process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_mock_key_123";
        mockDbProfiles.clear();
        mockDbPlans.clear();
        mockResetCalls.length = 0;
        mockUpdateUserCalls.length = 0;
        delete lsStore.ai_diet_plans;

        // Helper to inspect buttons inside rendered React element tree
        const findElements = (node, pred, acc = []) => {
            if (!node || typeof node !== "object") return acc;
            if (Array.isArray(node)) {
                for (const child of node) findElements(child, pred, acc);
                return acc;
            }
            if (node.$$el) {
                const [type, props, ...children] = node.$$el;
                if (pred(type, props || {}, children)) acc.push({ type, props: props || {}, children });
                for (const child of children) findElements(child, pred, acc);
            }
            return acc;
        };
        const textOfNode = (node) => {
            if (node === null || node === undefined || typeof node === "boolean") return "";
            if (typeof node === "string" || typeof node === "number") return String(node);
            if (Array.isArray(node)) return node.map(textOfNode).join(" ");
            if (node.$$el) return node.$$el.slice(2).map(textOfNode).join(" ");
            return "";
        };

        // 9B-1: dbService derives user_id from authenticated session (no caller userId), enforces isolation & strict mapping
        await DT.services.auth.signOut();
        let caughtNoSessionErr = null;
        try {
            await DT.services.db.listPlans();
        } catch (err) {
            caughtNoSessionErr = err;
        }
        assert.ok(caughtNoSessionErr && caughtNoSessionErr.message.includes("session"));

        await DT.services.auth.signIn("user@example.com", "secret123"); // active session user-123
        await DT.services.db.upsertProfile({
            age: 29,
            weight: 74,
            height: 176,
            goal: "Muscle Gain",
            activity: "High Intensity (5-7 days/wk)",
            dietaryRestriction: "Vegetarian",
            customDietNote: "High protein"
        });
        const loadedUser1Profile = await DT.services.db.getProfile();
        assert.strictEqual(loadedUser1Profile.age, "29");
        assert.strictEqual(loadedUser1Profile.goal, "Muscle Gain");
        assert.strictEqual(loadedUser1Profile.customDietNote, "High protein");

        const savedDbPlan1 = await DT.services.db.savePlan(validFullPlan, "ai");
        assert.strictEqual(savedDbPlan1.id, validFullPlan.id);
        assert.ok(!("user_id" in savedDbPlan1));
        assert.ok(!("source" in savedDbPlan1));
        assert.ok(!("created_at" in savedDbPlan1));
        assert.ok(!("display_date" in savedDbPlan1));
        assert.deepStrictEqual(Object.keys(savedDbPlan1).sort(), ["date", "id", "meals", "profile", "summary", "tips"]);

        // Legacy unparseable date label preserved without breaking AI Coach or replacing with today's date
        const unparseableLegacyPlan = {
            id: "legacy_fall_1",
            date: "Fall 2026 Cut",
            profile: { ...feProfile },
            summary: { ...validFullPlan.summary },
            meals: [...validFullPlan.meals],
            tips: ["Stay consistent"]
        };
        const savedLegacyLabelPlan = await DT.services.db.savePlan(unparseableLegacyPlan, "migrated");
        assert.strictEqual(savedLegacyLabelPlan.date, "Fall 2026 Cut");
        assert.strictEqual(DT.utils.date.formatPlanDisplayDate(savedLegacyLabelPlan), "Fall 2026 Cut");

        // Switch session to user-456 -> sees zero profile and zero plans from user-123
        await DT.services.auth.signIn("user2@example.com", "secret123");
        assert.strictEqual(await DT.services.db.getProfile(), null);
        assert.strictEqual((await DT.services.db.listPlans()).length, 0);

        // Mapped DB plan (including preserved legacy label plan) passes strict /api/coach/chat validateCurrentPlan
        await DT.services.auth.signIn("user@example.com", "secret123");
        global.fetch = mockGeminiFetch;
        process.env.GEMINI_API_KEY = "test-phase2-secret-never-expose";
        setAuthVerifierForTesting(
            createMockAuthVerifier({
                "valid-test-token": { id: "user-123", email: "user@example.com" },
                "user2-test-token": { id: "user-456", email: "user2@example.com" }
            })
        );
        setRateLimitersForTesting(createInMemoryMockLimiters());
        const listedUser1Plans = await DT.services.db.listPlans();
        assert.strictEqual(listedUser1Plans.length, 2);
        const coachWithDbPlan = await invokeHandler(coachHandler, {
            method: "POST",
            bodyString: JSON.stringify({ history: [{ sender: "user", text: "Macros?" }], currentPlan: listedUser1Plans[0] }),
            remoteAddress: "198.51.100.123"
        });
        assert.strictEqual(coachWithDbPlan.status, 200);

        // Clean up user-123 plans via db.deletePlan
        await DT.services.db.deletePlan(validFullPlan.id);
        await DT.services.db.deletePlan(unparseableLegacyPlan.id);
        assert.strictEqual((await DT.services.db.listPlans()).length, 0);

        // 9B-2: Deferred auth callback (NO synchronous DB calls inside onAuthStateChange), token refresh no-dup, & profile prefill
        await DT.services.auth.signOut();
        renderApp();
        await new Promise((resolve) => setTimeout(resolve, 20));
        mockDbCalls.length = 0;

        // Fire SIGNED_IN directly via Supabase onAuthStateChange -> ZERO synchronous DB queries inside callback!
        mockClientSession = { access_token: "valid-test-token", user: { id: "user-123", email: "user@example.com" } };
        if (mockAuthListener) mockAuthListener("SIGNED_IN", mockClientSession);
        assert.strictEqual(mockDbCalls.length, 0, "No DB queries may run synchronously inside onAuthStateChange");
        renderApp(); // React renders and schedules deferred setTimeout(0) effect
        assert.strictEqual(mockDbCalls.length, 0, "Deferred timer has not fired synchronously on render");
        await new Promise((resolve) => setTimeout(resolve, 30)); // let deferred effect run
        assert.ok(mockDbCalls.length >= 2, "Account data loaded after auth callback released");
        renderApp();
        capturedProps.Header.onSelectTab("generator");
        renderApp();
        assert.strictEqual(capturedProps.DietGeneratorForm.formData.age, "29", "Saved cloud profile prefilled in form");
        assert.strictEqual(capturedProps.DietGeneratorForm.customDietNote, "High protein");

        // TOKEN_REFRESHED for same user does NOT trigger duplicate DB load
        const callsBeforeRefresh = mockDbCalls.length;
        if (mockAuthListener) mockAuthListener("TOKEN_REFRESHED", mockClientSession);
        renderApp();
        await new Promise((resolve) => setTimeout(resolve, 20));
        assert.strictEqual(mockDbCalls.length, callsBeforeRefresh, "TOKEN_REFRESHED must not re-fetch account data");

        // 9B-3: LocalStorage migration confirmation UX, failure preservation, persistent "Keep Local Only", & idempotency
        const legacyLocalPlan = {
            profile: { ...feProfile },
            summary: { ...validFullPlan.summary },
            meals: [...validFullPlan.meals],
            tips: ["Legacy tip"]
        };
        const legacyPlanWithId = { ...validFullPlan, id: "plan_1733280000123" };
        lsStore.ai_diet_plans = JSON.stringify([legacyPlanWithId, legacyLocalPlan]);

        assert.strictEqual(
            DT.services.db.deriveClientId(legacyLocalPlan),
            DT.services.db.deriveClientId({ ...legacyLocalPlan })
        );
        assert.ok(DT.services.db.deriveClientId(legacyLocalPlan).startsWith("legacy_"));

        await DT.services.auth.signOut();
        renderApp();
        await DT.services.auth.signIn("user@example.com", "secret123");
        renderApp();
        await new Promise((resolve) => setTimeout(resolve, 30));
        let tree = renderApp();

        // Must NOT auto-import! Import confirmation banner must appear and localStorage remains intact
        assert.strictEqual([...mockDbPlans.values()].filter((r) => r.user_id === "user-123").length, 0);
        assert.ok(lsStore.ai_diet_plans);
        const importBtns = findElements(tree, (t, p, c) => t === "button" && textOfNode({ $$el: [t, p, ...c] }).includes("Import Plans"));
        const keepLocalBtns = findElements(tree, (t, p, c) => t === "button" && textOfNode({ $$el: [t, p, ...c] }).includes("Keep Local Only"));
        assert.strictEqual(importBtns.length, 1);
        assert.strictEqual(keepLocalBtns.length, 1);

        // If DB import fails -> localStorage MUST remain untouched so user loses nothing
        mockNextDbError = { table: "diet_plans", op: "upsert", message: "Simulated Supabase outage" };
        await importBtns[0].props.onClick();
        await new Promise((resolve) => setTimeout(resolve, 20));
        tree = renderApp();
        assert.ok(lsStore.ai_diet_plans, "LocalStorage must be preserved on migration failure");
        assert.ok(capturedProps.StatusBanner.message.includes("Failed to import"));

        // Retry successful import -> clears LocalStorage & loads imported plans without duplicates
        const retryImportBtns = findElements(tree, (t, p, c) => t === "button" && textOfNode({ $$el: [t, p, ...c] }).includes("Import Plans"));
        await retryImportBtns[0].props.onClick();
        await new Promise((resolve) => setTimeout(resolve, 30));
        tree = renderApp();
        assert.strictEqual(lsStore.ai_diet_plans, undefined, "LocalStorage cleared after successful import");
        assert.strictEqual([...mockDbPlans.values()].filter((r) => r.user_id === "user-123").length, 2);

        // Idempotent retry of same plans does NOT create duplicates
        await DT.services.db.importLegacyPlans([legacyPlanWithId, legacyLocalPlan]);
        assert.strictEqual([...mockDbPlans.values()].filter((r) => r.user_id === "user-123").length, 2);

        // "Keep Local Only" persists across signOut/re-login refresh for user-456 WITHOUT deleting local plans
        lsStore.ai_diet_plans = JSON.stringify([{ ...validFullPlan, id: "plan_1733280000999" }]);
        await DT.services.auth.signOut();
        renderApp();
        await DT.services.auth.signIn("user2@example.com", "secret123");
        renderApp();
        await new Promise((resolve) => setTimeout(resolve, 30));
        tree = renderApp();
        const cancelImportBtns = findElements(tree, (t, p, c) => t === "button" && textOfNode({ $$el: [t, p, ...c] }).includes("Keep Local Only"));
        assert.strictEqual(cancelImportBtns.length, 1);
        cancelImportBtns[0].props.onClick();
        tree = renderApp();
        assert.ok(lsStore.ai_diet_plans, "Keep Local Only must preserve localStorage");
        assert.strictEqual([...mockDbPlans.values()].filter((r) => r.user_id === "user-456").length, 0);

        // Re-signing in as user2@example.com (refresh simulation) does NOT re-show import banner
        await DT.services.auth.signOut();
        renderApp();
        await DT.services.auth.signIn("user2@example.com", "secret123");
        renderApp();
        await new Promise((resolve) => setTimeout(resolve, 30));
        tree = renderApp();
        assert.strictEqual(
            findElements(tree, (t, p, c) => t === "button" && textOfNode({ $$el: [t, p, ...c] }).includes("Import Plans")).length,
            0,
            "Keep Local Only choice must persist across refresh for this user"
        );
        delete lsStore.ai_diet_plans;
        delete lsStore.ai_diet_import_dismissed;

        // 9B-4: Logout cleanup, UI handleDeletePlan (active plan deletion), & stale async race guard
        await DT.services.auth.signOut();
        renderApp();
        await DT.services.auth.signIn("user@example.com", "secret123");
        renderApp();
        await new Promise((resolve) => setTimeout(resolve, 30));
        renderApp();
        capturedProps.Header.onSelectTab("history");
        renderApp();
        assert.strictEqual(capturedProps.PlanHistoryView.savedPlans.length, 2);
        const activePlanIdBeforeDelete = capturedProps.PlanHistoryView.currentPlan.id;
        await capturedProps.PlanHistoryView.onDeletePlan(activePlanIdBeforeDelete, { stopPropagation() { } });
        await new Promise((resolve) => setTimeout(resolve, 20));
        renderApp();
        assert.strictEqual(capturedProps.PlanHistoryView.savedPlans.length, 1);
        assert.ok(capturedProps.PlanHistoryView.currentPlan && capturedProps.PlanHistoryView.currentPlan.id !== activePlanIdBeforeDelete);

        capturedProps.Header.onSelectTab("chat");
        renderApp();
        await capturedProps.AuthModal.onSignOut();
        await new Promise((resolve) => setTimeout(resolve, 20));
        renderApp();
        assert.strictEqual(capturedProps.CoachChatView.chatMessages.length, 1);
        assert.strictEqual(capturedProps.Header.authState.user, null);
        capturedProps.Header.onSelectTab("history");
        renderApp();
        assert.strictEqual(capturedProps.PlanHistoryView.savedPlans.length, 0);
        capturedProps.Header.onSelectTab("generator");
        renderApp();
        assert.strictEqual(capturedProps.DietGeneratorForm.formData.age, "");
        assert.strictEqual(capturedProps.DietGeneratorForm.customDietNote, "");

        // Stale async response from user-123 must NOT overwrite user-456
        mockDbDelayMs = 60;
        await DT.services.auth.signIn("user@example.com", "secret123"); // slow async load for user-123
        renderApp();
        await new Promise((resolve) => setTimeout(resolve, 10)); // deferred timer starts user-123 fetch
        mockDbDelayMs = 0;
        await DT.services.auth.signIn("user2@example.com", "secret123"); // fast load for user-456 (empty plans)
        renderApp();
        await new Promise((resolve) => setTimeout(resolve, 100)); // wait for stale user-123 response
        renderApp();
        capturedProps.Header.onSelectTab("history");
        renderApp();
        assert.strictEqual(capturedProps.PlanHistoryView.savedPlans.length, 0, "Stale user-123 load must not leak into user-456");

        // 9B-5: Cloud save failure keeps UI functional with clear warning
        capturedProps.Header.onSelectTab("generator");
        renderApp();
        capturedProps.DietGeneratorForm.onInputChange("age", "28");
        capturedProps.DietGeneratorForm.onInputChange("weight", "70");
        capturedProps.DietGeneratorForm.onInputChange("height", "175");
        capturedProps.DietGeneratorForm.onInputChange("goal", "Weight Loss");
        capturedProps.DietGeneratorForm.onInputChange("activity", "Moderate Exercise (3-4 days/wk)");
        capturedProps.DietGeneratorForm.onInputChange("dietaryRestriction", "Vegetarian");
        renderApp();
        mockNextDbError = { table: "diet_plans", op: "upsert", message: "Cloud write failed" };
        await capturedProps.DietGeneratorForm.onSubmit({ preventDefault() { } });
        await new Promise((resolve) => setTimeout(resolve, 40));
        renderApp();
        assert.strictEqual(capturedProps.Header.activeTab, "plan");
        assert.ok(capturedProps.DietPlanView.currentPlan);
        assert.ok(capturedProps.StatusBanner.message.includes("saving to your cloud account failed"));

        // 9B-6: Forgot Password, expired recovery URL with existing session, & PASSWORD_RECOVERY update (incl. signOut failure)
        await DT.services.auth.resetPasswordForEmail("anyone@example.com");
        assert.strictEqual(mockResetCalls.length, 1);
        assert.strictEqual(mockResetCalls[0].email, "anyone@example.com");
        assert.strictEqual(mockResetCalls[0].opts?.redirectTo, "https://diet.example.test");

        // Expired/invalid recovery URL detection STILL surfaces authError even when another session already exists!
        mockClientSession = { access_token: "user2-test-token", user: { id: "user-456", email: "user2@example.com" } };
        mockLocation.hash = "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired";
        const recoveryErrWithExistingSession = await DT.services.auth.initAuth(() => { });
        assert.ok(recoveryErrWithExistingSession.user, "Existing session preserved");
        assert.ok(recoveryErrWithExistingSession.authError.includes("expired"), "Expired recovery error must NOT be suppressed");
        assert.ok(mockReplaceStateCalls.length >= 1);

        // Re-wire App listener & fire PASSWORD_RECOVERY event -> sets App modal to recovery mode
        let observedAppState = null;
        await DT.services.auth.initAuth((state) => {
            observedAppState = state;
        });
        mockClientSession = { access_token: "recovery-tok", user: { id: "user-123", email: "user@example.com" } };
        if (mockAuthListener) {
            mockAuthListener("PASSWORD_RECOVERY", mockClientSession);
        }
        assert.strictEqual(observedAppState.isPasswordRecovery, true);

        // Render AuthModal directly inside sandbox to test Forgot mode, validation, update errors, & signOut failure after update
        const modalHookStates = [];
        const modalHookEffects = [];
        const origUseState = activeUseState;
        const origUseEffect = activeUseEffect;
        let mIdx = 0;
        let mEffIdx = 0;
        activeUseState = (init) => {
            const idx = mIdx++;
            if (!(idx in modalHookStates)) modalHookStates[idx] = typeof init === "function" ? init() : init;
            return [modalHookStates[idx], (n) => { modalHookStates[idx] = typeof n === "function" ? n(modalHookStates[idx]) : n; }];
        };
        activeUseEffect = (fn, deps) => {
            const idx = mEffIdx++;
            const prev = modalHookEffects[idx];
            const changed =
                !prev ||
                !Array.isArray(deps) ||
                deps.length !== prev.deps.length ||
                deps.some((d, i) => d !== prev.deps[i]);
            if (changed) {
                if (prev && typeof prev.cleanup === "function") prev.cleanup();
                const cleanup = fn();
                modalHookEffects[idx] = { deps: Array.isArray(deps) ? [...deps] : [], fn, cleanup };
            }
        };

        const renderAuthModal = (props) => {
            mIdx = 0;
            mEffIdx = 0;
            return DT.components.AuthModal(props);
        };

        // Even with existing user, initialMode="forgot" with authError renders Reset Password form (not AccountView)
        const existingUserExpiredProps = {
            isOpen: true,
            authState: {
                checking: false,
                configured: true,
                user: { id: "user-456", email: "user2@example.com" },
                authError: "This password recovery link is invalid, expired, or has already been used."
            },
            initialMode: "forgot",
            onClose: () => { },
            onResetPassword: (em) => DT.services.auth.resetPasswordForEmail(em)
        };
        renderAuthModal(existingUserExpiredProps);
        const existingUserExpiredTree = renderAuthModal(existingUserExpiredProps);
        assert.ok(textOfNode(existingUserExpiredTree).includes("Reset Password"));
        assert.ok(textOfNode(existingUserExpiredTree).includes("expired"));

        // Fresh modal for Forgot Password? button + Recovery validation & updates
        modalHookStates.length = 0;
        modalHookEffects.length = 0;
        const modalTree = renderAuthModal({
            isOpen: true,
            authState: { checking: false, configured: true, user: null, isPasswordRecovery: false },
            initialMode: "signin",
            onClose: () => { },
            onSignIn: async () => { },
            onSignUp: async () => ({}),
            onSignOut: async () => { },
            onResetPassword: (em) => DT.services.auth.resetPasswordForEmail(em),
            onUpdatePassword: async (pw) => await capturedProps.AuthModal.onUpdatePassword(pw)
        });
        const forgotBtns = findElements(modalTree, (t, p, c) => t === "button" && textOfNode({ $$el: [t, p, ...c] }).includes("Forgot Password?"));
        assert.strictEqual(forgotBtns.length, 1);

        const runHandleUpdatePassword = async (pw) => {
            await DT.services.auth.updatePassword(pw);
            try {
                await DT.services.auth.signOut();
            } catch {
                return {
                    passwordUpdated: true,
                    signOutFailed: true,
                    signOutWarning: "Automatic sign-out failed. Please sign out manually before signing in with another account."
                };
            }
            return { passwordUpdated: true, signOutFailed: false };
        };

        const recoveryModalProps = {
            isOpen: true,
            authState: { checking: false, configured: true, user: { id: "user-123", email: "user@example.com" }, isPasswordRecovery: true },
            initialMode: "recovery",
            onClose: () => { },
            onUpdatePassword: runHandleUpdatePassword
        };
        renderAuthModal(recoveryModalProps);
        let recoveryModeTree = renderAuthModal(recoveryModalProps);
        const pwInputs = findElements(recoveryModeTree, (t, p) => t === "input" && p.type === "password");
        assert.strictEqual(pwInputs.length, 2);

        // Short password rejected client-side
        pwInputs[0].props.onChange({ target: { value: "short" } });
        pwInputs[1].props.onChange({ target: { value: "short" } });
        recoveryModeTree = renderAuthModal(recoveryModalProps);
        await findElements(recoveryModeTree, (t) => t === "form")[0].props.onSubmit({ preventDefault() { } });
        assert.strictEqual(mockUpdateUserCalls.length, 0, "Short password must not call updateUser");

        // Mismatched confirmation rejected client-side
        findElements(recoveryModeTree, (t, p) => t === "input" && p.type === "password")[0].props.onChange({ target: { value: "newpass123" } });
        findElements(recoveryModeTree, (t, p) => t === "input" && p.type === "password")[1].props.onChange({ target: { value: "different123" } });
        recoveryModeTree = renderAuthModal(recoveryModalProps);
        await findElements(recoveryModeTree, (t) => t === "form")[0].props.onSubmit({ preventDefault() { } });
        assert.strictEqual(mockUpdateUserCalls.length, 0, "Mismatched password must not call updateUser");

        // Expired recovery session error from Supabase updateUser surfaces clear message
        mockNextUpdateUserError = { message: "Auth session missing!" };
        findElements(recoveryModeTree, (t, p) => t === "input" && p.type === "password")[0].props.onChange({ target: { value: "newpass123" } });
        findElements(recoveryModeTree, (t, p) => t === "input" && p.type === "password")[1].props.onChange({ target: { value: "newpass123" } });
        recoveryModeTree = renderAuthModal(recoveryModalProps);
        await findElements(recoveryModeTree, (t) => t === "form")[0].props.onSubmit({ preventDefault() { } });
        assert.strictEqual(mockUpdateUserCalls.length, 1);
        const updateErrTree = renderAuthModal(recoveryModalProps);
        assert.ok(textOfNode(updateErrTree).includes("expired or is no longer valid"));

        // Matching >= 6 chars where updateUser succeeds but signOut fails -> STILL reports update succeeded + signOut warning!
        mockNextSignOutError = { message: "Sign out failed" };
        recoveryModeTree = renderAuthModal(recoveryModalProps);
        await findElements(recoveryModeTree, (t) => t === "form")[0].props.onSubmit({ preventDefault() { } });
        assert.strictEqual(mockUpdateUserCalls.length, 2);
        const partialOkTree = renderAuthModal({
            isOpen: true,
            authState: { checking: false, configured: true, user: { id: "user-123", email: "user@example.com" }, isPasswordRecovery: false },
            initialMode: "recovery",
            onClose: () => { },
            onSignOut: () => DT.services.auth.signOut()
        });
        assert.ok(textOfNode(partialOkTree).includes("Your password has been updated."));
        assert.ok(textOfNode(partialOkTree).includes("Automatic sign-out failed"));

        // Matching >= 6 chars where both updateUser and signOut succeed -> returns to Sign In with success message
        modalHookStates.length = 0;
        modalHookEffects.length = 0;
        renderAuthModal(recoveryModalProps);
        recoveryModeTree = renderAuthModal(recoveryModalProps);
        findElements(recoveryModeTree, (t, p) => t === "input" && p.type === "password")[0].props.onChange({ target: { value: "finalpass123" } });
        findElements(recoveryModeTree, (t, p) => t === "input" && p.type === "password")[1].props.onChange({ target: { value: "finalpass123" } });
        recoveryModeTree = renderAuthModal(recoveryModalProps);
        await findElements(recoveryModeTree, (t) => t === "form")[0].props.onSubmit({ preventDefault() { } });
        assert.strictEqual(mockUpdateUserCalls.length, 3);
        assert.strictEqual(mockUpdateUserCalls[2].password, "finalpass123");
        const postUpdateTree = renderAuthModal({
            isOpen: true,
            authState: { checking: false, configured: true, user: null, isPasswordRecovery: false },
            initialMode: "recovery",
            onClose: () => { }
        });
        assert.ok(textOfNode(postUpdateTree).includes("Sign In"));
        assert.ok(textOfNode(postUpdateTree).includes("Please sign in with your new password"));

        // App-level regression tests for stale authError cleanup & updatePassword + signOut failure
        activeUseState = origUseState;
        activeUseEffect = origUseEffect;

        // Mount fresh App instance with expired recovery URL + existing session -> onClose clears authError
        mockClientSession = { access_token: "user2-test-token", user: { id: "user-456", email: "user2@example.com" } };
        mockLocation.hash = "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired";
        hookStates.length = 0;
        hookRefs.length = 0;
        for (const eff of hookEffects) {
            if (eff && typeof eff.cleanup === "function") eff.cleanup();
        }
        hookEffects.length = 0;
        renderApp();
        await new Promise((resolve) => setTimeout(resolve, 30));
        renderApp();
        assert.strictEqual(capturedProps.AuthModal.isOpen, true);
        assert.strictEqual(capturedProps.AuthModal.initialMode, "forgot");
        assert.ok(capturedProps.AuthModal.authState.authError.includes("expired"));

        capturedProps.AuthModal.onClose();
        renderApp();
        assert.strictEqual(capturedProps.AuthModal.isOpen, false);
        assert.strictEqual(capturedProps.AuthModal.authState.authError, null);

        capturedProps.Header.onOpenAuthModal();
        renderApp();
        assert.strictEqual(capturedProps.AuthModal.isOpen, true);
        assert.strictEqual(capturedProps.AuthModal.initialMode, "signin");
        assert.strictEqual(capturedProps.AuthModal.authState.authError, null);

        // Switch hook delegates to AuthModal to verify rendered modal has ZERO stale recovery error
        activeUseState = (init) => {
            const idx = mIdx++;
            if (!(idx in modalHookStates)) modalHookStates[idx] = typeof init === "function" ? init() : init;
            return [modalHookStates[idx], (n) => { modalHookStates[idx] = typeof n === "function" ? n(modalHookStates[idx]) : n; }];
        };
        activeUseEffect = (fn, deps) => {
            const idx = mEffIdx++;
            const prev = modalHookEffects[idx];
            const changed =
                !prev ||
                !Array.isArray(deps) ||
                deps.length !== prev.deps.length ||
                deps.some((d, i) => d !== prev.deps[i]);
            if (changed) {
                if (prev && typeof prev.cleanup === "function") prev.cleanup();
                const cleanup = fn();
                modalHookEffects[idx] = { deps: Array.isArray(deps) ? [...deps] : [], fn, cleanup };
            }
        };
        modalHookStates.length = 0;
        modalHookEffects.length = 0;
        renderAuthModal(capturedProps.AuthModal);
        const reopenedModalTree = renderAuthModal(capturedProps.AuthModal);
        assert.ok(!textOfNode(reopenedModalTree).includes("expired"), "Reopened modal must not show stale recovery error");
        activeUseState = origUseState;
        activeUseEffect = origUseEffect;

        // App-level PASSWORD_RECOVERY -> updateUser succeeds, signOut fails -> keeps authenticated user, shows warning, loads user data, manual signOut still works
        mockClientSession = { access_token: "recovery-tok", user: { id: "user-123", email: "user@example.com" } };
        if (mockAuthListener) mockAuthListener("PASSWORD_RECOVERY", mockClientSession);
        renderApp();
        assert.strictEqual(capturedProps.AuthModal.initialMode, "recovery");
        assert.strictEqual(capturedProps.AuthModal.authState.isPasswordRecovery, true);

        mockNextSignOutError = { message: "Sign out failed" };
        const appUpdateRes = await capturedProps.AuthModal.onUpdatePassword("recoveredpass123");
        assert.strictEqual(appUpdateRes.passwordUpdated, true);
        assert.strictEqual(appUpdateRes.signOutFailed, true);
        renderApp();
        await new Promise((resolve) => setTimeout(resolve, 40));
        renderApp();
        assert.strictEqual(capturedProps.AuthModal.authState.isPasswordRecovery, false);
        assert.strictEqual(capturedProps.AuthModal.authState.user.id, "user-123");
        assert.ok(capturedProps.StatusBanner.message.includes("automatic sign-out failed"));
        capturedProps.Header.onSelectTab("history");
        renderApp();
        assert.strictEqual(capturedProps.PlanHistoryView.savedPlans.length, 1, "Authenticated user-123 data loads after recovery if session remains active");

        // Manual sign-out succeeds cleanly afterward
        await capturedProps.AuthModal.onSignOut();
        await new Promise((resolve) => setTimeout(resolve, 20));
        renderApp();
        assert.strictEqual(capturedProps.AuthModal.authState.user, null);
        assert.strictEqual(capturedProps.PlanHistoryView.savedPlans.length, 0);

        clearTimeout(hookRefs[1]?.current);
        testPass("Phase 3 repair: deferred auth callback, session userId, legacy dates, recovery errors & persistent import dismissal verified");

        // ------------------------------------------------------------
        // 10. Phase 2.2: Local Timezone Date Formatting & View Rendering
        // ------------------------------------------------------------
        process.env.TZ = "Asia/Kolkata";
        const { formatPlanDisplayDate } = DT.utils.date;
        const exampleUtcMs = Date.UTC(2026, 11, 6, 9, 20, 0); // Dec 6, 2026, 09:20 UTC -> 02:50 PM IST

        // Epoch-based backend plan (server pre-formatted UTC string ignored in favor of plan_<epoch>)
        const utcBackendPlan = {
            ...validFullPlan,
            id: `plan_${exampleUtcMs}`,
            date: "Dec 6, 2026, 09:20 AM"
        };
        assert.strictEqual(formatPlanDisplayDate(utcBackendPlan), "Dec 6, 2026, 02:50 PM");

        // Epoch-based fallback plan timestamp
        const originalDateNow = Date.now;
        Date.now = () => exampleUtcMs;
        let fallbackDatedPlan;
        try {
            fallbackDatedPlan = DT.services.dietPlan.generateFallbackPlan(feProfile);
        } finally {
            Date.now = originalDateNow;
        }
        assert.strictEqual(fallbackDatedPlan.id, `plan_${exampleUtcMs}`);
        assert.strictEqual(formatPlanDisplayDate(fallbackDatedPlan), "Dec 6, 2026, 02:50 PM");

        // ISO-8601 UTC and explicit offset timestamps
        assert.strictEqual(
            formatPlanDisplayDate({ id: "custom_utc", date: "2026-12-06T09:20:00.000Z" }),
            "Dec 6, 2026, 02:50 PM"
        );
        assert.strictEqual(
            formatPlanDisplayDate({ id: "custom_offset_zero", date: "2026-12-06T09:20:00+00:00" }),
            "Dec 6, 2026, 02:50 PM"
        );
        assert.strictEqual(
            formatPlanDisplayDate({ id: "custom_offset_est", date: "2026-12-06T04:20:00-05:00" }),
            "Dec 6, 2026, 02:50 PM"
        );

        // Legacy custom IDs with legacy date strings remain unchanged
        assert.strictEqual(
            formatPlanDisplayDate({ id: "legacy_plan_1", date: "Nov 30, 2026, 12:00 PM" }),
            "Nov 30, 2026, 12:00 PM"
        );

        // Missing or invalid timestamps never produce "Invalid Date"
        const invalidTimestampInputs = [
            null,
            undefined,
            {},
            { id: "plan_abc" },
            { id: "plan_99999999999999999999" },
            { id: "custom_bad", date: null },
            { id: "custom_bad", date: "   " },
            { id: "custom_bad", date: "Invalid Date" },
            { id: "custom_bad_iso", date: "2026-99-99T00:00:00Z" }
        ];
        for (const badPlan of invalidTimestampInputs) {
            const outDate = formatPlanDisplayDate(badPlan);
            assert.strictEqual(outDate, "");
            assert.ok(!String(outDate).includes("Invalid Date"));
        }

        // Verify DietPlanView and PlanHistoryView both render using formatPlanDisplayDate
        const collectText = (node) => {
            if (node === null || node === undefined || typeof node === "boolean") return "";
            if (typeof node === "string" || typeof node === "number") return String(node);
            if (Array.isArray(node)) return node.map(collectText).join(" ");
            if (node.$$el) return node.$$el.slice(2).map(collectText).join(" ");
            return "";
        };

        const renderedPlanTree = DT.components.DietPlanView({
            currentPlan: utcBackendPlan,
            onNavigate: () => { }
        });
        const planViewText = collectText(renderedPlanTree);
        assert.ok(planViewText.includes("Generated on Dec 6, 2026, 02:50 PM"));
        assert.ok(!planViewText.includes("09:20 AM"));

        const renderedHistoryTree = DT.components.PlanHistoryView({
            savedPlans: [utcBackendPlan],
            currentPlan: utcBackendPlan,
            onSelectPlan: () => { },
            onDeletePlan: () => { }
        });
        const historyViewText = collectText(renderedHistoryTree);
        assert.ok(historyViewText.includes("Vegetarian, Nut-free • Dec 6, 2026, 02:50 PM"));
        assert.ok(!historyViewText.includes("09:20 AM"));

        // Verify AI Coach currentPlan validation remains compatible
        global.fetch = mockGeminiFetch;
        process.env.GEMINI_API_KEY = "test-phase2-secret-never-expose";
        setRateLimitersForTesting(createInMemoryMockLimiters());
        setAuthVerifierForTesting(createMockAuthVerifier());
        const coachWithTzPlan = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: {
                history: [{ sender: "user", text: "Explain my macros" }],
                currentPlan: utcBackendPlan
            },
            remoteAddress: "198.51.100.88"
        });
        assert.strictEqual(coachWithTzPlan.status, 200);
        testPass("Phase 2.2 timezone helper formats UTC/ISO/legacy dates in local TZ and views/coach stay compatible");

        console.log(`\nALL ${passed} TESTS PASSED`);
    } finally {
        global.fetch = originalFetch;
        resetRateLimiters();
        resetAuthVerifier();
        for (const [key, val] of Object.entries(savedEnv)) {
            if (val === undefined) {
                delete process.env[key];
            } else {
                process.env[key] = val;
            }
        }
    }
}

runTests().catch((err) => {
    console.error("TEST SUITE FAILED:", err);
    process.exit(1);
});

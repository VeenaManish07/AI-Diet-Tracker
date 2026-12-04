const assert = require("assert");
const { EventEmitter } = require("events");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");

const healthHandler = require(path.join(ROOT, "api/health.js"));
const dietHandler = require(path.join(ROOT, "api/diet/generate.js"));
const coachHandler = require(path.join(ROOT, "api/coach/chat.js"));
const { MAX_BODY_BYTES, measurePreParsedJsonBytes } = require(path.join(ROOT, "api/_lib/http.js"));
const { serveStatic } = require(path.join(ROOT, "scripts/dev-server.js"));

function createMockReq({
    method = "GET",
    headers = { "content-type": "application/json" },
    bodyString = null,
    bodyChunks = null,
    parsedBody = undefined
} = {}) {
    const req = new EventEmitter();
    req.method = method;
    req.headers = headers;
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

async function runTests() {
    const originalFetch = global.fetch;
    const originalApiKey = process.env.GEMINI_API_KEY;
    let passed = 0;

    function testPass(name) {
        passed += 1;
        console.log(`PASS [${passed}]: ${name}`);
    }

    try {
        // ------------------------------------------------------------
        // 1. Health endpoint & Method Enforcement
        // ------------------------------------------------------------
        delete process.env.GEMINI_API_KEY;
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

        // Pre-parsed objects containing 60,000 quotation marks (~120 KB serialized) -> 413
        out = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: {
                history: [{ sender: "user", text: '"'.repeat(60000) }]
            }
        });
        assert.strictEqual(out.status, 413);
        assert.strictEqual(out.json().error.code, "PAYLOAD_TOO_LARGE");

        // Pre-parsed objects containing 60,000 newline characters (~120 KB serialized) -> 413
        out = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: {
                history: [{ sender: "user", text: "\n".repeat(60000) }]
            }
        });
        assert.strictEqual(out.status, 413);
        assert.strictEqual(out.json().error.code, "PAYLOAD_TOO_LARGE");
        testPass("Pre-parsed 60,000 quotes and 60,000 newlines rejected with 413");

        // Spoofed small Content-Length with oversized raw stream -> 413
        const oversizedString = "x".repeat(MAX_BODY_BYTES + 100);
        out = await invokeHandler(dietHandler, {
            method: "POST",
            headers: { "content-type": "application/json", "content-length": "15" },
            bodyString: JSON.stringify({ goal: oversizedString })
        });
        assert.strictEqual(out.status, 413);
        assert.strictEqual(out.json().error.code, "PAYLOAD_TOO_LARGE");

        // Spoofed small Content-Length with oversized pre-parsed body -> 413
        out = await invokeHandler(coachHandler, {
            method: "POST",
            headers: { "content-type": "application/json", "content-length": "20" },
            parsedBody: {
                history: [{ sender: "user", text: "Hello" }],
                currentPlan: { profile: { goal: oversizedString } }
            }
        });
        assert.strictEqual(out.status, 413);
        assert.strictEqual(out.json().error.code, "PAYLOAD_TOO_LARGE");

        // Multi-chunk raw stream exceeding 100 KB -> 413
        out = await invokeHandler(dietHandler, {
            method: "POST",
            bodyChunks: [
                '{"goal":"',
                "a".repeat(50000),
                "b".repeat(50000),
                "c".repeat(5000),
                '"}'
            ]
        });
        assert.strictEqual(out.status, 413);
        assert.strictEqual(out.json().error.code, "PAYLOAD_TOO_LARGE");
        testPass("Spoofed small Content-Length and multi-chunk oversized streams rejected with 413");

        // Multi-byte UTF-8 raw stream > MAX_BODY_BYTES
        const multiBytePayload = JSON.stringify({ goal: "\u{1F600}".repeat(30000) });
        assert.ok(Buffer.byteLength(multiBytePayload, "utf8") > MAX_BODY_BYTES);
        out = await invokeHandler(coachHandler, {
            method: "POST",
            bodyString: multiBytePayload
        });
        assert.strictEqual(out.status, 413);

        // Valid and oversized Buffer pre-parsed bodies
        const validBufferBody = Buffer.from(JSON.stringify({ age: "bad" }), "utf8");
        out = await invokeHandler(dietHandler, {
            method: "POST",
            parsedBody: validBufferBody
        });
        assert.strictEqual(out.status, 400); // Parsed JSON successfully, failed profile validation

        const oversizedBufferBody = Buffer.from(JSON.stringify({ goal: oversizedString }), "utf8");
        out = await invokeHandler(dietHandler, {
            method: "POST",
            parsedBody: oversizedBufferBody
        });
        assert.strictEqual(out.status, 413);
        testPass("Valid and oversized Buffer pre-parsed bodies handled accurately");

        // Exact 102,400-byte boundary accepted vs 102,401-byte boundary rejected
        // Build a valid JSON object of exact length 102,400: {"history":[{"sender":"user","text":"..."}]}
        const prefix = '{"history":[{"sender":"user","text":"';
        const suffix = '"}]}';
        const fillerLenAtLimit = MAX_BODY_BYTES - Buffer.byteLength(prefix + suffix, "utf8");
        // Use valid history length by splitting across 26 messages of 3,900 chars + remainder,
        // or test readJsonBody boundary on valid JSON with {"a":"..."} (102,400 bytes -> passes readJsonBody -> 400 validation)
        const exactJsonPrefix = '{"a":"';
        const exactJsonSuffix = '"}';
        const exactPad = MAX_BODY_BYTES - exactJsonPrefix.length - exactJsonSuffix.length;
        const exact102400Str = exactJsonPrefix + "x".repeat(exactPad) + exactJsonSuffix;
        const exact102401Str = exactJsonPrefix + "x".repeat(exactPad + 1) + exactJsonSuffix;
        assert.strictEqual(Buffer.byteLength(exact102400Str, "utf8"), 102400);
        assert.strictEqual(Buffer.byteLength(exact102401Str, "utf8"), 102401);

        // Raw stream boundary
        out = await invokeHandler(dietHandler, { method: "POST", bodyString: exact102400Str });
        assert.strictEqual(out.status, 400); // Passed 100 KB body check, reached schema validation
        out = await invokeHandler(dietHandler, { method: "POST", bodyString: exact102401Str });
        assert.strictEqual(out.status, 413);

        // Pre-parsed object boundary
        const exact102400Obj = { a: "x".repeat(exactPad) };
        const exact102401Obj = { a: "x".repeat(exactPad + 1) };
        assert.strictEqual(Buffer.byteLength(JSON.stringify(exact102400Obj), "utf8"), 102400);
        assert.strictEqual(Buffer.byteLength(JSON.stringify(exact102401Obj), "utf8"), 102401);
        out = await invokeHandler(dietHandler, { method: "POST", parsedBody: exact102400Obj });
        assert.strictEqual(out.status, 400); // Passed 100 KB body check, reached schema validation
        out = await invokeHandler(dietHandler, { method: "POST", parsedBody: exact102401Obj });
        assert.strictEqual(out.status, 413);
        assert.ok(fillerLenAtLimit > 0);
        testPass("Exact 102,400-byte boundary accepted and 102,401-byte rejected (raw & pre-parsed)");

        // Circular, deeply nested, BigInt, and shared (non-circular) object references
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

        // Repeated shared object within 100 KB is valid (not rejected as circular)
        const smallShared = { sender: "user", text: "Hello coach" };
        out = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: { history: [smallShared, smallShared, smallShared] }
        });
        assert.notStrictEqual(out.status, 400); // Reaches Gemini service (503 since key unset)
        assert.strictEqual(out.status, 503);

        // Repeated shared object whose serialized total > 100 KB -> 413
        const largeShared = { sender: "user", text: "y".repeat(38000) };
        out = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: { history: [largeShared, largeShared, largeShared] }
        });
        assert.strictEqual(out.status, 413);
        testPass("Circular, deep nesting, BigInt, and shared non-circular references handled accurately");

        // ------------------------------------------------------------
        // 4. Strict Numeric Validation (age, weight, height)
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
                parsedBody: {
                    ...badNums,
                    goal: "Weight Loss",
                    activity: "Moderate Exercise (3-4 days/wk)"
                }
            });
            assert.strictEqual(
                out.status,
                400,
                `Expected 400 for numeric case: ${JSON.stringify(badNums)}, got ${out.status}`
            );
        }
        testPass("Invalid numeric types (booleans, arrays, objects, NaN, Infinity, bad strings) rejected with 400");

        // ------------------------------------------------------------
        // 5. Coach History & Control Character Validation
        // ------------------------------------------------------------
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
            out = await invokeHandler(coachHandler, {
                method: "POST",
                parsedBody: badCoachBody
            });
            assert.strictEqual(out.status, 400, `Expected 400 for coach history case, got ${out.status}`);
        }
        testPass("Coach history bounds (>100 items, >4000 chars, invalid sender, whitespace, control chars) rejected");

        // ------------------------------------------------------------
        // 6. Strengthened currentPlan Nested Validation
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
            summary: {
                calories: 1800,
                protein: 135,
                carbs: 145,
                fats: 50,
                waterLiters: 2.5
            },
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
                meals: Array.from({ length: 13 }, (_, idx) => ({
                    type: "Snack",
                    name: `Meal ${idx}`
                }))
            },
            {
                ...validFullPlan,
                meals: [{ type: "Breakfast", name: "Oats", nested: { bad: 1 } }]
            },
            {
                ...validFullPlan,
                meals: [{ type: "Breakfast", name: "A".repeat(151) }]
            },
            {
                ...validFullPlan,
                meals: [{ type: "Breakfast", name: "Oats", ingredients: Array(31).fill("Oat") }]
            },
            {
                ...validFullPlan,
                tips: Array(21).fill("Tip")
            }
        ];

        for (const badPlan of invalidCurrentPlans) {
            out = await invokeHandler(coachHandler, {
                method: "POST",
                parsedBody: {
                    history: [{ sender: "user", text: "Explain my macros" }],
                    currentPlan: badPlan
                }
            });
            assert.strictEqual(
                out.status,
                400,
                `Expected 400 for invalid currentPlan case, got ${out.status}: ${out.text}`
            );
        }
        testPass("Invalid nested currentPlan structures, types, and bounds rejected with 400");

        // ------------------------------------------------------------
        // 7. Valid Phase 1 Diet Generation, Coach & Legacy Compatibility
        // ------------------------------------------------------------
        process.env.GEMINI_API_KEY = "test-phase2-secret-never-expose";
        let capturedGeminiRequests = [];

        global.fetch = async (url, init) => {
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
                            content: {
                                parts: [{ text: "**Macro Summary**: Stay consistent with 135g protein." }]
                            }
                        }
                    ]
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
            );
        };

        // Direct profile body format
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
        const createdPlan = out.json();
        assert.strictEqual(createdPlan.profile.age, 26);
        assert.strictEqual(createdPlan.profile.weight, 72.5);
        assert.strictEqual(createdPlan.profile.goal, "Weight Loss");
        assert.strictEqual(createdPlan.summary.calories, 1800);
        assert.strictEqual(
            capturedGeminiRequests[0].url,
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent"
        );
        assert.strictEqual(capturedGeminiRequests[0].headers["x-goog-api-key"], "test-phase2-secret-never-expose");
        assert.ok(!out.text.includes("test-phase2-secret"));

        // Existing { profile: { ... } } diet-generation wrapper format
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
        testPass("Valid /api/diet/generate (flat & { profile } wrapper) succeeds with preserved model & shape");

        // Coach chat with currentPlan: null
        out = await invokeHandler(coachHandler, {
            method: "POST",
            parsedBody: {
                history: [{ sender: "user", text: "What should I eat for breakfast?" }],
                currentPlan: null
            }
        });
        assert.strictEqual(out.status, 200);
        assert.ok(capturedGeminiRequests[2].parsedBody.systemInstruction.parts[0].text.includes("No active plan generated yet."));

        // Legacy Phase 1 saved plan (no activity, no id/date, numeric macros, empty dietaryRestrictions, empty optional tip/ingredient)
        const legacyPhase1Plan = {
            id: 1700000000000,
            profile: {
                age: 26,
                weight: 72,
                height: 178,
                goal: "Weight Loss",
                dietaryRestrictions: ""
            },
            summary: {
                calories: 1800,
                protein: 135,
                carbs: 145,
                fats: 50,
                waterLiters: 2.5
            },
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
            parsedBody: {
                history: [{ sender: "user", text: "Explain my macros" }],
                currentPlan: legacyPhase1Plan
            }
        });
        assert.strictEqual(out.status, 200);

        // Full currentPlan + multiline user message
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
        assert.strictEqual(out.json().reply, "Macro Summary: Stay consistent with 135g protein.");
        assert.ok(capturedGeminiRequests[4].parsedBody.systemInstruction.parts[0].text.includes("Avocado Toast"));
        assert.strictEqual(capturedGeminiRequests[4].parsedBody.contents[1].parts[0].text, "Line 1\nLine 2 please");
        testPass("Coach chat accepts currentPlan: null, legacy Phase 1 plans, and full plans");

        // ------------------------------------------------------------
        // 8. Local Dev Server Case-Insensitive & Windows Path Protection
        // ------------------------------------------------------------
        const blockedPaths = [
            "/API/health.js",
            "/api/_lib/geminiService.js",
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
        const allowedSrc = await invokeStatic("/src/App.js");
        assert.strictEqual(allowedSrc.status, 200);
        testPass("Dev-server blocks case-insensitive paths, Windows drive/backslash traversal, and dotfiles");

        // ------------------------------------------------------------
        // 9. Frontend Compatibility & Local Fallback Verification
        // ------------------------------------------------------------
        const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
        const scriptMatches = [...html.matchAll(/<script src="(src\/[^"]+)"><\/script>/g)].map((m) => m[1]);
        assert.strictEqual(scriptMatches.length, 17);

        const lsStore = {};
        const sandbox = {
            console,
            setTimeout,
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
            fetch: async (url, init = {}) => {
                const route = String(url);
                let resOut;
                if (route === "/api/diet/generate") {
                    resOut = await invokeHandler(dietHandler, {
                        method: init.method || "POST",
                        headers: init.headers || {},
                        bodyString: init.body
                    });
                } else if (route === "/api/coach/chat") {
                    resOut = await invokeHandler(coachHandler, {
                        method: init.method || "POST",
                        headers: init.headers || {},
                        bodyString: init.body
                    });
                } else {
                    resOut = await invokeHandler(healthHandler, { method: "GET" });
                }
                return new Response(resOut.text, {
                    status: resOut.status,
                    headers: { "Content-Type": "application/json" }
                });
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
                createElement: () => ({ setAttribute: () => {}, style: {} })
            },
            React: {
                createElement: (...args) => ({ $$el: args }),
                useState: (init) => [typeof init === "function" ? init() : init, () => {}],
                useEffect: () => {},
                useRef: (v) => ({ current: v }),
                Fragment: Symbol("Fragment")
            },
            ReactDOM: { createRoot: () => ({ render: () => {} }) },
            lucide: { createIcons: () => {} },
            jspdf: { jsPDF: function () {} }
        };
        sandbox.window = sandbox;
        vm.createContext(sandbox);

        for (const relScript of scriptMatches) {
            vm.runInContext(fs.readFileSync(path.join(ROOT, relScript), "utf8"), sandbox, { filename: relScript });
        }

        const DT = sandbox.DietTracker;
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

        // Fallback still works when API key is missing on server
        delete process.env.GEMINI_API_KEY;
        const fallbackPlan = DT.services.dietPlan.generateFallbackPlan(feProfile);
        assert.strictEqual(fallbackPlan.meals.length, 4);
        const fallbackCoach = DT.services.coach.generateSmartCoachReply("Explain my macros", fallbackPlan);
        assert.ok(fallbackCoach.includes("1800 kcal"));
        testPass("Frontend services & local fallback integrate cleanly with hardened backend");

        console.log(`\nALL ${passed} TESTS PASSED`);
    } finally {
        global.fetch = originalFetch;
        if (originalApiKey === undefined) {
            delete process.env.GEMINI_API_KEY;
        } else {
            process.env.GEMINI_API_KEY = originalApiKey;
        }
    }
}

runTests().catch((err) => {
    console.error("TEST SUITE FAILED:", err);
    process.exit(1);
});

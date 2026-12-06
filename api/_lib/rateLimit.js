const net = require("net");
const { Redis } = require("@upstash/redis");
const { Ratelimit } = require("@upstash/ratelimit");
const { getHeaderValue, sendError } = require("./http");

const RATE_LIMIT_TIMEOUT_MS = 2500;

const ROUTE_CONFIG = {
    diet: {
        maxRequests: 5,
        window: "10 m",
        prefix: "ai-diet-tracker:ratelimit:diet",
        ipMaxRequests: 15,
        ipPrefix: "ai-diet-tracker:ratelimit:diet:ip"
    },
    coach: {
        maxRequests: 20,
        window: "10 m",
        prefix: "ai-diet-tracker:ratelimit:coach",
        ipMaxRequests: 60,
        ipPrefix: "ai-diet-tracker:ratelimit:coach:ip"
    }
};

let cachedCredKey = null;
let cachedLimiters = null;
let testingLimitersOverride = null;

function normalizeAndValidateIp(rawValue) {
    if (typeof rawValue !== "string") return null;
    let candidate = rawValue.trim();
    if (!candidate) return null;

    if (candidate.toLowerCase().startsWith("::ffff:")) {
        const ipv4 = candidate.slice(7);
        if (net.isIPv4(ipv4)) {
            return ipv4;
        }
    }

    const ipType = net.isIP(candidate);
    if (ipType === 4) return candidate;
    if (ipType === 6) return candidate.toLowerCase();
    return null;
}

function extractIpFromHeaderList(headerValue, pickLast = false) {
    if (!headerValue) return null;
    const rawStr = Array.isArray(headerValue) ? headerValue.join(",") : String(headerValue);
    const parts = rawStr.split(",");
    const valid = [];
    for (const part of parts) {
        const ip = normalizeAndValidateIp(part);
        if (ip) {
            valid.push(ip);
        }
    }
    if (valid.length === 0) return null;
    return pickLast ? valid[valid.length - 1] : valid[0];
}

function extractClientIp(req) {
    const isVercel = process.env.VERCEL === "1" || process.env.VERCEL === "true";

    if (isVercel) {
        const vercelIp = extractIpFromHeaderList(getHeaderValue(req.headers, "x-vercel-forwarded-for"), false);
        if (vercelIp) return vercelIp;

        const realIp = normalizeAndValidateIp(
            Array.isArray(getHeaderValue(req.headers, "x-real-ip"))
                ? getHeaderValue(req.headers, "x-real-ip")[0]
                : getHeaderValue(req.headers, "x-real-ip")
        );
        if (realIp) return realIp;

        // Rightmost valid entry avoids trusting client-prepended spoofing values
        const forwardedIp = extractIpFromHeaderList(getHeaderValue(req.headers, "x-forwarded-for"), true);
        if (forwardedIp) return forwardedIp;
    }

    const socketIp = normalizeAndValidateIp(req.socket?.remoteAddress || req.connection?.remoteAddress);
    if (socketIp) return socketIp;

    return "unknown";
}

function getUpstashCredentials() {
    const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "").trim();
    const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "").trim();
    if (!url || !token) {
        return null;
    }
    return { url, token };
}

function getLimiters() {
    if (testingLimitersOverride) {
        return testingLimitersOverride;
    }

    const creds = getUpstashCredentials();
    if (!creds) {
        return null;
    }

    const credKey = `${creds.url}::${creds.token}`;
    if (cachedLimiters && cachedCredKey === credKey) {
        return cachedLimiters;
    }

    try {
        const redis = new Redis({
            url: creds.url,
            token: creds.token,
            retry: false
        });

        const limiters = {
            diet: new Ratelimit({
                redis,
                limiter: Ratelimit.slidingWindow(ROUTE_CONFIG.diet.maxRequests, ROUTE_CONFIG.diet.window),
                prefix: ROUTE_CONFIG.diet.prefix
            }),
            coach: new Ratelimit({
                redis,
                limiter: Ratelimit.slidingWindow(ROUTE_CONFIG.coach.maxRequests, ROUTE_CONFIG.coach.window),
                prefix: ROUTE_CONFIG.coach.prefix
            }),
            dietIp: new Ratelimit({
                redis,
                limiter: Ratelimit.slidingWindow(ROUTE_CONFIG.diet.ipMaxRequests, ROUTE_CONFIG.diet.window),
                prefix: ROUTE_CONFIG.diet.ipPrefix
            }),
            coachIp: new Ratelimit({
                redis,
                limiter: Ratelimit.slidingWindow(ROUTE_CONFIG.coach.ipMaxRequests, ROUTE_CONFIG.coach.window),
                prefix: ROUTE_CONFIG.coach.ipPrefix
            })
        };

        cachedCredKey = credKey;
        cachedLimiters = limiters;
        return cachedLimiters;
    } catch {
        cachedCredKey = null;
        cachedLimiters = null;
        return null;
    }
}

function runWithTimeout(promise, timeoutMs) {
    let timerId;
    const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
            const err = new Error("Rate limit check timed out.");
            err.code = "RATE_LIMIT_TIMEOUT";
            reject(err);
        }, timeoutMs);
    });

    return Promise.race([promise, timeoutPromise]).finally(() => {
        clearTimeout(timerId);
    });
}

function setRateLimitHeaders(res, result) {
    if (!result) return;
    if (Number.isFinite(result.limit)) {
        res.setHeader("X-RateLimit-Limit", String(result.limit));
    }
    if (Number.isFinite(result.remaining)) {
        res.setHeader("X-RateLimit-Remaining", String(Math.max(0, result.remaining)));
    }
    if (Number.isFinite(result.reset)) {
        res.setHeader("X-RateLimit-Reset", String(result.reset));
    }
}

async function enforceRateLimit(req, res, routeKey, options = {}) {
    const config = ROUTE_CONFIG[routeKey];
    if (!config) {
        sendError(res, 503, "Rate limiting configuration is unavailable.", "RATE_LIMIT_UNAVAILABLE");
        return false;
    }

    const limiters = getLimiters();
    const limiter = limiters && limiters[routeKey];
    if (!limiter) {
        sendError(res, 503, "Rate limiting service is temporarily unavailable.", "RATE_LIMIT_UNAVAILABLE");
        return false;
    }

    const clientIp = extractClientIp(req);
    const userId = typeof options.userId === "string" && options.userId.trim() ? options.userId.trim() : null;
    const identifier = userId ? `${routeKey}:user:${userId}` : `${routeKey}:${clientIp}`;
    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : RATE_LIMIT_TIMEOUT_MS;

    let result;
    try {
        result = await runWithTimeout(limiter.limit(identifier), timeoutMs);
        if (result && result.pending && typeof result.pending.catch === "function") {
            result.pending.catch(() => {});
        }
    } catch {
        sendError(res, 503, "Rate limiting service is temporarily unavailable.", "RATE_LIMIT_UNAVAILABLE");
        return false;
    }

    if (!result || typeof result.success !== "boolean") {
        sendError(res, 503, "Rate limiting service is temporarily unavailable.", "RATE_LIMIT_UNAVAILABLE");
        return false;
    }

    setRateLimitHeaders(res, result);

    if (!result.success) {
        const retryAfterSeconds = Number.isFinite(result.reset)
            ? Math.max(1, Math.ceil((result.reset - Date.now()) / 1000))
            : 60;
        res.setHeader("Retry-After", String(retryAfterSeconds));
        sendError(res, 429, "Too many requests. Please try again later.", "RATE_LIMIT_EXCEEDED");
        return false;
    }

    const ipLimiter = userId ? limiters[`${routeKey}Ip`] : null;
    if (ipLimiter) {
        let ipResult;
        try {
            ipResult = await runWithTimeout(ipLimiter.limit(`${routeKey}:ip:${clientIp}`), timeoutMs);
            if (ipResult && ipResult.pending && typeof ipResult.pending.catch === "function") {
                ipResult.pending.catch(() => {});
            }
        } catch {
            sendError(res, 503, "Rate limiting service is temporarily unavailable.", "RATE_LIMIT_UNAVAILABLE");
            return false;
        }

        if (!ipResult || typeof ipResult.success !== "boolean") {
            sendError(res, 503, "Rate limiting service is temporarily unavailable.", "RATE_LIMIT_UNAVAILABLE");
            return false;
        }

        if (!ipResult.success) {
            setRateLimitHeaders(res, ipResult);
            const retryAfterSeconds = Number.isFinite(ipResult.reset)
                ? Math.max(1, Math.ceil((ipResult.reset - Date.now()) / 1000))
                : 60;
            res.setHeader("Retry-After", String(retryAfterSeconds));
            sendError(res, 429, "Too many requests. Please try again later.", "RATE_LIMIT_EXCEEDED");
            return false;
        }
    }

    return true;
}

function setRateLimitersForTesting(customLimiters) {
    testingLimitersOverride = customLimiters;
}

function resetRateLimiters() {
    testingLimitersOverride = null;
    cachedCredKey = null;
    cachedLimiters = null;
}

module.exports = {
    ROUTE_CONFIG,
    RATE_LIMIT_TIMEOUT_MS,
    extractClientIp,
    normalizeAndValidateIp,
    enforceRateLimit,
    setRateLimitersForTesting,
    resetRateLimiters
};

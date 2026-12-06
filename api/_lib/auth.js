const { createClient } = require("@supabase/supabase-js");
const { getHeaderValue, sendError } = require("./http");

const AUTH_TIMEOUT_MS = 3000;
const MAX_BEARER_TOKEN_LENGTH = 8192;

let cachedConfigKey = null;
let cachedSupabaseClient = null;
let testingAuthVerifierOverride = null;

function getSupabaseConfig() {
    const url = (process.env.SUPABASE_URL || "").trim();
    const publishableKey = (process.env.SUPABASE_PUBLISHABLE_KEY || "").trim();
    if (!url || !publishableKey) {
        return null;
    }
    return { url, publishableKey };
}

function getAuthVerifier() {
    if (testingAuthVerifierOverride) {
        return testingAuthVerifierOverride;
    }

    const config = getSupabaseConfig();
    if (!config) {
        return null;
    }

    const configKey = `${config.url}::${config.publishableKey}`;
    if (!cachedSupabaseClient || cachedConfigKey !== configKey) {
        try {
            cachedSupabaseClient = createClient(config.url, config.publishableKey, {
                auth: {
                    persistSession: false,
                    autoRefreshToken: false,
                    detectSessionInUrl: false
                }
            });
            cachedConfigKey = configKey;
        } catch {
            cachedConfigKey = null;
            cachedSupabaseClient = null;
            return null;
        }
    }

    return {
        async verifyToken(token) {
            return await cachedSupabaseClient.auth.getUser(token);
        }
    };
}

function extractBearerToken(req) {
    const rawHeader = getHeaderValue(req.headers, "authorization");
    const headerStr = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (typeof headerStr !== "string") {
        return null;
    }

    const trimmed = headerStr.trim();
    const match = /^Bearer\s+(\S+)$/i.exec(trimmed);
    if (!match) {
        return null;
    }

    const token = match[1];
    if (!token || token.length > MAX_BEARER_TOKEN_LENGTH) {
        return null;
    }

    return token;
}

function runWithTimeout(promise, timeoutMs) {
    let timerId;
    const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
            const err = new Error("Authentication check timed out.");
            err.code = "AUTH_TIMEOUT";
            reject(err);
        }, timeoutMs);
    });

    return Promise.race([promise, timeoutPromise]).finally(() => {
        clearTimeout(timerId);
    });
}

function isSupabaseOutageError(error) {
    if (!error) return false;
    if (error.code === "AUTH_TIMEOUT" || error.name === "AuthRetryableFetchError") {
        return true;
    }
    if (error.status === 0 || (Number.isFinite(error.status) && error.status >= 500)) {
        return true;
    }
    return false;
}

function sendUnauthorized(res, message = "Authentication required. Please sign in to continue.") {
    res.setHeader("WWW-Authenticate", 'Bearer realm="ai-diet-tracker"');
    sendError(res, 401, message, "UNAUTHORIZED");
}

async function requireAuth(req, res, options = {}) {
    const token = extractBearerToken(req);
    if (!token) {
        sendUnauthorized(res, "Authentication required. Please sign in to continue.");
        return null;
    }

    const verifier = getAuthVerifier();
    if (!verifier || typeof verifier.verifyToken !== "function") {
        sendError(res, 503, "Authentication service is temporarily unavailable.", "AUTH_UNAVAILABLE");
        return null;
    }

    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : AUTH_TIMEOUT_MS;

    let result;
    try {
        result = await runWithTimeout(verifier.verifyToken(token), timeoutMs);
    } catch {
        sendError(res, 503, "Authentication service is temporarily unavailable.", "AUTH_UNAVAILABLE");
        return null;
    }

    if (!result || typeof result !== "object") {
        sendError(res, 503, "Authentication service is temporarily unavailable.", "AUTH_UNAVAILABLE");
        return null;
    }

    const { data, error } = result;
    if (error) {
        if (isSupabaseOutageError(error)) {
            sendError(res, 503, "Authentication service is temporarily unavailable.", "AUTH_UNAVAILABLE");
            return null;
        }
        sendUnauthorized(res, "Invalid or expired session. Please sign in again.");
        return null;
    }

    if (!data || !data.user || typeof data.user.id !== "string" || !data.user.id.trim()) {
        sendUnauthorized(res, "Invalid or expired session. Please sign in again.");
        return null;
    }

    return data.user;
}

function setAuthVerifierForTesting(customVerifier) {
    testingAuthVerifierOverride = customVerifier;
}

function resetAuthVerifier() {
    testingAuthVerifierOverride = null;
    cachedConfigKey = null;
    cachedSupabaseClient = null;
}

module.exports = {
    AUTH_TIMEOUT_MS,
    extractBearerToken,
    requireAuth,
    setAuthVerifierForTesting,
    resetAuthVerifier
};

const {
    enforceMethod,
    enforceJsonContentType,
    readJsonBody,
    sendJson,
    sendError
} = require("../_lib/http");
const { requireAuth } = require("../_lib/auth");
const { validateDietProfile } = require("../_lib/validation");
const { enforceRateLimit } = require("../_lib/rateLimit");
const { generateDietPlan, GeminiServiceError } = require("../_lib/geminiService");

module.exports = async function handler(req, res) {
    if (!enforceMethod(req, res, ["POST"])) {
        return;
    }

    if (!enforceJsonContentType(req, res)) {
        return;
    }

    const user = await requireAuth(req, res);
    if (!user) {
        return;
    }

    let body;
    try {
        body = await readJsonBody(req);
    } catch (err) {
        sendError(res, err.statusCode || 400, err.message, err.code || "INVALID_REQUEST");
        return;
    }

    const validation = validateDietProfile(body);
    if (!validation.valid) {
        sendError(res, 400, validation.message, "VALIDATION_ERROR");
        return;
    }

    if (!(await enforceRateLimit(req, res, "diet", { userId: user.id }))) {
        return;
    }

    try {
        const plan = await generateDietPlan(validation.value);
        sendJson(res, 200, plan);
    } catch (err) {
        if (err instanceof GeminiServiceError) {
            sendError(res, err.statusCode, err.message, err.code);
            return;
        }
        sendError(res, 500, "Failed to generate diet plan.", "INTERNAL_ERROR");
    }
};

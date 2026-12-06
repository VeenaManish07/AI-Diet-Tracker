const {
    enforceMethod,
    enforceJsonContentType,
    readJsonBody,
    sendJson,
    sendError
} = require("../_lib/http");
const { requireAuth } = require("../_lib/auth");
const { validateCoachRequest } = require("../_lib/validation");
const { enforceRateLimit } = require("../_lib/rateLimit");
const { askNutritionCoach, GeminiServiceError } = require("../_lib/geminiService");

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

    const validation = validateCoachRequest(body);
    if (!validation.valid) {
        sendError(res, 400, validation.message, "VALIDATION_ERROR");
        return;
    }

    if (!(await enforceRateLimit(req, res, "coach", { userId: user.id }))) {
        return;
    }

    try {
        const reply = await askNutritionCoach(validation.value.history, validation.value.currentPlan);
        sendJson(res, 200, { reply });
    } catch (err) {
        if (err instanceof GeminiServiceError) {
            sendError(res, err.statusCode, err.message, err.code);
            return;
        }
        sendError(res, 500, "Failed to generate coach response.", "INTERNAL_ERROR");
    }
};

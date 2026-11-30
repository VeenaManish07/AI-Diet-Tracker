const { enforceMethod, sendJson } = require("./_lib/http");
const { isGeminiConfigured } = require("./_lib/geminiService");

module.exports = async function handler(req, res) {
    if (!enforceMethod(req, res, ["GET"])) {
        return;
    }

    sendJson(res, 200, {
        ok: true,
        status: "healthy",
        service: "ai-diet-tracker-api",
        geminiConfigured: isGeminiConfigured(),
        timestamp: new Date().toISOString()
    });
};

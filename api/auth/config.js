const { enforceMethod, sendJson } = require("../_lib/http");

module.exports = async function handler(req, res) {
    if (!enforceMethod(req, res, ["GET"])) {
        return;
    }

    const supabaseUrl = (process.env.SUPABASE_URL || "").trim();
    const supabasePublishableKey = (process.env.SUPABASE_PUBLISHABLE_KEY || "").trim();
    const configured = Boolean(supabaseUrl && supabasePublishableKey);

    sendJson(res, 200, {
        ok: true,
        configured,
        supabaseUrl: configured ? supabaseUrl : "",
        supabasePublishableKey: configured ? supabasePublishableKey : ""
    });
};

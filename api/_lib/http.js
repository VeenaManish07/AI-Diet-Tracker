const MAX_BODY_BYTES = 1024 * 100; // 100 KB

function setCommonHeaders(res) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
}

function sendJson(res, statusCode, payload) {
    setCommonHeaders(res);
    res.statusCode = statusCode;
    res.end(JSON.stringify(payload));
}

function sendError(res, statusCode, message, code = "REQUEST_ERROR") {
    sendJson(res, statusCode, {
        ok: false,
        error: {
            code,
            message
        }
    });
}

function enforceMethod(req, res, allowedMethods) {
    const method = (req.method || "").toUpperCase();
    if (!allowedMethods.includes(method)) {
        res.setHeader("Allow", allowedMethods.join(", "));
        sendError(res, 405, `Method ${method || "UNKNOWN"} not allowed.`, "METHOD_NOT_ALLOWED");
        return false;
    }
    return true;
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        if (req.body !== undefined) {
            if (req.body === null || typeof req.body === "object") {
                resolve(req.body || {});
                return;
            }
            if (typeof req.body === "string") {
                try {
                    resolve(req.body.trim() ? JSON.parse(req.body) : {});
                } catch {
                    const err = new Error("Invalid JSON request body.");
                    err.statusCode = 400;
                    err.code = "INVALID_JSON";
                    reject(err);
                }
                return;
            }
        }

        let raw = "";
        let bytes = 0;

        req.on("data", (chunk) => {
            bytes += chunk.length;
            if (bytes > MAX_BODY_BYTES) {
                const err = new Error("Request body exceeds maximum allowed size.");
                err.statusCode = 413;
                err.code = "PAYLOAD_TOO_LARGE";
                reject(err);
                req.destroy();
                return;
            }
            raw += chunk.toString("utf8");
        });

        req.on("end", () => {
            if (!raw.trim()) {
                resolve({});
                return;
            }
            try {
                resolve(JSON.parse(raw));
            } catch {
                const err = new Error("Invalid JSON request body.");
                err.statusCode = 400;
                err.code = "INVALID_JSON";
                reject(err);
            }
        });

        req.on("error", () => {
            const err = new Error("Failed to read request body.");
            err.statusCode = 400;
            err.code = "BODY_READ_ERROR";
            reject(err);
        });
    });
}

module.exports = {
    sendJson,
    sendError,
    enforceMethod,
    readJsonBody
};

const MAX_BODY_BYTES = 1024 * 100; // 100 KB
const MAX_JSON_DEPTH = 20;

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

function getHeaderValue(headers, name) {
    if (!headers || typeof headers !== "object") return "";
    const direct = headers[name];
    if (direct !== undefined) return direct;
    const lowerTarget = name.toLowerCase();
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === lowerTarget) {
            return headers[key];
        }
    }
    return "";
}

function enforceJsonContentType(req, res) {
    const rawHeader = getHeaderValue(req.headers, "content-type");
    const headerStr = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (typeof headerStr !== "string" || !headerStr.trim()) {
        sendError(res, 415, "Content-Type header must be application/json.", "UNSUPPORTED_MEDIA_TYPE");
        return false;
    }

    const mediaType = headerStr.split(";")[0].trim().toLowerCase();
    if (mediaType !== "application/json") {
        sendError(res, 415, "Unsupported Content-Type. Expected application/json.", "UNSUPPORTED_MEDIA_TYPE");
        return false;
    }

    return true;
}

function createHttpError(message, statusCode, code) {
    const err = new Error(message);
    err.statusCode = statusCode;
    err.code = code;
    return err;
}

/**
 * Computes exact UTF-8 byte length of a JSON-serialized string (including
 * surrounding quotes and JSON escape sequences), short-circuiting as soon as
 * runningBytes + current > maxBytes.
 */
function measureJsonStringBytes(str, currentTotalBytes, maxBytes) {
    let bytes = 2; // opening and closing '"'
    if (currentTotalBytes + bytes > maxBytes) {
        throw createHttpError("Request body exceeds maximum allowed size.", 413, "PAYLOAD_TOO_LARGE");
    }

    for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);
        let charBytes;

        if (code === 0x22 || code === 0x5c || code === 0x08 || code === 0x0c || code === 0x0a || code === 0x0d || code === 0x09) {
            charBytes = 2; // \", \\, \b, \f, \n, \r, \t
        } else if (code < 0x20) {
            charBytes = 6; // \u00XX
        } else if (code <= 0x7f) {
            charBytes = 1;
        } else if (code <= 0x7ff) {
            charBytes = 2;
        } else if (code >= 0xd800 && code <= 0xdbff) {
            if (i + 1 < str.length) {
                const next = str.charCodeAt(i + 1);
                if (next >= 0xdc00 && next <= 0xdfff) {
                    charBytes = 4; // valid UTF-16 surrogate pair -> 4-byte UTF-8
                    i += 1;
                } else {
                    charBytes = 6; // lone high surrogate -> \udXXX
                }
            } else {
                charBytes = 6; // lone high surrogate -> \udXXX
            }
        } else if (code >= 0xdc00 && code <= 0xdfff) {
            charBytes = 6; // lone low surrogate -> \udXXX
        } else {
            charBytes = 3;
        }

        bytes += charBytes;
        if (currentTotalBytes + bytes > maxBytes) {
            throw createHttpError("Request body exceeds maximum allowed size.", 413, "PAYLOAD_TOO_LARGE");
        }
    }

    return bytes;
}

/**
 * Estimates exact UTF-8 JSON byte length of a pre-parsed value without allocating
 * a serialized string, short-circuiting immediately if maxBytes or maxDepth is exceeded.
 */
function measurePreParsedJsonBytes(rootValue, maxBytes = MAX_BODY_BYTES, maxDepth = MAX_JSON_DEPTH) {
    let totalBytes = 0;
    const seenObjects = new Set();
    const stack = [{ value: rootValue, depth: 0, phase: "enter" }];

    function addBytes(count) {
        totalBytes += count;
        if (totalBytes > maxBytes) {
            throw createHttpError("Request body exceeds maximum allowed size.", 413, "PAYLOAD_TOO_LARGE");
        }
    }

    while (stack.length > 0) {
        const frame = stack.pop();
        const { value, depth, phase } = frame;

        if (phase === "exit") {
            seenObjects.delete(value);
            continue;
        }

        if (value === null) {
            addBytes(4);
            continue;
        }

        const valueType = typeof value;
        if (valueType === "boolean") {
            addBytes(value ? 4 : 5);
            continue;
        }

        if (valueType === "number") {
            addBytes(Number.isFinite(value) ? String(value).length : 4);
            continue;
        }

        if (valueType === "bigint") {
            throw createHttpError("Unsupported numeric type in request body.", 400, "INVALID_REQUEST");
        }

        if (valueType === "string") {
            addBytes(measureJsonStringBytes(value, totalBytes, maxBytes));
            continue;
        }

        if (valueType !== "object") {
            // undefined / function / symbol at root or inside array elements serialize as "null" (4 bytes)
            addBytes(4);
            continue;
        }

        if (depth >= maxDepth) {
            throw createHttpError("Request body nesting exceeds maximum allowed depth.", 400, "INVALID_REQUEST");
        }

        if (seenObjects.has(value)) {
            throw createHttpError("Invalid circular request body.", 400, "INVALID_REQUEST");
        }
        seenObjects.add(value);
        stack.push({ value, depth, phase: "exit" });

        if (Array.isArray(value)) {
            addBytes(2); // []
            if (value.length > 1) {
                addBytes(value.length - 1); // commas
            }
            for (let i = value.length - 1; i >= 0; i--) {
                stack.push({ value: value[i], depth: depth + 1, phase: "enter" });
            }
            continue;
        }

        const keys = Object.keys(value);
        addBytes(2); // {}
        let propCount = 0;
        for (let i = keys.length - 1; i >= 0; i--) {
            const key = keys[i];
            const propVal = value[key];
            if (propVal === undefined || typeof propVal === "function" || typeof propVal === "symbol") {
                continue;
            }
            propCount += 1;
            addBytes(measureJsonStringBytes(key, totalBytes, maxBytes));
            addBytes(1); // ':'
            stack.push({ value: propVal, depth: depth + 1, phase: "enter" });
        }
        if (propCount > 1) {
            addBytes(propCount - 1); // commas
        }
    }

    return totalBytes;
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        const rawContentLength = getHeaderValue(req.headers, "content-length");
        if (rawContentLength !== "") {
            const parsedLength = Number(rawContentLength);
            if (Number.isFinite(parsedLength) && parsedLength > MAX_BODY_BYTES) {
                if (typeof req.destroy === "function") {
                    req.destroy();
                }
                reject(createHttpError("Request body exceeds maximum allowed size.", 413, "PAYLOAD_TOO_LARGE"));
                return;
            }
        }

        if (req.body !== undefined) {
            if (req.body === null) {
                resolve({});
                return;
            }

            if (Buffer.isBuffer(req.body)) {
                if (req.body.length > MAX_BODY_BYTES) {
                    reject(createHttpError("Request body exceeds maximum allowed size.", 413, "PAYLOAD_TOO_LARGE"));
                    return;
                }
                const text = req.body.toString("utf8");
                if (!text.trim()) {
                    resolve({});
                    return;
                }
                try {
                    resolve(JSON.parse(text));
                } catch {
                    reject(createHttpError("Invalid JSON request body.", 400, "INVALID_JSON"));
                }
                return;
            }

            if (typeof req.body === "string") {
                if (Buffer.byteLength(req.body, "utf8") > MAX_BODY_BYTES) {
                    reject(createHttpError("Request body exceeds maximum allowed size.", 413, "PAYLOAD_TOO_LARGE"));
                    return;
                }
                try {
                    resolve(req.body.trim() ? JSON.parse(req.body) : {});
                } catch {
                    reject(createHttpError("Invalid JSON request body.", 400, "INVALID_JSON"));
                }
                return;
            }

            if (typeof req.body === "object") {
                try {
                    measurePreParsedJsonBytes(req.body, MAX_BODY_BYTES, MAX_JSON_DEPTH);
                    resolve(req.body);
                } catch (err) {
                    reject(err);
                }
                return;
            }

            reject(createHttpError("Invalid JSON request body.", 400, "INVALID_JSON"));
            return;
        }

        const chunks = [];
        let bytes = 0;
        let settled = false;

        req.on("data", (chunk) => {
            if (settled) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8");
            bytes += buf.length;
            if (bytes > MAX_BODY_BYTES) {
                settled = true;
                reject(createHttpError("Request body exceeds maximum allowed size.", 413, "PAYLOAD_TOO_LARGE"));
                if (typeof req.destroy === "function") {
                    req.destroy();
                }
                return;
            }
            chunks.push(buf);
        });

        req.on("end", () => {
            if (settled) return;
            settled = true;
            const raw = Buffer.concat(chunks).toString("utf8");
            if (!raw.trim()) {
                resolve({});
                return;
            }
            try {
                resolve(JSON.parse(raw));
            } catch {
                reject(createHttpError("Invalid JSON request body.", 400, "INVALID_JSON"));
            }
        });

        req.on("error", () => {
            if (settled) return;
            settled = true;
            reject(createHttpError("Failed to read request body.", 400, "BODY_READ_ERROR"));
        });
    });
}

module.exports = {
    MAX_BODY_BYTES,
    measurePreParsedJsonBytes,
    getHeaderValue,
    sendJson,
    sendError,
    enforceMethod,
    enforceJsonContentType,
    readJsonBody
};

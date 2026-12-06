const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const ROOT_PREFIX = ROOT_DIR.endsWith(path.sep) ? ROOT_DIR : ROOT_DIR + path.sep;
const PORT = Number(process.env.PORT) || 3000;

function loadLocalEnvFile() {
    const envPath = path.join(ROOT_DIR, ".env");
    if (!fs.existsSync(envPath)) return;

    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eqIdx = line.indexOf("=");
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx).trim();
        let value = line.slice(eqIdx + 1).trim();
        if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1);
        }
        if (key && !(key in process.env)) {
            process.env[key] = value;
        }
    }
}

const MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon"
};

const API_ROUTES = {
    "/api/health": require("../api/health"),
    "/api/auth/config": require("../api/auth/config"),
    "/api/diet/generate": require("../api/diet/generate"),
    "/api/coach/chat": require("../api/coach/chat")
};

const BLOCKED_TOP_LEVEL_DIRS = new Set(["api", "scripts", "tests", "node_modules"]);
const BLOCKED_EXACT_FILES = new Set(["package.json", "package-lock.json"]);

function isInsideRoot(resolvedPath) {
    const normalizedRoot = ROOT_DIR.toLowerCase();
    const normalizedPrefix = ROOT_PREFIX.toLowerCase();
    const normalizedResolved = resolvedPath.toLowerCase();
    return normalizedResolved === normalizedRoot || normalizedResolved.startsWith(normalizedPrefix);
}

function isBlockedRelativePath(relFromRoot) {
    const normalized = relFromRoot.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
    if (!normalized) return true;

    const segments = normalized.split("/");
    if (segments.some((seg) => !seg || seg.startsWith("."))) {
        return true;
    }
    if (BLOCKED_TOP_LEVEL_DIRS.has(segments[0])) {
        return true;
    }
    if (segments.length === 1 && BLOCKED_EXACT_FILES.has(segments[0])) {
        return true;
    }
    return false;
}

function serveStatic(reqPath, res) {
    let decodedPath;
    try {
        decodedPath = decodeURIComponent(reqPath);
    } catch {
        res.statusCode = 400;
        res.end("Bad Request");
        return;
    }

    if (decodedPath.includes("\0")) {
        res.statusCode = 400;
        res.end("Bad Request");
        return;
    }

    const relativePath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^[/\\]+/, "");
    const resolvedPath = path.resolve(ROOT_DIR, relativePath);

    if (!isInsideRoot(resolvedPath)) {
        res.statusCode = 403;
        res.end("Forbidden");
        return;
    }

    const relFromRoot = path.relative(ROOT_DIR, resolvedPath);
    if (!relFromRoot || relFromRoot.startsWith("..") || path.isAbsolute(relFromRoot)) {
        res.statusCode = 403;
        res.end("Forbidden");
        return;
    }

    if (isBlockedRelativePath(relFromRoot)) {
        res.statusCode = 404;
        res.end("Not Found");
        return;
    }

    fs.stat(resolvedPath, (statErr, stats) => {
        if (statErr || !stats.isFile()) {
            res.statusCode = 404;
            res.end("Not Found");
            return;
        }

        fs.readFile(resolvedPath, (readErr, content) => {
            if (readErr) {
                res.statusCode = 404;
                res.end("Not Found");
                return;
            }
            const ext = path.extname(resolvedPath).toLowerCase();
            res.setHeader("Content-Type", MIME_TYPES[ext] || "application/octet-stream");
            res.setHeader("Cache-Control", "no-store");
            res.statusCode = 200;
            res.end(content);
        });
    });
}

function createServer() {
    return http.createServer(async (req, res) => {
        const urlPath = (req.url || "/").split("?")[0];

        if (Object.prototype.hasOwnProperty.call(API_ROUTES, urlPath)) {
            try {
                await API_ROUTES[urlPath](req, res);
            } catch {
                if (!res.writableEnded) {
                    res.statusCode = 500;
                    res.setHeader("Content-Type", "application/json; charset=utf-8");
                    res.end(
                        JSON.stringify({
                            ok: false,
                            error: { code: "INTERNAL_ERROR", message: "Unexpected server error." }
                        })
                    );
                }
            }
            return;
        }

        serveStatic(urlPath, res);
    });
}

if (require.main === module) {
    loadLocalEnvFile();
    const server = createServer();
    server.listen(PORT, "127.0.0.1", () => {
        console.log(`AI Diet Tracker local server running at http://127.0.0.1:${PORT}`);
    });
}

module.exports = {
    createServer,
    serveStatic,
    isInsideRoot,
    isBlockedRelativePath
};

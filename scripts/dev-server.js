const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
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

loadLocalEnvFile();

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
    "/api/diet/generate": require("../api/diet/generate"),
    "/api/coach/chat": require("../api/coach/chat")
};

function serveStatic(reqPath, res) {
    const relativePath = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
    const resolvedPath = path.resolve(ROOT_DIR, relativePath);

    if (!resolvedPath.startsWith(ROOT_DIR)) {
        res.statusCode = 403;
        res.end("Forbidden");
        return;
    }

    if (
        relativePath.startsWith("api/") ||
        relativePath.startsWith(".git") ||
        relativePath.startsWith(".env")
    ) {
        res.statusCode = 404;
        res.end("Not Found");
        return;
    }

    fs.readFile(resolvedPath, (err, content) => {
        if (err) {
            res.statusCode = 404;
            res.end("Not Found");
            return;
        }
        const ext = path.extname(resolvedPath).toLowerCase();
        res.setHeader("Content-Type", MIME_TYPES[ext] || "application/octet-stream");
        res.statusCode = 200;
        res.end(content);
    });
}

const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || "/").split("?")[0];

    if (Object.prototype.hasOwnProperty.call(API_ROUTES, urlPath)) {
        try {
            await API_ROUTES[urlPath](req, res);
        } catch {
            if (!res.writableEnded) {
                res.statusCode = 500;
                res.setHeader("Content-Type", "application/json; charset=utf-8");
                res.end(JSON.stringify({ ok: false, error: { code: "INTERNAL_ERROR", message: "Unexpected server error." } }));
            }
        }
        return;
    }

    serveStatic(urlPath, res);
});

server.listen(PORT, "127.0.0.1", () => {
    console.log(`AI Diet Tracker local server running at http://127.0.0.1:${PORT}`);
});

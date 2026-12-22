import http from "node:http";
import path from "node:path";
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { publicProviderCatalog, PROVIDERS } from "./catalog.mjs";
import { listProfiles, saveProfile, getProfile, setDefaultProfile, deleteProfile, getDataDirectory } from "./store.mjs";
import { discoverModels, streamChat } from "./providers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const PORT = Number(process.env.PORT || 4173);
const HOST = "127.0.0.1";
const MAX_BODY = 1_500_000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function localHostAllowed(value) {
  if (!value) return false;
  return /^(127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(value);
}

function securityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  res.setHeader("Cache-Control", "no-store");
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error("Request body 太大。");
    chunks.push(chunk);
  }
  if (!size) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new Error("無法解析 JSON 請求。"); }
}

function safeMessages(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 40) {
    throw new Error("對話訊息數量不正確（最多 40 則）。");
  }
  return value.map(item => {
    const role = String(item?.role || "");
    const text = String(item?.content || "");
    if (!["system", "user", "assistant"].includes(role)) throw new Error("訊息角色不正確。");
    if (!text.trim() || text.length > 50000) throw new Error("訊息內容不可空白或超過 50,000 字元。");
    return { role, content: text };
  });
}

async function serveStatic(pathname, res) {
  const decoded = decodeURIComponent(pathname);
  const requested = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  const absolute = path.resolve(PUBLIC_DIR, requested);
  if (!absolute.startsWith(PUBLIC_DIR + path.sep) && absolute !== path.join(PUBLIC_DIR, "index.html")) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }
  try {
    const info = await stat(absolute);
    if (!info.isFile()) throw new Error("Not a file");
    const content = await readFile(absolute);
    const extension = path.extname(absolute).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[extension] || "application/octet-stream" });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: "找不到這個頁面或檔案。" });
  }
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;

  if (pathname === "/api/health" && req.method === "GET") {
    return sendJson(res, 200, { ok: true, app: "PlumeCoreAI", version: "0.1.0", dataDirectory: getDataDirectory() });
  }
  if (pathname === "/api/providers" && req.method === "GET") {
    return sendJson(res, 200, { providers: publicProviderCatalog() });
  }
  if (pathname === "/api/profiles" && req.method === "GET") {
    return sendJson(res, 200, await listProfiles());
  }
  if (pathname === "/api/profiles" && req.method === "POST") {
    const body = await readJson(req);
    const saved = await saveProfile(body);
    return sendJson(res, 201, saved);
  }
  if (pathname === "/api/profiles/default" && req.method === "POST") {
    const body = await readJson(req);
    return sendJson(res, 200, await setDefaultProfile(String(body.id || "")));
  }

  let match = pathname.match(/^\/api\/profiles\/([^/]+)$/);
  if (match && req.method === "PUT") {
    const body = await readJson(req);
    const saved = await saveProfile({ ...body, id: decodeURIComponent(match[1]) });
    return sendJson(res, 200, saved);
  }
  if (match && req.method === "DELETE") {
    return sendJson(res, 200, await deleteProfile(decodeURIComponent(match[1])));
  }

  match = pathname.match(/^\/api\/profiles\/([^/]+)\/models$/);
  if (match && req.method === "POST") {
    const profile = await getProfile(decodeURIComponent(match[1]));
    const models = await discoverModels(profile);
    return sendJson(res, 200, { models });
  }
  match = pathname.match(/^\/api\/profiles\/([^/]+)\/test$/);
  if (match && req.method === "POST") {
    const profile = await getProfile(decodeURIComponent(match[1]));
    const models = await discoverModels(profile);
    return sendJson(res, 200, { ok: true, modelCount: models.length, sample: models.slice(0, 5) });
  }

  if (pathname === "/api/chat" && req.method === "POST") {
    const body = await readJson(req);
    const profile = await getProfile(String(body.profileId || ""));
    const model = String(body.model || profile.model || "").trim();
    const messages = safeMessages(body.messages);
    const controller = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) controller.abort(new Error("Client disconnected."));
    });
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    });
    try {
      for await (const text of streamChat(profile, messages, model, controller.signal)) {
        if (controller.signal.aborted) break;
        res.write("data: " + JSON.stringify({ text }) + "\n\n");
      }
      if (!res.writableEnded) {
        res.write("data: [DONE]\n\n");
        res.end();
      }
    } catch (error) {
      if (!res.writableEnded && !controller.signal.aborted) {
        res.write("event: error\ndata: " + JSON.stringify({ error: error.message || "AI 請求失敗。" }) + "\n\n");
        res.end();
      }
    }
    return;
  }

  sendJson(res, 404, { error: "找不到 API 路由。" });
}

const server = http.createServer(async (req, res) => {
  securityHeaders(res);
  if (!localHostAllowed(req.headers.host)) return sendJson(res, 403, { error: "僅允許本機連線。" });

  const origin = req.headers.origin;
  if (origin) {
    try {
      const originUrl = new URL(origin);
      if (originUrl.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(originUrl.hostname) || originUrl.port !== String(PORT)) {
        return sendJson(res, 403, { error: "拒絕非本機來源。" });
      }
    } catch {
      return sendJson(res, 403, { error: "Origin 不正確。" });
    }
  }

  try {
    const url = new URL(req.url, "http://" + req.headers.host);
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
    } else if (req.method === "GET" || req.method === "HEAD") {
      await serveStatic(url.pathname, res);
    } else {
      sendJson(res, 405, { error: "Method Not Allowed" });
    }
  } catch (error) {
    if (!res.headersSent) sendJson(res, 400, { error: error.message || "發生未知錯誤。" });
    else if (!res.writableEnded) {
      res.write("event: error\ndata: " + JSON.stringify({ error: error.message || "發生未知錯誤。" }) + "\n\n");
      res.end();
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log("");
  console.log("  PlumeCoreAI 0.1.0");
  console.log("  本機網址：http://" + HOST + ":" + PORT);
  console.log("  API Key 保險庫：" + getDataDirectory());
  console.log("  按 Ctrl+C 停止服務。");
  console.log("");
});

server.on("error", error => {
  if (error.code === "EADDRINUSE") {
    console.error("Port " + PORT + " 已被使用。請關閉另一個 PlumeCoreAI 視窗，或設定 PORT。");
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});

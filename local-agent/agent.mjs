import http from "node:http";

const HOST = "127.0.0.1";
const PORT = 47321;
const VERSION = "0.1.0";
const OLLAMA_URL = "http://127.0.0.1:11434";
const SITE_ORIGIN = "https://kyle20130422-hash.github.io";
const LOCAL_ORIGINS = new Set([
  SITE_ORIGIN,
  "http://127.0.0.1:" + PORT,
  "http://localhost:" + PORT,
  "http://127.0.0.1:4173",
  "http://localhost:4173"
]);
const MAX_BODY = 120_000;

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}

function addCors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (!LOCAL_ORIGINS.has(origin)) return false;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  res.setHeader("Access-Control-Max-Age", "600");
  return true;
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error("請求內容過大。");
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("請求格式不是有效的 JSON。");
  }
}

async function ollamaFetch(pathname, options = {}) {
  const response = await fetch(OLLAMA_URL + pathname, {
    ...options,
    signal: options.signal || AbortSignal.timeout(8000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || ("Ollama 回傳 HTTP " + response.status));
  return data;
}

async function getOllamaStatus() {
  try {
    const [versionData, tags] = await Promise.all([
      ollamaFetch("/api/version"),
      ollamaFetch("/api/tags")
    ]);
    const models = Array.isArray(tags.models) ? tags.models.map(item => ({
      name: String(item.name || ""),
      size: Number(item.size || 0),
      modifiedAt: item.modified_at || null,
      parameterSize: item.details?.parameter_size || "",
      quantization: item.details?.quantization_level || ""
    })).filter(item => item.name) : [];
    return { available: true, baseUrl: OLLAMA_URL, version: String(versionData.version || ""), models };
  } catch (error) {
    return { available: false, baseUrl: OLLAMA_URL, version: "", models: [], error: String(error.message || "無法連線至本機 Ollama。") };
  }
}

function validateMessages(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 24) throw new Error("對話訊息數量不正確。");
  return value.map(item => {
    const role = String(item?.role || "");
    const content = String(item?.content || "");
    if (!["system", "user", "assistant"].includes(role)) throw new Error("訊息角色不正確。");
    if (!content.trim() || content.length > 25000) throw new Error("訊息不可空白，且單則不可超過 25,000 字元。");
    return { role, content };
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");

  const host = String(req.headers.host || "").toLowerCase();
  if (host !== HOST + ":" + PORT && host !== "localhost:" + PORT) return sendJson(res, 403, { error: "只接受本機連線。" });
  if (!addCors(req, res)) return sendJson(res, 403, { error: "來源網站不在允許清單內。" });
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }

  const url = new URL(req.url || "/", "http://" + host);
  try {
    if (url.pathname === "/" && req.method === "GET") {
      const fs = await import("node:fs/promises");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(await fs.readFile(new URL("./dashboard.html", import.meta.url)));
    }
    if (url.pathname === "/api/health" && req.method === "GET") {
      return sendJson(res, 200, { ok: true, app: "PlumeCoreAI Local Agent", version: VERSION, ...(await getOllamaStatus()) });
    }
    if (url.pathname === "/api/models" && req.method === "GET") {
      const status = await getOllamaStatus();
      if (!status.available) return sendJson(res, 503, { error: status.error, models: [] });
      return sendJson(res, 200, { models: status.models, version: status.version });
    }
    if (url.pathname === "/api/chat" && req.method === "POST") {
      const body = await readJson(req);
      const messages = validateMessages(body.messages);
      const status = await getOllamaStatus();
      if (!status.available) return sendJson(res, 503, { error: "找不到本機 Ollama。請先安裝並啟動 Ollama。", detail: status.error });
      const requestedModel = String(body.model || "").trim();
      const model = requestedModel || status.models[0]?.name || "";
      if (!model || !status.models.some(item => item.name === model)) {
        return sendJson(res, 400, { error: "請選擇一個已安裝的 Ollama 模型。", models: status.models });
      }
      const result = await ollamaFetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, messages, stream: false, options: { temperature: 0.4 } }),
        signal: AbortSignal.timeout(300000)
      });
      const answer = String(result.message?.content || "").trim();
      if (!answer) return sendJson(res, 502, { error: "Ollama 沒有回傳文字答覆。", model });
      return sendJson(res, 200, {
        ok: true, model: result.model || model, answer,
        totalDuration: result.total_duration || null,
        promptEvalCount: result.prompt_eval_count || null,
        evalCount: result.eval_count || null
      });
    }
    if (url.pathname === "/api/stop" && req.method === "POST") {
      sendJson(res, 200, { ok: true, message: "本機執行端即將停止。" });
      setTimeout(() => server.close(() => process.exit(0)), 150);
      return;
    }
    return sendJson(res, 404, { error: "找不到這個 API。" });
  } catch (error) {
    const message = String(error.message || "本機執行端發生錯誤。");
    const status = /timeout|timed out|abort/i.test(message) ? 504 : 400;
    return sendJson(res, status, { error: message });
  }
});

server.listen(PORT, HOST, () => {
  console.log("");
  console.log("PlumeCoreAI Local Agent " + VERSION);
  console.log("本機測試頁：http://" + HOST + ":" + PORT);
  console.log("Ollama API：" + OLLAMA_URL);
  console.log("此版本只提供 Ollama 對話，不會執行 PowerShell、CMD 或修改電腦檔案。");
  console.log("");
});

server.on("error", error => {
  if (error.code === "EADDRINUSE") console.error("本機執行端已經在執行中。網址：http://" + HOST + ":" + PORT);
  else console.error(error);
  process.exitCode = 1;
});

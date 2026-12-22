import { joinEndpoint } from "./catalog.mjs";

function makeAbortController(signal, timeoutMs = 180000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("AI 服務逾時，請稍後重試。")), timeoutMs);
  const abortFromParent = () => controller.abort(signal.reason || new Error("使用者已停止生成。"));
  if (signal) {
    if (signal.aborted) abortFromParent();
    else signal.addEventListener("abort", abortFromParent, { once: true });
  }
  return {
    signal: controller.signal,
    dispose() {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", abortFromParent);
    },
  };
}

function authHeaders(profile) {
  if (profile.provider === "gemini") return { "x-goog-api-key": profile.apiKey };
  if (profile.provider === "anthropic") {
    return { "x-api-key": profile.apiKey, "anthropic-version": "2026-10-21" };
  }
  if (profile.provider === "ollama") return {};
  return profile.apiKey ? { Authorization: "Bearer " + profile.apiKey } : {};
}

async function readError(response) {
  const text = await response.text().catch(() => "");
  let detail = text.slice(0, 1200);
  try {
    const parsed = JSON.parse(text);
    detail = parsed?.error?.message || parsed?.message || parsed?.error || detail;
    if (typeof detail !== "string") detail = JSON.stringify(detail);
  } catch {}
  return new Error("AI 服務回應 " + response.status + "：" + (detail || response.statusText));
}

function parseContentPart(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(part => typeof part === "string" ? part : (part?.text || "")).join("");
  return "";
}

async function* readSse(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let boundary;
      while ((boundary = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const data = block.split("\n").filter(line => line.startsWith("data:")).map(line => line.slice(5).trim()).join("\n");
        if (data) yield data;
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      const data = buffer.split("\n").filter(line => line.startsWith("data:")).map(line => line.slice(5).trim()).join("\n");
      if (data) yield data;
    }
  } finally {
    reader.releaseLock();
  }
}

async function* readNdjson(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) if (line.trim()) yield line.trim();
    }
    buffer += decoder.decode();
    if (buffer.trim()) yield buffer.trim();
  } finally {
    reader.releaseLock();
  }
}

async function fetchJson(url, options, timeoutMs = 30000) {
  const scoped = makeAbortController(options.signal, timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: scoped.signal });
    if (!response.ok) throw await readError(response);
    return await response.json();
  } finally {
    scoped.dispose();
  }
}

export async function discoverModels(profile) {
  let url;
  if (profile.provider === "anthropic") url = joinEndpoint(profile.baseUrl, "v1/models");
  else if (profile.provider === "gemini") url = joinEndpoint(profile.baseUrl, "models");
  else if (profile.provider === "ollama") url = joinEndpoint(profile.baseUrl, "api/tags");
  else url = joinEndpoint(profile.baseUrl, "models");

  const json = await fetchJson(url, { method: "GET", headers: authHeaders(profile) }, 30000);
  let models = [];
  if (profile.provider === "ollama") {
    models = (json.models || []).map(item => item.name);
  } else if (profile.provider === "gemini") {
    models = (json.models || []).filter(item => (item.supportedGenerationMethods || []).includes("generateContent")).map(item => String(item.name || "").replace(/^models\//, ""));
  } else {
    models = (json.data || json.models || []).map(item => item.id || item.name).filter(Boolean);
  }
  return [...new Set(models)].sort((a, b) => a.localeCompare(b));
}

function buildOpenAiMessages(messages) {
  return messages.map(message => ({
    role: message.role,
    content: String(message.content || ""),
  }));
}

export async function* streamChat(profile, messages, model, parentSignal) {
  if (!model || typeof model !== "string") throw new Error("請先選擇模型。");
  const scoped = makeAbortController(parentSignal, 240000);
  try {
    const headers = { "Content-Type": "application/json", ...authHeaders(profile) };
    let url;
    let body;

    if (profile.provider === "anthropic") {
      url = joinEndpoint(profile.baseUrl, "v1/messages");
      const system = messages.filter(item => item.role === "system").map(item => item.content).join("\n\n");
      const convo = messages.filter(item => item.role !== "system").map(item => ({
        role: item.role === "assistant" ? "assistant" : "user",
        content: String(item.content || ""),
      }));
      body = { model, max_tokens: 4096, stream: true, messages: convo };
      if (system) body.system = system;
    } else if (profile.provider === "gemini") {
      url = joinEndpoint(profile.baseUrl, "models/" + encodeURIComponent(model) + ":streamGenerateContent?alt=sse");
      const system = messages.filter(item => item.role === "system").map(item => item.content).join("\n\n");
      const contents = messages.filter(item => item.role !== "system").map(item => ({
        role: item.role === "assistant" ? "model" : "user",
        parts: [{ text: String(item.content || "") }],
      }));
      body = { contents };
      if (system) body.systemInstruction = { parts: [{ text: system }] };
    } else if (profile.provider === "ollama") {
      url = joinEndpoint(profile.baseUrl, "api/chat");
      body = { model, messages: buildOpenAiMessages(messages), stream: true };
    } else {
      url = joinEndpoint(profile.baseUrl, "chat/completions");
      body = { model, messages: buildOpenAiMessages(messages), stream: true };
    }

    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: scoped.signal,
    });
    if (!response.ok) throw await readError(response);
    if (!response.body) throw new Error("AI 服務沒有提供串流內容。");

    if (profile.provider === "ollama") {
      for await (const line of readNdjson(response)) {
        const item = JSON.parse(line);
        if (item.error) throw new Error(item.error);
        const text = item.message?.content || "";
        if (text) yield text;
      }
      return;
    }

    for await (const data of readSse(response)) {
      if (data === "[DONE]") return;
      let item;
      try { item = JSON.parse(data); } catch { continue; }
      if (profile.provider === "anthropic") {
        if (item.type === "content_block_delta" && item.delta?.type === "text_delta" && item.delta.text) yield item.delta.text;
        if (item.type === "error") throw new Error(item.error?.message || "Anthropic 回傳錯誤。");
      } else if (profile.provider === "gemini") {
        const text = (item.candidates || []).flatMap(candidate => candidate.content?.parts || []).map(part => part.text || "").join("");
        if (text) yield text;
        if (item.error) throw new Error(item.error.message || "Gemini 回傳錯誤。");
      } else {
        const delta = item.choices?.[0]?.delta?.content;
        const text = parseContentPart(delta);
        if (text) yield text;
        if (item.error) throw new Error(item.error.message || "AI 服務回傳錯誤。");
      }
    }
  } finally {
    scoped.dispose();
  }
}

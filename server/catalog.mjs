export const PROVIDERS = {
  openai: {
    id: "openai",
    name: "OpenAI",
    family: "openai-compatible",
    baseUrl: "https://api.openai.com/v1",
    requiresKey: true,
    help: "OpenAI API",
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    family: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    requiresKey: true,
    help: "一組金鑰可使用 OpenRouter 提供的多種模型。",
  },
  deepseek: {
    id: "deepseek",
    name: "DeepSeek",
    family: "openai-compatible",
    baseUrl: "https://api.deepseek.com",
    requiresKey: true,
    help: "DeepSeek OpenAI-compatible API。",
  },
  groq: {
    id: "groq",
    name: "Groq",
    family: "openai-compatible",
    baseUrl: "https://api.groq.com/openai/v1",
    requiresKey: true,
    help: "Groq Cloud API。",
  },
  anthropic: {
    id: "anthropic",
    name: "Anthropic",
    family: "anthropic",
    baseUrl: "https://api.anthropic.com",
    requiresKey: true,
    help: "Claude Messages API。",
  },
  gemini: {
    id: "gemini",
    name: "Google Gemini",
    family: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    requiresKey: true,
    help: "Gemini Developer API。",
  },
  ollama: {
    id: "ollama",
    name: "Ollama（本機）",
    family: "ollama",
    baseUrl: "http://127.0.0.1:11434",
    requiresKey: false,
    help: "連接本機 Ollama，不需要 API Key。",
  },
  custom: {
    id: "custom",
    name: "自訂 OpenAI 相容服務",
    family: "openai-compatible",
    baseUrl: "https://",
    requiresKey: true,
    help: "支援 OpenAI Chat Completions 格式的相容端點。",
  },
};

export function publicProviderCatalog() {
  return Object.values(PROVIDERS).map(({ id, name, family, baseUrl, requiresKey, help }) => ({
    id, name, family, baseUrl, requiresKey, help,
  }));
}

export function validateBaseUrl(value, providerId) {
  const raw = String(value || "").trim();
  if (!raw) throw new Error("請填寫 API Base URL。");
  let url;
  try { url = new URL(raw); } catch { throw new Error("API Base URL 格式不正確。"); }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("Base URL 不可包含帳號密碼、查詢參數或片段。");
  }
  const loopback = ["127.0.0.1", "localhost", "::1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && (loopback || providerId === "ollama"))) {
    throw new Error("為保護 API Key，遠端服務必須使用 HTTPS；HTTP 僅允許本機端點。");
  }
  return url.toString().replace(/\/$/, "");
}

export function joinEndpoint(baseUrl, endpoint) {
  return new URL(endpoint.replace(/^\//, ""), baseUrl.replace(/\/$/, "") + "/").toString();
}

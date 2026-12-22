import { createClient } from "npm:@supabase/supabase-js@2";

const URL = Deno.env.get("SUPABASE_URL") || "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const LIMIT = Math.max(1, Number(Deno.env.get("PCA_DAILY_DISCUSSIONS") || 3));
const ORDER = ["openai", "gemini", "openrouter"];
const CATALOG = {
  openai: { label: "OpenAI", key: "OPENAI_API_KEY", model: "OPENAI_MODEL", fallback: "gpt-4.1-mini" },
  gemini: { label: "Gemini", key: "GEMINI_API_KEY", model: "GEMINI_MODEL", fallback: "gemini-2.5-flash" },
  openrouter: { label: "OpenRouter", key: "OPENROUTER_API_KEY", model: "OPENROUTER_MODEL", fallback: "openai/gpt-4.1-mini" }
};

const reply = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers }
});
function cors(origin) {
  const allowed = (Deno.env.get("PCA_ALLOWED_ORIGINS") || "https://kyle20130422-hash.github.io,http://localhost:4173,http://127.0.0.1:4173,http://localhost:5500,http://127.0.0.1:5500").split(",").map(x => x.trim());
  const headers = { "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
  if (allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
const config = (id) => {
  const item = CATALOG[id];
  return item ? { id, label: item.label, key: Deno.env.get(item.key) || "", model: Deno.env.get(item.model) || item.fallback } : null;
};
async function timedFetch(url, init, ms = 65000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try { return await fetch(url, { ...init, signal: controller.signal }); }
  finally { clearTimeout(timer); }
}
async function providerError(response) {
  try {
    const data = await response.json();
    return String(data?.error?.message || data?.message || ("AI 服務回應失敗（HTTP " + response.status + "）。")).slice(0, 1000);
  } catch { return "AI 服務回應失敗（HTTP " + response.status + "）。"; }
}
async function ask(id, system, prompt, maxTokens) {
  const c = config(id);
  if (!c?.key) throw new Error(c?.label + " 尚未設定平台 API Key。");
  let response, data, output;
  if (id === "gemini") {
    response = await timedFetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(c.model) + ":generateContent", {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": c.key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.35, maxOutputTokens: maxTokens } })
    });
    if (!response.ok) throw new Error(await providerError(response));
    data = await response.json();
    output = (data.candidates || []).flatMap(x => x.content?.parts || []).map(x => x.text || "").join("");
  } else {
    const endpoint = id === "openrouter" ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.openai.com/v1/chat/completions";
    const headers = { "Content-Type": "application/json", "Authorization": "Bearer " + c.key };
    if (id === "openrouter") { headers["HTTP-Referer"] = "https://kyle20130422-hash.github.io/PlumeCoreAI/"; headers["X-Title"] = "PlumeCoreAI"; }
    response = await timedFetch(endpoint, {
      method: "POST", headers,
      body: JSON.stringify({ model: c.model, messages: [{ role: "system", content: system }, { role: "user", content: prompt }], temperature: 0.35, max_tokens: maxTokens })
    });
    if (!response.ok) throw new Error(await providerError(response));
    data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    output = typeof content === "string" ? content : Array.isArray(content) ? content.map(x => x.text || "").join("") : "";
  }
  if (!String(output || "").trim()) throw new Error(c.label + " 沒有回傳文字內容。");
  return String(output).trim();
}
async function modelList(id) {
  const c = config(id);
  if (!c?.key) throw new Error(c?.label + " 尚未設定平台 API Key。");
  let url, headers = { "Authorization": "Bearer " + c.key };
  if (id === "gemini") {
    url = "https://generativelanguage.googleapis.com/v1beta/models";
    headers = { "x-goog-api-key": c.key };
  } else {
    url = id === "openrouter" ? "https://openrouter.ai/api/v1/models" : "https://api.openai.com/v1/models";
  }
  const response = await timedFetch(url, { headers }, 30000);
  if (!response.ok) throw new Error(await providerError(response));
  const data = await response.json();
  if (id === "gemini") return (data.models || []).filter(x => (x.supportedGenerationMethods || []).includes("generateContent")).map(x => x.name.replace(/^models\//, ""));
  return (data.data || []).map(x => x.id).filter(Boolean).slice(0, 250);
}
async function addMessage(db, uid, tid, role, speaker, content, metadata) {
  const { error } = await db.from("pca_messages").insert({ user_id: uid, thread_id: tid, role, speaker, content, metadata: metadata || {} });
  if (error) throw error;
}
function voteOf(text) {
  return String(text).match(/EXECUTOR_VOTE:\s*(openai|gemini|openrouter)\b/i)?.[1]?.toLowerCase() || "";
}
function changeOf(text) {
  const summary = String(text).match(/MODIFICATION_REQUEST:\s*(.+)/i)?.[1]?.trim();
  if (!summary || /^none\b|^無\b|^沒有\b/i.test(summary)) return null;
  return {
    summary: summary.slice(0, 240),
    rationale: (String(text).match(/REASON:\s*(.+)/i)?.[1] || "").trim().slice(0, 3000),
    proposed_change: (String(text).match(/SUGGESTION:\s*([\s\S]*?)(?=\n[A-Z_]+:|$)/i)?.[1] || "").trim().slice(0, 5000)
  };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  const ch = cors(origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: ch });
  if (req.method !== "POST") return reply({ error: "只允許 POST 請求。" }, 405, ch);
  if (origin && !ch["Access-Control-Allow-Origin"]) return reply({ error: "這個網站來源尚未獲准使用 PlumeCoreAI API。" }, 403, ch);
  if (!URL || !ANON || !SERVICE) return reply({ error: "雲端後端環境尚未完成設定。" }, 500, ch);

  const bearer = req.headers.get("Authorization") || "";
  const token = bearer.replace(/^Bearer\s+/i, "");
  if (!token) return reply({ error: "請先登入 PlumeCoreAI。" }, 401, ch);
  const db = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: "Bearer " + token } } });
  const { data: authData, error: authError } = await db.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) return reply({ error: "登入狀態已失效，請重新登入。" }, 401, ch);

  let body;
  try {
    const raw = await req.text();
    if (raw.length > 40000) return reply({ error: "需求描述太長，請縮短後再試。" }, 413, ch);
    body = raw ? JSON.parse(raw) : {};
  } catch { return reply({ error: "請求格式不是有效的 JSON。" }, 400, ch); }

  if (body.action === "status") {
    return reply({ providers: ORDER.map(id => ({ id, label: CATALOG[id].label, configured: Boolean(config(id).key), model: config(id).model })), dailyLimit: LIMIT }, 200, ch);
  }
  if (body.action === "models") {
    if (!CATALOG[body.provider]) return reply({ error: "不支援的模型供應商。" }, 400, ch);
    try { return reply({ models: await modelList(body.provider) }, 200, ch); }
    catch (e) { return reply({ error: e.message || "讀取模型清單失敗。" }, 502, ch); }
  }
  if (body.action && body.action !== "discuss") return reply({ error: "不支援的操作。" }, 400, ch);

  const tid = String(body.threadId || "");
  const prompt = String(body.prompt || "").trim().slice(0, 12000);
  if (!/^[0-9a-f-]{36}$/i.test(tid)) return reply({ error: "討論 ID 不正確。" }, 400, ch);
  if (!prompt) return reply({ error: "請先輸入需求。" }, 400, ch);
  const missing = ORDER.filter(id => !config(id).key);
  if (missing.length) return reply({ error: "平台尚未完成所有 AI 供應商設定。", missing: missing.map(id => CATALOG[id].label) }, 503, ch);

  const { data: thread } = await db.from("pca_threads").select("id,project_id,user_id").eq("id", tid).eq("user_id", user.id).maybeSingle();
  if (!thread) return reply({ error: "找不到這個討論，或你沒有存取權限。" }, 404, ch);
  const { data: project } = await db.from("pca_projects").select("id,name,description,repo_url").eq("id", thread.project_id).eq("user_id", user.id).maybeSingle();
  if (!project) return reply({ error: "找不到這個專案。" }, 404, ch);

  const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: quotaError } = await admin.rpc("pca_consume_discussion", { p_user_id: user.id, p_daily_limit: LIMIT });
  if (quotaError) {
    if (String(quotaError.message || "").includes("DAILY_DISCUSSION_LIMIT")) return reply({ error: "今天的 AI 討論額度已用完（每日 " + LIMIT + " 次）。請明天再試。" }, 429, ch);
    return reply({ error: "無法確認使用額度，請稍後重試。" }, 500, ch);
  }

  const { data: previous } = await db.from("pca_messages").select("role,speaker,content").eq("thread_id", tid).eq("user_id", user.id).order("created_at", { ascending: false }).limit(12);
  const history = (previous || []).reverse().map(x => (x.speaker || x.role) + "：" + String(x.content).slice(0, 1400)).join("\n\n");
  const context = ["專案名稱：" + project.name, project.description ? "專案說明：" + project.description : "", project.repo_url ? "GitHub Repository：" + project.repo_url : "", "限制：目前只有使用者提供的資訊，不能假裝已讀取 Repository 內部檔案。"].filter(Boolean).join("\n");
  await addMessage(db, user.id, tid, "user", "使用者", prompt, { stage: "request" });

  const proposalPrompt = "專案資訊：\n" + context + "\n\n近期討論：\n" + history + "\n\n本次需求：\n" + prompt;
  const proposalSystem = "你是 PlumeCoreAI 討論會議中的技術提案 AI。提出具體可驗證的方案，包含：需求理解、實作步驟、風險與待確認事項。不能聲稱已修改檔案、執行測試或讀取未提供的 Repository。使用繁體中文，精簡具體。";
  const round1 = await Promise.allSettled(ORDER.map(async id => {
    const content = await ask(id, proposalSystem, proposalPrompt, 520);
    await addMessage(db, user.id, tid, "agent", CATALOG[id].label, content, { stage: "proposal", provider: id });
    return { provider: id, content };
  }));
  const proposals = round1.filter(x => x.status === "fulfilled").map(x => x.value);
  const proposalErrors = round1.map((x, i) => x.status === "rejected" ? { provider: ORDER[i], error: String(x.reason?.message || x.reason).slice(0, 700) } : null).filter(Boolean);
  if (proposals.length < 2) return reply({ error: "至少需要兩個 AI 成功提出方案，本次討論未完成。", proposalErrors }, 502, ch);

  const proposalPack = proposals.map(x => "【" + CATALOG[x.provider].label + " 提案】\n" + x.content).join("\n\n");
  const reviewSystem = "你是獨立審查 AI，請審查全部提案，不要偏袒自己。指出缺陷、遺漏與風險，最後選出最適合實作的模型。最後必須輸出一行：EXECUTOR_VOTE: openai 或 gemini 或 openrouter。若有必須修改項目，再輸出：MODIFICATION_REQUEST: 一句話摘要；REASON: 原因；SUGGESTION: 建議改法。沒有則輸出 MODIFICATION_REQUEST: NONE。不能聲稱已改檔或測試。使用繁體中文。";
  const round2 = await Promise.allSettled(proposals.map(async own => {
    const content = await ask(own.provider, reviewSystem, context + "\n\n使用者需求：\n" + prompt + "\n\n全部提案：\n" + proposalPack + "\n\n請選擇最適合的執行者並說明理由。", 400);
    await addMessage(db, user.id, tid, "agent", CATALOG[own.provider].label, content, { stage: "review", provider: own.provider });
    return { provider: own.provider, content };
  }));
  const reviews = round2.filter(x => x.status === "fulfilled").map(x => x.value);
  const reviewErrors = round2.map((x, i) => x.status === "rejected" ? { provider: proposals[i].provider, error: String(x.reason?.message || x.reason).slice(0, 700) } : null).filter(Boolean);
  const available = proposals.map(x => x.provider);
  const counts = { openai: 0, gemini: 0, openrouter: 0 };
  for (const review of reviews) {
    const v = voteOf(review.content);
    if (available.includes(v)) counts[v]++;
  }
  const maxVotes = Math.max(...available.map(id => counts[id]));
  const tied = available.filter(id => counts[id] === maxVotes);
  const executor = ["openrouter", "openai", "gemini"].find(id => tied.includes(id)) || available[0];

  const requests = [];
  for (const review of reviews) {
    const item = changeOf(review.content);
    if (!item) continue;
    const { data } = await db.from("pca_change_requests").insert({
      thread_id: tid, user_id: user.id, requester_provider: review.provider, target_provider: executor,
      summary: item.summary, rationale: item.rationale, proposed_change: item.proposed_change
    }).select("id,requester_provider,target_provider,summary,rationale,proposed_change,status").single();
    if (data) requests.push(data);
  }

  const conclusion = "本次討論已完成初步審查。\n\n**建議執行者：" + CATALOG[executor].label + "**\n\n投票：" +
    ORDER.map(id => CATALOG[id].label + " " + counts[id] + " 票").join("、") +
    (tied.length > 1 ? "\n平手處理：依 OpenRouter、OpenAI、Gemini 順序決定。" : "") +
    "\n其他 AI 提出的修改申請：" + requests.length + " 件。\n\n目前只完成需求討論與方案選擇；尚未讀取或修改 Repository 檔案，也沒有執行建置或測試。";
  await addMessage(db, user.id, tid, "system", "會議結論", conclusion, { stage: "decision", executor_provider: executor, votes: counts, change_request_count: requests.length, proposal_errors: proposalErrors, review_errors: reviewErrors });
  await db.from("pca_threads").update({ executor_provider: executor, status: "selected", updated_at: new Date().toISOString() }).eq("id", tid).eq("user_id", user.id);

  return reply({
    ok: true, executor, executorLabel: CATALOG[executor].label, votes: counts,
    proposals: proposals.map(x => ({ provider: x.provider, label: CATALOG[x.provider].label, content: x.content })),
    reviews: reviews.map(x => ({ provider: x.provider, label: CATALOG[x.provider].label, content: x.content })),
    changeRequests: requests, proposalErrors, reviewErrors, dailyLimit: LIMIT, message: conclusion
  }, 200, ch);
});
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
async function addMessage(db, uid, tid, role, speaker, content, metadata, branchId = null) {
  const row = { user_id: uid, thread_id: tid, role, speaker, content, metadata: metadata || {} };
  if (branchId) row.branch_id = branchId;
  const { data, error } = await db.from("pca_messages").insert(row).select("id").single();
  if (error) throw error;
  return data.id;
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
function discussionOf(text) {
  const required = String(text).match(/DISCUSSION_REQUIRED:\s*(YES|NO)\b/i)?.[1]?.toUpperCase();
  if (required !== "YES") return null;
  const topic = (String(text).match(/DISCUSSION_TOPIC:\s*(.+)/i)?.[1] || "").trim().slice(0, 180);
  const reason = (String(text).match(/DISCUSSION_REASON:\s*(.+)/i)?.[1] || "").trim().slice(0, 1800);
  if (!topic) return null;
  return { topic, reason };
}
function branchStatusOf(text) {
  return String(text).match(/BRANCH_STATUS:\s*(RESOLVED|UNRESOLVED)\b/i)?.[1]?.toUpperCase() || "";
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
  if (body.action && !["discuss", "branch_followup"].includes(body.action)) return reply({ error: "不支援的操作。" }, 400, ch);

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
  if (body.action === "branch_followup") {
    const branchId = String(body.branchId || "");
    const { data: branch, error: branchError } = await db.from("pca_discussion_branches")
      .select("*").eq("id", branchId).eq("thread_id", tid).eq("user_id", user.id).maybeSingle();
    if (branchError || !branch) return reply({ error: "找不到這個子討論串，或你沒有存取權限。" }, 404, ch);
    const { data: priorBranchMessages } = await db.from("pca_messages").select("speaker,content,metadata")
      .eq("branch_id", branchId).eq("user_id", user.id).order("created_at", { ascending: true }).limit(24);
    const branchHistory = (priorBranchMessages || []).map(x => (x.speaker || "AI") + "：" + String(x.content).slice(0, 1600)).join("\n\n");
    await addMessage(db, user.id, tid, "user", "使用者", prompt, { stage: "branch_followup" }, branchId);
    const branchRound = Number(branch.round_count || 0) + 1;
    const branchSystem = "你正在 PlumeCoreAI 的既有子討論串中繼續討論。請先檢查前面所有 AI 與使用者的發言，指出哪些先前結論不充分、哪些理由需要修正，再提出更新後的判斷。不要只重複舊答案。使用繁體中文，引用具體分歧與理由。最後輸出 BRANCH_STATUS: RESOLVED 或 BRANCH_STATUS: UNRESOLVED，並提供清楚的更新建議。不得聲稱已修改檔案或執行測試。";
    const branchPrompt = context + "\n\n子討論串：" + branch.title + "\n議題：" + branch.topic + "\n建立原因：" + branch.reason +
      "\n\n先前討論：\n" + branchHistory + "\n\n使用者本次追問：\n" + prompt;
    const continued = await Promise.allSettled(ORDER.map(async id => {
      const content = await ask(id, branchSystem, branchPrompt, 420);
      await addMessage(db, user.id, tid, "agent", CATALOG[id].label, content,
        { stage: "branch", provider: id, branch_round: branchRound }, branchId);
      return { provider: id, content };
    }));
    const replies = continued.filter(x => x.status === "fulfilled").map(x => x.value);
    const errors = continued.map((x, i) => x.status === "rejected" ? { provider: ORDER[i], error: String(x.reason?.message || x.reason).slice(0, 500) } : null).filter(Boolean);
    if (replies.length < 2) return reply({ error: "子討論串中至少需要兩個 AI 成功回覆。", errors }, 502, ch);
    const resolved = replies.filter(x => branchStatusOf(x.content) === "RESOLVED").length;
    const status = resolved >= 2 ? "resolved" : "reopened";
    await db.from("pca_discussion_branches").update({
      round_count: branchRound, status, updated_at: new Date().toISOString()
    }).eq("id", branchId).eq("user_id", user.id);
    await addMessage(db, user.id, tid, "system", "子討論主持",
      "第 " + branchRound + " 輪子討論已完成。\n" +
      (status === "resolved" ? "多數 AI 認為目前已有足夠共識。" : "目前仍有未解決問題；此子討論串保持開啟，可以繼續追問。"),
      { stage: "branch_update", branch_round: branchRound, branch_status: status }, branchId);
    return reply({ ok: true, branchId, replies, errors, status, round: branchRound }, 200, ch);
  }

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
  const reviewSystem = "你是獨立審查 AI，請審查全部提案，不要偏袒自己。指出缺陷、遺漏與風險，最後選出最適合實作的模型。最後必須輸出一行：EXECUTOR_VOTE: openai 或 gemini 或 openrouter。若有必須修改項目，再輸出：MODIFICATION_REQUEST: 一句話摘要；REASON: 原因；SUGGESTION: 建議改法。沒有則輸出 MODIFICATION_REQUEST: NONE。若核心問題仍未釐清、方案存在重大分歧或結論過於草率，請要求建立一個獨立子討論串，並輸出 DISCUSSION_REQUIRED: YES、DISCUSSION_TOPIC: 議題標題、DISCUSSION_REASON: 為何需要再討論；否則輸出 DISCUSSION_REQUIRED: NO。不要為了增加輪數而製造無意義分支。不能聲稱已改檔或測試。使用繁體中文。";
  const round2 = await Promise.allSettled(proposals.map(async own => {
    const content = await ask(own.provider, reviewSystem, context + "\n\n使用者需求：\n" + prompt + "\n\n全部提案：\n" + proposalPack + "\n\n請選擇最適合的執行者並說明理由。", 400);
    const messageId = await addMessage(db, user.id, tid, "agent", CATALOG[own.provider].label, content, { stage: "review", provider: own.provider });
    return { provider: own.provider, content, messageId };
  }));
  const reviews = round2.filter(x => x.status === "fulfilled").map(x => x.value);
  const reviewErrors = round2.map((x, i) => x.status === "rejected" ? { provider: proposals[i].provider, error: String(x.reason?.message || x.reason).slice(0, 700) } : null).filter(Boolean);
  const available = proposals.map(x => x.provider);
  const branchResults = [];
  const branchCandidates = reviews.map(review => ({ review, proposal: discussionOf(review.content) }))
    .filter(x => x.proposal).slice(0, 1);

  for (const candidate of branchCandidates) {
    const { review, proposal } = candidate;
    const { data: branch, error: branchCreateError } = await db.from("pca_discussion_branches").insert({
      thread_id: tid, user_id: user.id, parent_message_id: review.messageId,
      title: proposal.topic, topic: proposal.topic, reason: proposal.reason, status: "open", round_count: 0
    }).select("*").single();
    if (branchCreateError || !branch) continue;
    branchResults.push(branch);
    await addMessage(db, user.id, tid, "system", "AI 討論主持",
      "AI 審查發現一個需要進一步釐清的問題，已建立子討論串：「" + branch.title + "」。三個 AI 將回到這個議題交換意見，再把結果帶回主討論。",
      { stage: "branch_opened", branch_id: branch.id, title: branch.title });

    let priorRound = [];
    let finalRound = [];
    for (let roundNo = 1; roundNo <= 2; roundNo++) {
      const branchSystem = roundNo === 1
        ? "你正在參與一個由 AI 主動建立的子討論串。請針對指定議題直接辯論，不要只附和其他 AI。逐一檢查原提案的假設、風險與可行性，提出證據與具體修正。最後輸出 BRANCH_STATUS: RESOLVED 或 BRANCH_STATUS: UNRESOLVED。若你改變執行者建議，也輸出 EXECUTOR_VOTE: openai、gemini 或 openrouter。使用繁體中文。"
        : "這是同一子討論串的第二輪。請逐一回應第一輪各 AI 的論點，指出你接受或反對的內容，並修正你先前不夠好的判斷。不要重複第一輪。最後輸出 BRANCH_STATUS: RESOLVED 或 BRANCH_STATUS: UNRESOLVED；並重新確認 EXECUTOR_VOTE: openai、gemini 或 openrouter。使用繁體中文。";
      const branchPrompt = context + "\n\n原始需求：\n" + prompt + "\n\n子討論議題：" + branch.title +
        "\n建立原因：" + branch.reason + "\n\n原始提案與審查摘要：\n" +
        proposalPack + "\n\n先前子討論發言：\n" +
        priorRound.map(x => "【" + CATALOG[x.provider].label + "】\n" + x.content).join("\n\n") +
        "\n\n目前是第 " + roundNo + " 輪。請提出新的判斷與修正。";
      const results = await Promise.allSettled(available.map(async id => {
        const content = await ask(id, branchSystem, branchPrompt, 360);
        await addMessage(db, user.id, tid, "agent", CATALOG[id].label, content,
          { stage: "branch", provider: id, branch_round: roundNo }, branch.id);
        return { provider: id, content };
      }));
      const successful = results.filter(x => x.status === "fulfilled").map(x => x.value);
      if (roundNo === 1) priorRound = successful;
      if (roundNo === 2) finalRound = successful;
      if (successful.length < 2) break;
    }
    const resolvedCount = finalRound.filter(x => branchStatusOf(x.content) === "RESOLVED").length;
    const branchStatus = resolvedCount >= 2 ? "resolved" : "reopened";
    const branchRoundCount = finalRound.length ? 2 : (priorRound.length ? 1 : 0);
    await db.from("pca_discussion_branches").update({
      round_count: branchRoundCount, status: branchStatus, updated_at: new Date().toISOString()
    }).eq("id", branch.id).eq("user_id", user.id);
    const branchSummary = "子討論串「" + branch.title + "」已進行 " + branchRoundCount +
      " 輪。\n" + (branchStatus === "resolved" ? "多數 AI 判定已形成足夠共識。" : "仍有未解決的分歧，子討論串保持開啟，可繼續追問。") +
      "\n\n" + finalRound.map(x => "【" + CATALOG[x.provider].label + "】\n" + x.content).join("\n\n");
    await addMessage(db, user.id, tid, "system", "子討論結論", branchSummary,
      { stage: "branch_decision", branch_status: branchStatus }, branch.id);
    branchResults[branchResults.length - 1] = { ...branch, status: branchStatus, round_count: branchRoundCount };
  }

  const finalVoteByProvider = {};
  for (const review of reviews) {
    const vote = voteOf(review.content);
    if (available.includes(vote)) finalVoteByProvider[review.provider] = vote;
  }
  for (const branch of branchResults) {
    const { data: finalMessages } = await db.from("pca_messages").select("content,metadata")
      .eq("branch_id", branch.id).eq("user_id", user.id);
    for (const message of (finalMessages || []).filter(x => x.metadata?.stage === "branch" && Number(x.metadata?.branch_round) === 2)) {
      const provider = message.metadata?.provider;
      const vote = voteOf(message.content);
      if (available.includes(provider) && available.includes(vote)) finalVoteByProvider[provider] = vote;
    }
  }
  const counts = { openai: 0, gemini: 0, openrouter: 0 };
  Object.values(finalVoteByProvider).forEach(vote => { if (counts[vote] !== undefined) counts[vote]++; });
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
    changeRequests: requests, branches: branchResults, proposalErrors, reviewErrors, dailyLimit: LIMIT, message: conclusion
  }, 200, ch);
});
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const GITHUB_APP_CLIENT_ID = Deno.env.get("GITHUB_APP_CLIENT_ID") || "";
const GITHUB_APP_CLIENT_SECRET = Deno.env.get("GITHUB_APP_CLIENT_SECRET") || "";
const GITHUB_APP_SLUG = Deno.env.get("GITHUB_APP_SLUG") || "";
const SITE_URL = "https://kyle20130422-hash.github.io/PlumeCoreAI/";
const CALLBACK_URL = SUPABASE_URL + "/functions/v1/github-oauth";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function cors(origin: string) {
  const allowed = (Deno.env.get("PCA_ALLOWED_ORIGINS") ||
    "https://kyle20130422-hash.github.io,http://localhost:4173,http://127.0.0.1:4173")
    .split(",").map(x => x.trim()).filter(Boolean);
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
  if (allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers }
  });
}
function redirectToSite(status: string, installationId?: string, reason?: string) {
  const url = new URL(SITE_URL);
  url.searchParams.set("github", status);
  if (installationId) url.searchParams.set("installation_id", installationId);
  if (reason) url.searchParams.set("github_reason", reason.slice(0, 180));
  return Response.redirect(url.toString(), 302);
}
function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function base64ToBytes(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
function base64Url(bytes: Uint8Array) {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function sha256Hex(value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return [...digest].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function sha256Base64Url(value: string) {
  return base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}
async function encryptionKey() {
  if (!GITHUB_APP_CLIENT_SECRET) throw new Error("GitHub App 尚未完成伺服器端設定。");
  const material = await crypto.subtle.importKey("raw", encoder.encode(GITHUB_APP_CLIENT_SECRET), "HKDF", false, ["deriveKey"]);
  return await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode("PlumeCoreAI GitHub connection v1"), info: encoder.encode("AES-256-GCM token encryption") },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}
async function encryptSecret(value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await encryptionKey(), encoder.encode(value));
  return bytesToBase64(iv) + "." + bytesToBase64(new Uint8Array(encrypted));
}
async function decryptSecret(value: string) {
  const [ivText, cipherText] = String(value || "").split(".");
  if (!ivText || !cipherText) throw new Error("GitHub 憑證格式無效，請重新連結 GitHub。");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(ivText) },
    await encryptionKey(),
    base64ToBytes(cipherText)
  );
  return decoder.decode(plain);
}
async function githubFetch(url: string, token: string, init: RequestInit = {}) {
  return await fetch(url, {
    ...init,
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "PlumeCoreAI",
      ...(init.headers || {})
    }
  });
}
async function githubError(response: Response) {
  try {
    const data = await response.json();
    return String(data?.message || "GitHub API 回應失敗（HTTP " + response.status + "）。").slice(0, 350);
  } catch {
    return "GitHub API 回應失敗（HTTP " + response.status + "）。";
  }
}
function isoAfter(seconds: number) {
  return new Date(Date.now() + Math.max(0, seconds) * 1000).toISOString();
}
async function refreshConnection(admin: any, row: any) {
  const expiresAt = row.access_expires_at ? Date.parse(row.access_expires_at) : 0;
  if (!expiresAt || expiresAt > Date.now() + 120000) return await decryptSecret(row.access_token_ciphertext);
  if (!row.refresh_token_ciphertext || !row.refresh_expires_at || Date.parse(row.refresh_expires_at) <= Date.now()) {
    throw new Error("GitHub 連線已到期，請重新連結 GitHub。");
  }
  const refreshToken = await decryptSecret(row.refresh_token_ciphertext);
  const refreshForm = new URLSearchParams({
    client_id: GITHUB_APP_CLIENT_ID,
    client_secret: GITHUB_APP_CLIENT_SECRET,
    grant_type: "refresh_token",
    refresh_token: refreshToken
  });
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Accept": "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: refreshForm.toString()
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) {
    throw new Error("GitHub 連線更新失敗，請重新連結 GitHub。");
  }
  const patch = {
    access_token_ciphertext: await encryptSecret(data.access_token),
    refresh_token_ciphertext: data.refresh_token ? await encryptSecret(data.refresh_token) : "",
    access_expires_at: data.expires_in ? isoAfter(Number(data.expires_in)) : null,
    refresh_expires_at: data.refresh_token_expires_in ? isoAfter(Number(data.refresh_token_expires_in)) : row.refresh_expires_at,
    updated_at: new Date().toISOString()
  };
  const { error } = await admin.from("pca_github_connections")
    .update(patch).eq("user_id", row.user_id).eq("installation_id", row.installation_id);
  if (error) throw new Error("無法保存更新後的 GitHub 連線。");
  return data.access_token as string;
}
async function getConnection(admin: any, userId: string, installationId: number) {
  const { data, error } = await admin.from("pca_github_connections")
    .select("*").eq("user_id", userId).eq("installation_id", installationId).maybeSingle();
  if (error || !data) throw new Error("找不到這個 GitHub 連線，請重新授權。");
  const token = await refreshConnection(admin, data);
  return { row: data, token };
}
async function requireUser(req: Request) {
  const bearer = req.headers.get("Authorization") || "";
  const token = bearer.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("請先登入 PlumeCoreAI。");
  const auth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data, error } = await auth.auth.getUser(token);
  if (error || !data.user) throw new Error("登入狀態已失效，請重新登入。");
  return data.user;
}
function configured() {
  return Boolean(GITHUB_APP_CLIENT_ID && GITHUB_APP_CLIENT_SECRET && /^[a-z0-9-]+$/i.test(GITHUB_APP_SLUG));
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  const headers = cors(origin);

  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (origin && !headers["Access-Control-Allow-Origin"]) return json({ error: "這個網站來源尚未獲准使用 GitHub 連線服務。" }, 403, headers);
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
    if (req.method === "GET") return redirectToSite("error", undefined, "後端尚未完成設定");
    return json({ error: "雲端後端環境尚未完成設定。" }, 500, headers);
  }

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  // GitHub redirects here without a Supabase session. The one-time state binds the callback to the signed-in user.
  if (req.method === "GET") {
    const url = new URL(req.url);
    const oauthError = url.searchParams.get("error");
    if (oauthError) return redirectToSite("error", undefined, "GitHub 授權已取消。");
    const code = url.searchParams.get("code") || "";
    const state = url.searchParams.get("state") || "";
    if (!code || !state || !configured()) return redirectToSite("error", undefined, "GitHub App 尚未完成設定或授權資料不完整。");

    try {
      const stateHash = await sha256Hex(state);
      const now = new Date().toISOString();
      const { data: oauthState, error: stateError } = await admin.from("pca_github_oauth_states")
        .update({ used_at: now })
        .eq("state_hash", stateHash).is("used_at", null).gt("expires_at", now)
        .select("user_id,installation_id,code_verifier_ciphertext").maybeSingle();
      if (stateError || !oauthState || !oauthState.code_verifier_ciphertext) return redirectToSite("error", undefined, "授權連結已失效，請重新連結 GitHub。");
      const codeVerifier = await decryptSecret(oauthState.code_verifier_ciphertext);
      const tokenForm = new URLSearchParams({
        client_id: GITHUB_APP_CLIENT_ID,
        client_secret: GITHUB_APP_CLIENT_SECRET,
        code,
        redirect_uri: CALLBACK_URL,
        code_verifier: codeVerifier
      });
      const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { "Accept": "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: tokenForm.toString()
      });
      const tokenData = await tokenResponse.json();
      if (!tokenResponse.ok || !tokenData.access_token) {
        return redirectToSite("error", String(oauthState.installation_id), "GitHub 無法核發存取權杖，請確認 App 設定。");
      }

      const profileResponse = await githubFetch("https://api.github.com/user", tokenData.access_token);
      if (!profileResponse.ok) return redirectToSite("error", String(oauthState.installation_id), "無法確認 GitHub 帳號。");
      const profile = await profileResponse.json();

      const installationResponse = await githubFetch(
        "https://api.github.com/user/installations/" + oauthState.installation_id + "/repositories?per_page=1",
        tokenData.access_token
      );
      if (!installationResponse.ok) {
        return redirectToSite("error", String(oauthState.installation_id), "這個 GitHub App 安裝未授權目前帳號，請檢查安裝範圍。");
      }

      const { error: saveError } = await admin.from("pca_github_connections").upsert({
        user_id: oauthState.user_id,
        installation_id: oauthState.installation_id,
        github_user_id: profile.id,
        github_login: profile.login,
        access_token_ciphertext: await encryptSecret(tokenData.access_token),
        refresh_token_ciphertext: tokenData.refresh_token ? await encryptSecret(tokenData.refresh_token) : "",
        access_expires_at: tokenData.expires_in ? isoAfter(Number(tokenData.expires_in)) : null,
        refresh_expires_at: tokenData.refresh_token_expires_in ? isoAfter(Number(tokenData.refresh_token_expires_in)) : null,
        updated_at: new Date().toISOString()
      }, { onConflict: "user_id,installation_id" });
      if (saveError) return redirectToSite("error", String(oauthState.installation_id), "無法安全保存 GitHub 連線。");
      return redirectToSite("connected", String(oauthState.installation_id));
    } catch (error) {
      return redirectToSite("error", undefined, String(error?.message || "GitHub 連線失敗。"));
    }
  }

  if (req.method !== "POST") return json({ error: "不支援的請求方法。" }, 405, headers);

  let user: any;
  try {
    user = await requireUser(req);
  } catch (error) {
    return json({ error: error.message || "請先登入。" }, 401, headers);
  }

  let body: any;
  try {
    const raw = await req.text();
    if (raw.length > 12000) return json({ error: "請求內容太大。" }, 413, headers);
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return json({ error: "請求格式不是有效 JSON。" }, 400, headers);
  }

  if (body.action === "status") {
    const { data, error } = await admin.from("pca_github_connections")
      .select("installation_id,github_user_id,github_login,access_expires_at,refresh_expires_at,created_at,updated_at")
      .eq("user_id", user.id).order("created_at", { ascending: false });
    if (error) return json({ error: "讀取 GitHub 連線狀態失敗。" }, 500, headers);
    return json({ configured: configured(), callbackUrl: CALLBACK_URL, connections: data || [] }, 200, headers);
  }

  if (body.action === "start_install") {
    if (!configured()) return json({ error: "平台尚未設定 GitHub App。", configured: false }, 503, headers);
    return json({ installUrl: "https://github.com/apps/" + GITHUB_APP_SLUG + "/installations/new" }, 200, headers);
  }

  if (body.action === "begin") {
    if (!configured()) return json({ error: "平台尚未設定 GitHub App。", configured: false }, 503, headers);
    const installationId = Number(body.installationId);
    if (!Number.isSafeInteger(installationId) || installationId <= 0) return json({ error: "GitHub 安裝 ID 無效。" }, 400, headers);
    const state = base64Url(crypto.getRandomValues(new Uint8Array(32)));
    const codeVerifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
    const codeChallenge = await sha256Base64Url(codeVerifier);
    const { error } = await admin.from("pca_github_oauth_states").insert({
      state_hash: await sha256Hex(state),
      code_verifier_ciphertext: await encryptSecret(codeVerifier),
      user_id: user.id,
      installation_id: installationId,
      expires_at: isoAfter(600)
    });
    if (error) return json({ error: "無法建立安全的 GitHub 授權狀態。" }, 500, headers);
    await admin.from("pca_github_oauth_states").delete().lt("expires_at", new Date().toISOString());
    const authorize = new URL("https://github.com/login/oauth/authorize");
    authorize.searchParams.set("client_id", GITHUB_APP_CLIENT_ID);
    authorize.searchParams.set("redirect_uri", CALLBACK_URL);
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("allow_signup", "false");
    authorize.searchParams.set("scope", "offline_access");
    authorize.searchParams.set("code_challenge", codeChallenge);
    authorize.searchParams.set("code_challenge_method", "S256");
    return json({ authorizeUrl: authorize.toString() }, 200, headers);
  }

  if (body.action === "repositories") {
    const installationId = Number(body.installationId);
    if (!Number.isSafeInteger(installationId) || installationId <= 0) return json({ error: "GitHub 安裝 ID 無效。" }, 400, headers);
    try {
      const { token } = await getConnection(admin, user.id, installationId);
      const response = await githubFetch("https://api.github.com/user/installations/" + installationId + "/repositories?per_page=100", token);
      if (!response.ok) return json({ error: await githubError(response) }, response.status === 401 ? 401 : 502, headers);
      const data = await response.json();
      const repositories = (data.repositories || []).map((repo: any) => ({
        id: repo.id,
        fullName: repo.full_name,
        name: repo.name,
        owner: repo.owner?.login || "",
        private: Boolean(repo.private),
        url: repo.html_url,
        defaultBranch: repo.default_branch || "main",
        permissions: repo.permissions || {}
      }));
      return json({ repositories, totalCount: data.total_count ?? repositories.length }, 200, headers);
    } catch (error) {
      return json({ error: error.message || "讀取 GitHub Repository 清單失敗。" }, 400, headers);
    }
  }

  if (body.action === "disconnect") {
    const installationId = Number(body.installationId);
    if (!Number.isSafeInteger(installationId) || installationId <= 0) return json({ error: "GitHub 安裝 ID 無效。" }, 400, headers);
    const { error } = await admin.from("pca_github_connections")
      .delete().eq("user_id", user.id).eq("installation_id", installationId);
    if (error) return json({ error: "移除 GitHub 連線失敗。" }, 500, headers);
    await admin.from("pca_projects").update({ github_installation_id: null }).eq("user_id", user.id).eq("github_installation_id", installationId);
    return json({ ok: true }, 200, headers);
  }

  return json({ error: "不支援的 GitHub 操作。" }, 400, headers);
});

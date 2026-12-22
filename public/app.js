const $ = (selector) => document.querySelector(selector);
const state = {
  providers: [],
  profiles: [],
  defaultProfileId: null,
  conversations: loadConversations(),
  activeConversationId: null,
  activeController: null,
  sending: false,
  editingProfileId: null,
};

function loadConversations() {
  try {
    const value = JSON.parse(localStorage.getItem("plumecoreai.conversations.v1") || "[]");
    return Array.isArray(value) ? value : [];
  } catch { return []; }
}

function saveConversations() {
  try {
    localStorage.setItem("plumecoreai.conversations.v1", JSON.stringify(state.conversations.slice(0, 50)));
  } catch { toast("瀏覽器儲存空間不足，部分對話可能無法保存。", true); }
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) },
  });
  if (!response.ok) {
    let message = "請求失敗（" + response.status + "）";
    try { message = (await response.json()).error || message; } catch {}
    throw new Error(message);
  }
  return response;
}

async function apiJson(url, options = {}) {
  const response = await api(url, options);
  return response.json();
}

function toast(message, isError = false) {
  const item = document.createElement("div");
  item.className = "toast" + (isError ? " error" : "");
  item.textContent = message;
  $("#toastRegion").append(item);
  setTimeout(() => item.remove(), 4200);
}

function activeProfile() {
  return state.profiles.find(profile => profile.id === state.activeProfileId) || null;
}

function activeConversation() {
  return state.conversations.find(item => item.id === state.activeConversationId) || null;
}

function createConversation() {
  const conversation = {
    id: crypto.randomUUID(),
    title: "新的對話",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    profileId: state.activeProfileId,
    messages: [],
  };
  state.conversations.unshift(conversation);
  state.activeConversationId = conversation.id;
  saveConversations();
  renderConversationList();
  renderChat();
  return conversation;
}

function ensureConversation() {
  return activeConversation() || createConversation();
}

function renderConversationList() {
  const host = $("#conversationList");
  $("#conversationCount").textContent = String(state.conversations.length);
  if (!state.conversations.length) {
    host.innerHTML = '<div class="empty-history">尚無對話紀錄</div>';
    return;
  }
  host.replaceChildren();
  state.conversations.slice(0, 35).forEach(conversation => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "conversation-item" + (conversation.id === state.activeConversationId ? " active" : "");
    button.innerHTML = '<span class="conversation-symbol">▤</span><span class="conversation-title"></span>';
    button.querySelector(".conversation-title").textContent = conversation.title || "新的對話";
    button.addEventListener("click", () => {
      if (state.sending) return toast("請先停止目前的生成，再切換對話。", true);
      state.activeConversationId = conversation.id;
      renderConversationList();
      renderChat();
      $("#pageTitle").textContent = conversation.title || "新的對話";
    });
    host.append(button);
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function renderMarkdown(value) {
  const source = String(value || "");
  const blocks = [];
  let escaped = escapeHtml(source).replace(/\r\n/g, "\n");
  escaped = escaped.replace(/```([\w+-]*)\n([\s\S]*?)```/g, (_, language, code) => {
    const index = blocks.push('<pre><code>' + code.replace(/\n$/, "") + '</code></pre>') - 1;
    return "\u0000BLOCK" + index + "\u0000";
  });
  escaped = escaped
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\n/g, "<br>");
  escaped = escaped.replace(/\u0000BLOCK(\d+)\u0000/g, (_, index) => blocks[Number(index)] || "");
  return escaped;
}

function renderChat() {
  const conversation = activeConversation();
  const hasMessages = Boolean(conversation?.messages?.length);
  $("#welcomeView").hidden = hasMessages;
  $("#messageList").hidden = !hasMessages;
  $("#messageList").replaceChildren();
  if (!hasMessages) return;
  conversation.messages.forEach(message => {
    const row = document.createElement("article");
    row.className = "message-row " + (message.role === "user" ? "user" : "assistant");
    const avatar = message.role === "user" ? "U" : "P";
    const speaker = message.role === "user" ? "你" : "PlumeCoreAI";
    const bubble = document.createElement("div");
    bubble.className = "message-bubble";
    bubble.innerHTML = renderMarkdown(message.content);
    row.innerHTML = '<div class="message-avatar">' + avatar + '</div><div class="message-content"><div class="message-meta"><span>' + speaker + '</span><span>·</span><span>' + (message.role === "user" ? "使用者" : "AI 回覆") + '</span></div></div>';
    row.querySelector(".message-content").append(bubble);
    $("#messageList").append(row);
  });
  scrollToBottom();
}

function scrollToBottom() {
  const area = $("#chatScroll");
  requestAnimationFrame(() => { area.scrollTop = area.scrollHeight; });
}

function renderProfileSelectors() {
  const select = $("#profileSelect");
  const previous = state.activeProfileId;
  select.replaceChildren();
  if (!state.profiles.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "尚未設定 AI 連線";
    select.append(option);
    state.activeProfileId = null;
    $("#modelInput").value = "";
    $("#modelInput").placeholder = "先設定 AI 供應商";
    $("#modelInput").disabled = true;
    $("#refreshModelsButton").disabled = true;
    $("#composerProviderHint").textContent = "尚未選擇模型";
    updateWelcomeStatus();
    return;
  }
  state.profiles.forEach(profile => {
    const option = document.createElement("option");
    option.value = profile.id;
    option.textContent = profile.label + " · " + providerName(profile.provider);
    select.append(option);
  });
  const next = state.profiles.some(profile => profile.id === previous)
    ? previous
    : (state.profiles.some(profile => profile.id === state.defaultProfileId) ? state.defaultProfileId : state.profiles[0].id);
  state.activeProfileId = next;
  select.value = next;
  const profile = activeProfile();
  $("#modelInput").disabled = false;
  $("#modelInput").value = profile?.model || "";
  $("#modelInput").placeholder = "輸入模型 ID";
  $("#refreshModelsButton").disabled = false;
  $("#composerProviderHint").textContent = profile ? providerName(profile.provider) + " / " + (profile.model || "未設定模型") : "";
  updateWelcomeStatus();
}

function providerName(id) {
  return state.providers.find(provider => provider.id === id)?.name || id;
}

function updateWelcomeStatus() {
  const profile = activeProfile();
  const status = $("#welcomeStatus");
  if (profile) {
    status.innerHTML = '<span class="status-dot"></span><span>已選擇：' + escapeHtml(profile.label) + '</span><button id="welcomeSettingsButton" type="button">管理 AI 連線 <span>→</span></button>';
    $("#welcomeSettingsButton").addEventListener("click", openSettings);
  } else {
    status.innerHTML = '<span class="status-dot" style="background:var(--warning)"></span><span>請先設定一組 AI 連線</span><button id="welcomeSettingsButton" type="button">設定 AI 連線 <span>→</span></button>';
    $("#welcomeSettingsButton").addEventListener("click", openSettings);
  }
  $("#sendButton").disabled = state.sending || !profile || !$("#messageInput").value.trim();
}

async function loadInitialData() {
  try {
    const [providerResult, profileResult] = await Promise.all([
      apiJson("/api/providers"),
      apiJson("/api/profiles"),
    ]);
    state.providers = providerResult.providers || [];
    state.profiles = profileResult.profiles || [];
    state.defaultProfileId = profileResult.defaultProfileId || null;
    state.activeProfileId = state.defaultProfileId || state.profiles[0]?.id || null;
    renderProviderOptions();
    renderProfileSelectors();
    renderConversationList();
    renderChat();
    if (!state.profiles.length) setTimeout(openSettings, 450);
  } catch (error) {
    toast("無法連接 PlumeCoreAI 本機服務：" + error.message, true);
  }
}

function renderProviderOptions() {
  const select = $("#providerType");
  select.replaceChildren();
  state.providers.forEach(provider => {
    const option = document.createElement("option");
    option.value = provider.id;
    option.textContent = provider.name;
    select.append(option);
  });
  updateProviderFields();
}

function updateProviderFields() {
  const provider = state.providers.find(item => item.id === $("#providerType").value);
  if (!provider) return;
  if (!state.editingProfileId) {
    $("#baseUrl").value = provider.baseUrl;
    $("#profileLabel").value = provider.name;
    $("#apiKey").value = "";
  }
  $("#baseUrl").readOnly = provider.id !== "custom";
  $("#apiKey").disabled = !provider.requiresKey;
  $("#apiKeyOptional").textContent = provider.requiresKey ? (state.editingProfileId ? "留空以保留現有金鑰" : "必要") : "不需要";
  $("#apiKeyHelp").textContent = provider.requiresKey
    ? "金鑰會由本機 Node.js 服務加密保存。編輯時留空代表保留舊金鑰。"
    : "Ollama 本機服務不需要 API Key。";
  $("#providerHelp").textContent = provider.help + (provider.id === "custom" ? " 請輸入完整 HTTPS Base URL。" : "");
  $("#fetchModelsButton").disabled = !state.editingProfileId;
}

function openSettings() {
  renderSavedProfiles();
  clearProfileForm();
  if (!$("#settingsDialog").open) $("#settingsDialog").showModal();
}

function closeSettings() {
  if ($("#settingsDialog").open) $("#settingsDialog").close();
}

function clearProfileForm() {
  state.editingProfileId = null;
  $("#editingProfileId").value = "";
  $("#editorTitle").textContent = "新增 AI 連線";
  $("#providerType").disabled = false;
  $("#providerType").value = state.providers[0]?.id || "";
  $("#profileLabel").value = state.providers[0]?.name || "";
  $("#baseUrl").value = state.providers[0]?.baseUrl || "";
  $("#modelName").value = "";
  $("#apiKey").value = "";
  $("#modelChoices").hidden = true;
  $("#formError").hidden = true;
  $("#saveProfileButton").textContent = "儲存連線";
  updateProviderFields();
}

function renderSavedProfiles() {
  const host = $("#savedProfileList");
  $("#savedProfileCount").textContent = String(state.profiles.length);
  if (!state.profiles.length) {
    host.innerHTML = '<div class="settings-empty">尚未新增 AI 連線。<br>先選擇服務供應商，再填入 API Key 和模型 ID。</div>';
    return;
  }
  host.replaceChildren();
  state.profiles.forEach(profile => {
    const card = document.createElement("div");
    card.className = "saved-profile" + (profile.id === state.defaultProfileId ? " is-default" : "");
    const top = document.createElement("div");
    top.className = "saved-profile-top";
    const copy = document.createElement("div");
    copy.innerHTML = '<div class="saved-profile-name"></div><div class="saved-profile-provider"></div>';
    copy.querySelector(".saved-profile-name").textContent = profile.label;
    copy.querySelector(".saved-profile-provider").textContent = providerName(profile.provider) + (profile.hasKey ? " · API Key 已保存" : " · 本機連線");
    const pill = document.createElement("span");
    pill.className = "profile-pill" + (profile.id === state.defaultProfileId ? " default" : "");
    pill.textContent = profile.id === state.defaultProfileId ? "預設" : "已保存";
    top.append(copy, pill);
    const model = document.createElement("div");
    model.className = "saved-profile-model";
    model.textContent = profile.model;
    const actions = document.createElement("div");
    actions.className = "saved-profile-actions";
    actions.append(
      miniButton("編輯", () => editProfile(profile.id)),
      miniButton("測試", () => testProfile(profile.id)),
      miniButton("設為預設", () => makeDefault(profile.id)),
      miniButton("刪除", () => removeProfile(profile.id), true),
    );
    card.append(top, model, actions);
    host.append(card);
  });
}

function miniButton(label, action, danger = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mini-button" + (danger ? " danger" : "");
  button.textContent = label;
  button.addEventListener("click", action);
  return button;
}

function editProfile(id) {
  const profile = state.profiles.find(item => item.id === id);
  if (!profile) return;
  state.editingProfileId = id;
  $("#editingProfileId").value = id;
  $("#editorTitle").textContent = "編輯 AI 連線";
  $("#providerType").value = profile.provider;
  $("#providerType").disabled = true;
  $("#profileLabel").value = profile.label;
  $("#baseUrl").value = profile.baseUrl;
  $("#modelName").value = profile.model;
  $("#apiKey").value = "";
  $("#formError").hidden = true;
  $("#modelChoices").hidden = true;
  $("#saveProfileButton").textContent = "更新連線";
  updateProviderFields();
  $("#fetchModelsButton").disabled = false;
  $("#apiKey").placeholder = profile.hasKey ? "已保存金鑰；留空即可保留" : "貼上 API Key";
}

async function makeDefault(id) {
  try {
    await apiJson("/api/profiles/default", { method: "POST", body: JSON.stringify({ id }) });
    state.defaultProfileId = id;
    state.activeProfileId = id;
    renderProfileSelectors();
    renderSavedProfiles();
    toast("已更新預設 AI 連線。");
  } catch (error) { toast(error.message, true); }
}

async function removeProfile(id) {
  const profile = state.profiles.find(item => item.id === id);
  if (!profile || !confirm("確定刪除「" + profile.label + "」這組連線？")) return;
  try {
    const result = await apiJson("/api/profiles/" + encodeURIComponent(id), { method: "DELETE" });
    state.profiles = result.profiles || [];
    state.defaultProfileId = result.defaultProfileId || null;
    if (state.activeProfileId === id) state.activeProfileId = state.defaultProfileId || state.profiles[0]?.id || null;
    renderProfileSelectors();
    renderSavedProfiles();
    clearProfileForm();
    toast("連線已刪除。");
  } catch (error) { toast(error.message, true); }
}

async function testProfile(id) {
  try {
    toast("正在測試供應商連線…");
    const result = await apiJson("/api/profiles/" + encodeURIComponent(id) + "/test", { method: "POST", body: "{}" });
    toast("連線成功，取得 " + result.modelCount + " 個模型。" + (result.sample.length ? " 例如：" + result.sample.slice(0, 2).join("、") : ""));
  } catch (error) { toast("連線測試失敗：" + error.message, true); }
}

async function fetchModels() {
  if (!state.editingProfileId) {
    $("#formError").textContent = "請先儲存這組連線，再取得模型清單。";
    $("#formError").hidden = false;
    return;
  }
  const button = $("#fetchModelsButton");
  button.disabled = true;
  button.textContent = "讀取中…";
  try {
    const result = await apiJson("/api/profiles/" + encodeURIComponent(state.editingProfileId) + "/models", { method: "POST", body: "{}" });
    const host = $("#modelChoices");
    host.replaceChildren();
    if (!result.models.length) {
      toast("供應商沒有回傳可用模型，請手動輸入模型 ID。");
      host.hidden = true;
    } else {
      result.models.slice(0, 100).forEach(model => {
        const choice = document.createElement("button");
        choice.type = "button";
        choice.className = "model-choice";
        choice.textContent = model;
        choice.addEventListener("click", () => { $("#modelName").value = model; });
        host.append(choice);
      });
      host.hidden = false;
      toast("已取得 " + result.models.length + " 個模型。點擊模型名稱即可選擇。");
    }
  } catch (error) {
    $("#formError").textContent = error.message;
    $("#formError").hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = "取得清單";
  }
}

async function saveProfile(event) {
  event.preventDefault();
  $("#formError").hidden = true;
  const input = {
    provider: $("#providerType").value,
    label: $("#profileLabel").value.trim(),
    baseUrl: $("#baseUrl").value.trim(),
    model: $("#modelName").value.trim(),
    apiKey: $("#apiKey").value,
  };
  const id = state.editingProfileId;
  try {
    const result = await apiJson(id ? "/api/profiles/" + encodeURIComponent(id) : "/api/profiles", {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(input),
    });
    const saved = result.profile;
    const index = state.profiles.findIndex(item => item.id === saved.id);
    if (index >= 0) state.profiles[index] = saved;
    else state.profiles.push(saved);
    state.defaultProfileId = result.defaultProfileId || state.defaultProfileId || saved.id;
    state.activeProfileId = saved.id;
    renderProfileSelectors();
    renderSavedProfiles();
    $("#apiKey").value = "";
    state.editingProfileId = saved.id;
    $("#editingProfileId").value = saved.id;
    $("#editorTitle").textContent = "已保存 · " + saved.label;
    $("#providerType").disabled = true;
    $("#saveProfileButton").textContent = "更新連線";
    $("#fetchModelsButton").disabled = false;
    $("#apiKey").placeholder = "已保存金鑰；留空即可保留";
    updateProviderFields();
    toast("AI 連線已安全保存。");
  } catch (error) {
    $("#formError").textContent = error.message;
    $("#formError").hidden = false;
  }
}

function createNewChat() {
  if (state.sending) {
    state.activeController?.abort();
    state.sending = false;
  }
  state.activeConversationId = null;
  createConversation();
  $("#pageTitle").textContent = "新的對話";
  $("#messageInput").value = "";
  updateSendButton();
  $("#messageInput").focus();
}

function updateSendButton() {
  const ready = Boolean(activeProfile());
  $("#sendButton").disabled = state.sending || !ready || !$("#messageInput").value.trim();
  $("#composerProviderHint").textContent = activeProfile()
    ? providerName(activeProfile().provider) + " / " + ($("#modelInput").value.trim() || activeProfile().model)
    : "尚未選擇模型";
}

function addMessage(role, content) {
  const conversation = ensureConversation();
  const message = { role, content, createdAt: new Date().toISOString() };
  conversation.messages.push(message);
  conversation.updatedAt = message.createdAt;
  if (role === "user" && conversation.title === "新的對話") {
    conversation.title = content.trim().replace(/\s+/g, " ").slice(0, 30) || "新的對話";
    $("#pageTitle").textContent = conversation.title;
  }
  saveConversations();
  renderConversationList();
  renderChat();
  return message;
}

function updateLastAssistantMessage(content) {
  const conversation = activeConversation();
  if (!conversation) return;
  const last = [...conversation.messages].reverse().find(item => item.role === "assistant");
  if (last) {
    last.content = content;
    conversation.updatedAt = new Date().toISOString();
    saveConversations();
    renderChat();
  }
}

async function sendMessage(event) {
  event?.preventDefault();
  const text = $("#messageInput").value.trim();
  const profile = activeProfile();
  const model = $("#modelInput").value.trim() || profile?.model;
  if (!text || state.sending) return;
  if (!profile) {
    openSettings();
    toast("請先新增一組 AI 連線。", true);
    return;
  }
  if (!model) {
    toast("請先設定模型 ID。", true);
    $("#modelInput").focus();
    return;
  }

  const conversation = ensureConversation();
  addMessage("user", text);
  $("#messageInput").value = "";
  resizeComposer();
  updateSendButton();

  const assistantMessage = addMessage("assistant", "");
  state.sending = true;
  state.activeController = new AbortController();
  $("#stopButton").hidden = false;
  $("#sendButton").disabled = true;
  updateWelcomeStatus();

  try {
    const messages = [
      { role: "system", content: "你是 PlumeCoreAI，使用繁體中文回答使用者。回答清楚、直接；若資訊不足，說明限制，不要虛構已執行的電腦操作。" },
      ...conversation.messages.filter(item => item.content && item.content.trim()).slice(-30).map(item => ({ role: item.role, content: item.content })),
    ];
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profileId: profile.id, model, messages }),
      signal: state.activeController.signal,
    });
    if (!response.ok) {
      let detail = "AI 請求失敗（" + response.status + "）";
      try { detail = (await response.json()).error || detail; } catch {}
      throw new Error(detail);
    }
    let accumulated = "";
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let boundary;
      while ((boundary = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const eventName = block.split("\n").find(line => line.startsWith("event:"))?.slice(6).trim();
        const data = block.split("\n").filter(line => line.startsWith("data:")).map(line => line.slice(5).trim()).join("\n");
        if (!data) continue;
        if (eventName === "error") {
          let error = "AI 生成失敗。";
          try { error = JSON.parse(data).error || error; } catch {}
          throw new Error(error);
        }
        if (data === "[DONE]") continue;
        try {
          const packet = JSON.parse(data);
          if (packet.text) {
            accumulated += packet.text;
            assistantMessage.content = accumulated;
            renderChat();
          }
        } catch {}
      }
    }
    if (!accumulated) assistantMessage.content = "（模型沒有回傳文字內容。）";
    saveConversations();
  } catch (error) {
    if (error.name === "AbortError") {
      if (!assistantMessage.content) assistantMessage.content = "（已停止生成。）";
    } else {
      assistantMessage.content = (assistantMessage.content ? assistantMessage.content + "\n\n" : "") + "連線錯誤：" + error.message;
      toast(error.message, true);
    }
    saveConversations();
  } finally {
    state.sending = false;
    state.activeController = null;
    $("#stopButton").hidden = true;
    renderChat();
    updateWelcomeStatus();
    updateSendButton();
    $("#messageInput").focus();
  }
}

function resizeComposer() {
  const input = $("#messageInput");
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 180) + "px";
}

function stopGeneration() {
  state.activeController?.abort();
}

async function refreshTopModels() {
  const profile = activeProfile();
  if (!profile) return openSettings();
  const button = $("#refreshModelsButton");
  button.textContent = "…";
  button.disabled = true;
  try {
    const result = await apiJson("/api/profiles/" + encodeURIComponent(profile.id) + "/models", { method: "POST", body: "{}" });
    if (!result.models.length) return toast("沒有取得模型清單；你仍可在模型 ID 欄位手動輸入。", true);
    const selected = result.models.find(model => model === $("#modelInput").value.trim()) || result.models[0];
    $("#modelInput").value = selected;
    toast("已載入 " + result.models.length + " 個模型，目前選擇 " + selected);
    await persistSelectedModel(profile, selected);
  } catch (error) { toast("取得模型清單失敗：" + error.message, true); }
  finally { button.textContent = "↻"; button.disabled = false; updateSendButton(); }
}

async function persistSelectedModel(profile, model) {
  if (!profile || profile.model === model) return;
  try {
    const result = await apiJson("/api/profiles/" + encodeURIComponent(profile.id), {
      method: "PUT",
      body: JSON.stringify({ provider: profile.provider, label: profile.label, baseUrl: profile.baseUrl, model, apiKey: "" }),
    });
    const index = state.profiles.findIndex(item => item.id === profile.id);
    if (index >= 0) state.profiles[index] = result.profile;
  } catch (error) { toast("模型已在本次對話切換，但未能保存預設模型：" + error.message, true); }
}

function bindEvents() {
  $("#newChatButton").addEventListener("click", createNewChat);
  $("#settingsButton").addEventListener("click", openSettings);
  $("#topSettingsButton").addEventListener("click", openSettings);
  $("#welcomeSettingsButton").addEventListener("click", openSettings);
  $("#closeSettingsButton").addEventListener("click", closeSettings);
  $("#settingsDialog").addEventListener("click", event => {
    if (event.target === $("#settingsDialog")) closeSettings();
  });
  $("#providerType").addEventListener("change", updateProviderFields);
  $("#profileForm").addEventListener("submit", saveProfile);
  $("#resetProfileFormButton").addEventListener("click", clearProfileForm);
  $("#fetchModelsButton").addEventListener("click", fetchModels);
  $("#profileSelect").addEventListener("change", async event => {
    state.activeProfileId = event.target.value || null;
    const profile = activeProfile();
    $("#modelInput").value = profile?.model || "";
    if (profile) {
      try { await apiJson("/api/profiles/default", { method: "POST", body: JSON.stringify({ id: profile.id }) }); state.defaultProfileId = profile.id; }
      catch {}
    }
    updateWelcomeStatus();
    updateSendButton();
  });
  $("#modelInput").addEventListener("change", async () => {
    const profile = activeProfile();
    const model = $("#modelInput").value.trim();
    if (profile && model) await persistSelectedModel(profile, model);
    updateSendButton();
  });
  $("#refreshModelsButton").addEventListener("click", refreshTopModels);
  $("#chatForm").addEventListener("submit", sendMessage);
  $("#messageInput").addEventListener("input", () => { resizeComposer(); updateSendButton(); });
  $("#messageInput").addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      sendMessage(event);
    }
  });
  $("#stopButton").addEventListener("click", stopGeneration);
  document.querySelectorAll("[data-prompt]").forEach(button => button.addEventListener("click", () => {
    $("#messageInput").value = button.dataset.prompt || "";
    resizeComposer();
    updateSendButton();
    $("#messageInput").focus();
  }));
  document.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      createNewChat();
    }
    if (event.key === "Escape" && $("#settingsDialog").open) closeSettings();
  });
}

async function init() {
  bindEvents();
  renderConversationList();
  renderChat();
  updateSendButton();
  await loadInitialData();
  if (state.conversations.length) {
    state.activeConversationId = state.conversations[0].id;
    renderConversationList();
    renderChat();
    $("#pageTitle").textContent = state.conversations[0].title || "對話";
  }
}

init();

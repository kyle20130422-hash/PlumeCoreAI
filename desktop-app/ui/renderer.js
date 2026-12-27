const $ = selector => document.querySelector(selector);
const state = { conversations: [], conversation: null, memories: [], models: [], settings: {}, pendingImage: "", busy: false };
let toastTimer;

function showToast(message, error = false) {
  const node = $("#toast");
  node.textContent = message;
  node.className = "toast" + (error ? " error" : "");
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, 4500);
}

function setActivity(text, visible = true) {
  $("#agentActivity").hidden = !visible;
  $("#activityText").textContent = text;
}

function formatSize(bytes) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
  return (bytes / 1024 / 1024).toFixed(1) + " MB";
}

function renderWorkspace() {
  const fullPath = state.settings.workspacePath || "";
  const folderName = fullPath.split(/[\\\\/]/).filter(Boolean).pop() || fullPath || "尚未選擇";
  $("#workspaceTitle").textContent = folderName;
  $("#workspaceTitle").title = fullPath || "尚未選擇專案工作區";
  $("#workspacePath").textContent = fullPath || "尚未選擇";
}

function renderModels() {
  const selects = [$("#modelSelect"), $("#settingsModel")];
  selects.forEach(select => {
    const previous = select.value || state.settings.model;
    select.replaceChildren();
    if (!state.models.length) {
      select.append(new Option("找不到本機模型", ""));
      return;
    }
    state.models.forEach(model => {
      const option = new Option(model.name + (model.size ? " · " + formatSize(model.size) : ""), model.name);
      select.append(option);
    });
    select.value = state.models.some(model => model.name === previous) ? previous : state.models[0].name;
  });
  state.settings.model = $("#modelSelect").value || state.models[0]?.name || "";
  $("#ollamaDot").classList.toggle("online", state.models.length > 0);
  $("#ollamaStatus").textContent = state.models.length ? "Ollama 已連線 · " + state.models.length + " 個模型" : "Ollama 未連線";
}

async function refreshModels() {
  $("#ollamaStatus").textContent = "正在偵測 Ollama…";
  try {
    state.models = await window.plume.listModels();
    renderModels();
    if (!state.models.length) showToast("Ollama 已連線，但尚未下載模型。", true);
  } catch (error) {
    state.models = [];
    renderModels();
    $("#ollamaStatus").textContent = "Ollama 未連線";
    showToast(error.message || "無法讀取本機模型。", true);
  }
}

function renderConversationList() {
  const host = $("#conversationList");
  host.replaceChildren();
  state.conversations.forEach(item => {
    const button = document.createElement("button");
    button.className = "conversation-item" + (state.conversation?.id === item.id ? " active" : "");
    button.textContent = item.title || "新的對話";
    button.title = item.title || "新的對話";
    button.addEventListener("click", () => openConversation(item.id));
    host.append(button);
  });
}

function renderMessages() {
  const host = $("#messageList");
  host.replaceChildren();
  const messages = state.conversation?.messages || [];
  $("#welcome").hidden = messages.length > 0;
  messages.forEach(message => {
    const row = document.createElement("article");
    row.className = "message " + message.role;
    const avatar = document.createElement("div");
    avatar.className = "message-avatar";
    avatar.textContent = message.role === "assistant" ? "P" : "你";
    const body = document.createElement("div");
    body.className = "message-content";
    const heading = document.createElement("div");
    heading.className = "message-heading";
    heading.textContent = message.role === "assistant" ? "PlumeCoreAI" : "你";
    const content = document.createElement("div");
    content.className = "message-text";
    content.textContent = message.content || (message.image ? "請分析這張桌面截圖。" : "");
    body.append(heading, content);
    if (message.image) {
      const image = document.createElement("img");
      image.className = "message-image";
      image.src = message.image;
      image.alt = "使用者附加的桌面截圖";
      body.append(image);
    }
    row.append(avatar, body);
    host.append(row);
  });
  $("#chatTitle").textContent = state.conversation?.title || "新的對話";
  host.scrollTop = host.scrollHeight;
  renderConversationList();
}

async function refreshConversationList() {
  const fresh = await window.plume.getState();
  state.conversations = fresh.conversations || [];
  state.memories = fresh.memories || [];
  $("#memoryCount").textContent = String(state.memories.length);
  renderConversationList();
}

async function openConversation(id) {
  const conversation = await window.plume.getConversation(id);
  if (!conversation) return;
  state.conversation = conversation;
  state.pendingImage = "";
  $("#imageAttachment").hidden = true;
  renderMessages();
}

async function newConversation() {
  const conversation = await window.plume.createConversation();
  state.conversation = conversation;
  state.conversations.unshift({ id: conversation.id, title: conversation.title, updatedAt: conversation.updatedAt });
  state.pendingImage = "";
  $("#imageAttachment").hidden = true;
  renderMessages();
  $("#prompt").focus();
}

async function saveCurrentConversation() {
  if (!state.conversation) return;
  await window.plume.saveConversation(state.conversation);
  await refreshConversationList();
}

async function sendPrompt(event) {
  event.preventDefault();
  const text = $("#prompt").value.trim();
  if (state.busy || (!text && !state.pendingImage)) return;
  if (!state.conversation) await newConversation();
  state.busy = true;
  $("#sendButton").disabled = true;
  $("#prompt").disabled = true;
  $("#captureScreen").disabled = true;
  setActivity("正在呼叫本機 Ollama…");
  const image = state.pendingImage;
  $("#prompt").value = "";
  state.pendingImage = "";
  $("#imageAttachment").hidden = true;
  try {
    const result = await window.plume.sendMessage({ conversationId: state.conversation.id, text, image });
    state.conversation = result.conversation;
    renderMessages();
    await refreshConversationList();
  } catch (error) {
    showToast(error.message || "本機模型回應失敗。", true);
    const updated = await window.plume.getConversation(state.conversation.id);
    if (updated) state.conversation = updated;
    renderMessages();
    await refreshConversationList();
  } finally {
    state.busy = false;
    $("#sendButton").disabled = false;
    $("#prompt").disabled = false;
    $("#captureScreen").disabled = false;
    setActivity("", false);
    $("#prompt").focus();
  }
}

async function captureScreen() {
  try {
    $("#captureScreen").disabled = true;
    const capture = await window.plume.captureScreen();
    state.pendingImage = capture.dataUrl;
    $("#attachedImage").src = capture.dataUrl;
    $("#imageAttachment").hidden = false;
    showToast("已附加桌面截圖。送出訊息後會交給本機模型分析。");
  } catch (error) {
    showToast(error.message || "無法截取桌面畫面。", true);
  } finally {
    $("#captureScreen").disabled = false;
  }
}

async function openSettings() {
  $("#ollamaUrl").value = state.settings.ollamaUrl || "http://127.0.0.1:11434";
  $("#allowComputerControl").checked = state.settings.allowComputerControl !== false;
  renderWorkspace();
  $("#settingsStatus").textContent = "";
  renderModels();
  $("#settingsDialog").showModal();
}

async function testOllama() {
  try {
    await window.plume.updateSettings({ ollamaUrl: $("#ollamaUrl").value.trim() });
    state.models = await window.plume.listModels();
    renderModels();
    $("#settingsStatus").textContent = state.models.length ? "已連線，找到 " + state.models.length + " 個模型。" : "已連線，但沒有安裝模型。";
  } catch (error) {
    $("#settingsStatus").textContent = error.message || "連線失敗。";
  }
}

async function testToolCalling() {
  const model = $("#settingsModel").value || state.settings.model;
  if (!model) {
    $("#toolCallingStatus").textContent = "請先選擇一個模型。";
    return;
  }
  $("#toolCallingStatus").textContent = "正在測試模型是否會呼叫工具…";
  $("#testToolCalling").disabled = true;
  try {
    const result = await window.plume.testModelTools(model);
    $("#toolCallingStatus").textContent = result.supported
      ? "測試通過：" + result.model + " 能呼叫工具，可用於專案檔案操作。"
      : "測試未通過：" + result.model + " 這次沒有呼叫測試工具，無法保證能建立或修改檔案。請更換支援工具呼叫的模型後再測試。";
  } catch (error) {
    $("#toolCallingStatus").textContent = error.message || "模型工具呼叫測試失敗。";
  } finally {
    $("#testToolCalling").disabled = false;
  }
}

async function saveSettings() {
  try {
    state.settings = await window.plume.updateSettings({
      ollamaUrl: $("#ollamaUrl").value.trim(),
      model: $("#settingsModel").value,
      allowComputerControl: $("#allowComputerControl").checked
    });
    $("#settingsDialog").close();
    renderModels();
    showToast("設定已保存。");
  } catch (error) {
    $("#saveSettingsStatus").textContent = error.message || "設定儲存失敗。";
  }
}

async function chooseWorkspace() {
  const selected = await window.plume.chooseWorkspace();
  if (selected) {
    state.settings.workspacePath = selected;
    renderWorkspace();
    showToast("專案工作區已更新：" + selected);
  }
}

async function renderMemory() {
  const fresh = await window.plume.getState();
  state.memories = fresh.memories || [];
  $("#memoryCount").textContent = String(state.memories.length);
  const host = $("#memoryList");
  host.replaceChildren();
  if (!state.memories.length) {
    const empty = document.createElement("div");
    empty.className = "empty-memory";
    empty.textContent = "目前沒有保存的長期記憶。你可以手動新增，或在對話中明確要求 PlumeCoreAI 記住某件事。";
    host.append(empty);
  }
  state.memories.forEach(item => {
    const row = document.createElement("article");
    row.className = "memory-item";
    const content = document.createElement("p");
    content.textContent = item.content;
    const meta = document.createElement("small");
    meta.textContent = item.source === "assistant" ? "由 AI 提議並經你同意保存" : "由你新增";
    const remove = document.createElement("button");
    remove.textContent = "刪除";
    remove.addEventListener("click", async () => {
      await window.plume.deleteMemory(item.id);
      await renderMemory();
    });
    row.append(content, meta, remove);
    host.append(row);
  });
}

async function addMemory() {
  const content = $("#memoryInput").value.trim();
  if (!content) return;
  await window.plume.addMemory(content);
  $("#memoryInput").value = "";
  await renderMemory();
  showToast("已保存長期記憶。");
}

function bind() {
  $("#newChat").addEventListener("click", newConversation);
  $("#refreshChats").addEventListener("click", refreshConversationList);
  $("#navMemory").addEventListener("click", async () => { await renderMemory(); $("#memoryDialog").showModal(); });
  $("#navChats").addEventListener("click", () => { $("#prompt").focus(); });
  $("#openSettings").addEventListener("click", openSettings);
  $("#settingsShortcut").addEventListener("click", openSettings);
  $("#refreshModels").addEventListener("click", refreshModels);
  $("#modelSelect").addEventListener("change", async event => {
    state.settings = await window.plume.updateSettings({ model: event.target.value });
  });
  $("#composer").addEventListener("submit", sendPrompt);
  $("#prompt").addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); $("#composer").requestSubmit(); }
  });
  $("#captureScreen").addEventListener("click", captureScreen);
  $("#removeImage").addEventListener("click", () => { state.pendingImage = ""; $("#imageAttachment").hidden = true; });
  $("#testOllama").addEventListener("click", testOllama);
  $("#testToolCalling").addEventListener("click", testToolCalling);
  $("#saveSettings").addEventListener("click", saveSettings);
  $("#chooseWorkspace").addEventListener("click", chooseWorkspace);
  $("#chooseWorkspaceTop").addEventListener("click", chooseWorkspace);
  $("#openDataFolder").addEventListener("click", () => window.plume.openDataFolder());
  $("#openDataFolderFromSettings").addEventListener("click", () => window.plume.openDataFolder());
  $("#openMemoryFromSettings").addEventListener("click", async () => { $("#settingsDialog").close(); await renderMemory(); $("#memoryDialog").showModal(); });
  $("#addMemory").addEventListener("click", addMemory);
  document.querySelectorAll("[data-prompt]").forEach(button => button.addEventListener("click", () => { $("#prompt").value = button.dataset.prompt || ""; $("#prompt").focus(); }));
  window.plume.onAgentEvent(event => {
    if (event.type === "thinking") setActivity(event.text);
    else if (event.type === "tool") {
      const labels = {
        project_tree: "正在分析專案結構…",
        file_list: "正在列出專案檔案…",
        file_read: "正在讀取專案檔案…",
        file_write: "正在請求建立或覆寫檔案…",
        file_edit: "正在請求修改專案檔案…",
        project_run_command: "正在請求執行專案命令…",
        computer_capture_screen: "正在請求桌面截圖授權…",
        computer_open_app: "正在請求開啟應用程式授權…",
        computer_click: "正在請求滑鼠點擊授權…",
        computer_type_text: "正在請求輸入文字授權…",
        computer_keypress: "正在請求鍵盤操作授權…",
        memory_save: "正在請求保存長期記憶…",
        memory_search: "正在搜尋長期記憶…"
      };
      const pathHint = event.args?.path ? " · " + event.args.path : "";
      const commandHint = event.args?.program ? " · " + [event.args.program, ...(event.args.args || [])].join(" ") : "";
      setActivity((labels[event.name] || "正在執行專案工具…") + pathHint + commandHint);
    } else if (event.type === "file-change") {
      const action = event.action === "created" ? "已建立" : "已修改";
      showToast(action + "專案檔案：" + event.path);
    } else if (event.type === "assistant-progress") setActivity("正在整理工具結果…");
  });
}

async function boot() {
  bind();
  const data = await window.plume.getState();
  state.settings = data.settings || {};
  state.conversations = data.conversations || [];
  state.memories = data.memories || [];
  state.models = data.models || [];
  $("#versionLabel").textContent = "桌面版 " + (data.version || "0.2.0");
  $("#memoryCount").textContent = String(state.memories.length);
  renderModels();
  renderWorkspace();
  renderConversationList();
  if (state.conversations.length) await openConversation(state.conversations[0].id);
  else await newConversation();
  if (!state.models.length) await refreshModels();
}
boot().catch(error => showToast(error.message || "PlumeCoreAI 啟動失敗。", true));

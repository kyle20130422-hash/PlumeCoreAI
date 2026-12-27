const $ = selector => document.querySelector(selector);
const state = { conversations: [], conversation: null, memories: [], models: [], settings: {}, pendingImage: "", busy: false, review: { pending: [], history: [] }, browserPath: ".", browserSelection: "" };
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

function browserParentPath(currentPath) {
  const normalized = String(currentPath || ".").replace(/\\/g, "/").replace(/\/$/, "");
  if (!normalized || normalized === ".") return ".";
  const index = normalized.lastIndexOf("/");
  return index < 0 ? "." : normalized.slice(0, index) || ".";
}

function renderFileBrowserBreadcrumbs(currentPath) {
  const host = $("#fileBrowserBreadcrumbs");
  host.replaceChildren();
  const root = document.createElement("button");
  root.type = "button";
  root.textContent = "工作區";
  root.addEventListener("click", () => loadWorkspaceFolder("."));
  host.append(root);
  const parts = String(currentPath || ".").replace(/\\/g, "/").split("/").filter(x => x && x !== ".");
  let accumulated = "";
  parts.forEach(part => {
    const separator = document.createElement("span");
    separator.textContent = "/";
    separator.className = "breadcrumb-separator";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = part;
    accumulated = accumulated ? accumulated + "/" + part : part;
    const target = accumulated;
    button.addEventListener("click", () => loadWorkspaceFolder(target));
    host.append(separator, button);
  });
  $("#fileBrowserUp").disabled = !parts.length;
}

function renderFileBrowserItems(items) {
  const host = $("#fileBrowserItems");
  host.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "browser-empty";
    empty.textContent = "這個資料夾是空的。";
    host.append(empty);
    return;
  }
  items.forEach(item => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "browser-entry" + (item.type === "directory" ? " folder" : " file") +
      (state.browserSelection === item.path ? " selected" : "");
    if (item.type === "symlink" || item.type === "other") {
      button.disabled = true;
      button.title = item.type === "symlink" ? "為安全起見，不在檔案瀏覽器中開啟符號連結。" : "不支援的檔案類型。";
    }
    const glyph = document.createElement("span");
    glyph.className = "browser-entry-icon";
    const extension = item.name.split(".").pop().toLowerCase();
    const imageExts = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "svg"];
    const videoExts = ["webm", "mp4", "m4v", "mov", "ogv"];
    const audioExts = ["mp3", "wav", "ogg", "m4a", "flac", "aac"];
    glyph.textContent = item.type === "directory" ? "▸" : imageExts.includes(extension) ? "▧" : videoExts.includes(extension) ? "▶" : audioExts.includes(extension) ? "♫" : item.type === "file" ? "▤" : item.type === "symlink" ? "↗" : "·";
    const main = document.createElement("span");
    main.className = "browser-entry-main";
    const name = document.createElement("strong");
    name.textContent = item.name;
    const detail = document.createElement("small");
    detail.textContent = item.type === "directory" ? "資料夾" : item.size === null ? (item.type === "symlink" ? "符號連結" : "不支援") : formatSize(item.size);
    main.append(name, detail);
    button.append(glyph, main);
    if (item.pendingAction) {
      const pending = document.createElement("span");
      pending.className = "browser-pending-tag";
      pending.textContent = item.pendingAction === "deleted" ? "待刪除" : "待修改";
      button.append(pending);
    }
    button.addEventListener("click", async () => {
      if (item.type === "directory") {
        await loadWorkspaceFolder(item.path);
      } else if (item.type === "file") {
        state.browserSelection = item.path;
        renderFileBrowserItems(items);
        await previewWorkspaceFile(item);
      }
    });
    host.append(button);
  });
}

async function loadWorkspaceFolder(requestedPath) {
  $("#fileBrowserStatus").textContent = "正在讀取…";
  $("#fileBrowserItems").replaceChildren();
  try {
    const listing = await window.plume.listWorkspaceDirectory(requestedPath || ".");
    state.browserPath = listing.path || ".";
    $("#fileBrowserRoot").textContent = listing.workspaceRoot || state.settings.workspacePath || "";
    renderFileBrowserBreadcrumbs(state.browserPath);
    renderFileBrowserItems(listing.items || []);
    $("#fileBrowserStatus").textContent = listing.truncated
      ? "顯示前 250 個項目（共 " + listing.total + " 個）"
      : (listing.total || 0) + " 個項目";
    if (state.browserSelection && !listing.items.some(item => item.path === state.browserSelection)) {
      state.browserSelection = "";
      resetFilePreviewMedia();
      $("#filePreviewTitle").textContent = "選取檔案以預覽";
      $("#filePreviewMeta").textContent = "支援 UTF-8 文字檔、圖片、影片與音訊";
      $("#filePreviewContent").textContent = "從左側選取檔案，這裡會顯示目前磁碟中的內容。";
      $("#filePreviewContent").hidden = false;
      $("#filePreviewNotice").hidden = true;
    }
  } catch (error) {
    $("#fileBrowserStatus").textContent = "讀取失敗";
    showToast(error.message || "無法讀取專案資料夾。", true);
  }
}

function resetFilePreviewMedia() {
  $("#filePreviewMedia").hidden = true;
  $("#filePreviewImage").hidden = true;
  $("#filePreviewImage").removeAttribute("src");
  $("#filePreviewVideo").pause();
  $("#filePreviewVideo").hidden = true;
  $("#filePreviewVideo").removeAttribute("src");
  $("#filePreviewVideo").load();
  $("#filePreviewAudio").pause();
  $("#filePreviewAudio").hidden = true;
  $("#filePreviewAudio").removeAttribute("src");
  $("#filePreviewAudio").load();
  $("#filePreviewContent").hidden = true;
}

async function previewWorkspaceFile(item) {
  $("#filePreviewTitle").textContent = item.path;
  $("#filePreviewMeta").textContent = "正在讀取檔案…";
  $("#filePreviewNotice").hidden = true;
  resetFilePreviewMedia();
  try {
    const file = await window.plume.readWorkspaceFile(item.path);
    $("#filePreviewMeta").textContent = formatSize(file.bytes) + (file.truncated ? " · 內容已截斷" : "");
    if (file.kind === "image") {
      $("#filePreviewMedia").hidden = false;
      $("#filePreviewImage").src = file.dataUrl;
      $("#filePreviewImage").hidden = false;
    } else if (file.kind === "video") {
      $("#filePreviewMedia").hidden = false;
      $("#filePreviewVideo").src = file.dataUrl;
      $("#filePreviewVideo").hidden = false;
      $("#filePreviewVideo").load();
    } else if (file.kind === "audio") {
      $("#filePreviewMedia").hidden = false;
      $("#filePreviewAudio").src = file.dataUrl;
      $("#filePreviewAudio").hidden = false;
      $("#filePreviewAudio").load();
    } else {
      $("#filePreviewContent").textContent = file.content || "";
      $("#filePreviewContent").hidden = false;
    }
    if (file.pendingMessage) {
      $("#filePreviewNotice").textContent = file.pendingMessage;
      $("#filePreviewNotice").hidden = false;
    }
    if (file.truncated) {
      $("#filePreviewNotice").textContent = (file.pendingMessage ? file.pendingMessage + " " : "") + "檔案超過預覽字元上限，目前只顯示前 100,000 個字元。";
      $("#filePreviewNotice").hidden = false;
    }
  } catch (error) {
    $("#filePreviewMeta").textContent = "無法預覽";
    $("#filePreviewContent").textContent = error.message || "讀取檔案失敗。";
    $("#filePreviewContent").hidden = false;
  }
}

async function openFileBrowser() {
  state.browserSelection = "";
  resetFilePreviewMedia();
  $("#filePreviewTitle").textContent = "選取檔案以預覽";
  $("#filePreviewMeta").textContent = "支援 UTF-8 文字檔、圖片、影片與音訊";
  $("#filePreviewContent").textContent = "從左側選取檔案，這裡會顯示目前磁碟中的內容。";
  $("#filePreviewContent").hidden = false;
  $("#filePreviewNotice").hidden = true;
  await loadWorkspaceFolder(".");
  $("#fileBrowserDialog").showModal();
}

function buildDiffRows(beforeContent, afterContent) {
  const before = beforeContent === null ? [] : String(beforeContent ?? "").split(/\r?\n/);
  const after = String(afterContent ?? "").split(/\r?\n/);
  const maxLines = 320;
  if (before.length > maxLines || after.length > maxLines || before.length * after.length > 90000) {
    return [
      ...before.map(text => ({ type: "removed", text })),
      ...after.map(text => ({ type: "added", text }))
    ];
  }
  const dp = Array.from({ length: before.length + 1 }, () => new Uint16Array(after.length + 1));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      dp[i][j] = before[i] === after[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const rows = [];
  let i = 0, j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      rows.push({ type: "context", text: before[i] }); i++; j++;
    } else if (i < before.length && (j >= after.length || dp[i + 1][j] >= dp[i][j + 1])) {
      rows.push({ type: "removed", text: before[i] }); i++;
    } else {
      rows.push({ type: "added", text: after[j] }); j++;
    }
  }
  return rows;
}

function appendReviewEmpty(host, message) {
  const empty = document.createElement("div");
  empty.className = "review-empty";
  empty.textContent = message;
  host.append(empty);
}

function renderReviewDiff(beforeContent, afterContent) {
  const box = document.createElement("div");
  box.className = "review-diff";
  const rows = buildDiffRows(beforeContent, afterContent);
  const visible = rows.slice(0, 420);
  visible.forEach(row => {
    const line = document.createElement("div");
    line.className = "diff-line " + row.type;
    const marker = document.createElement("span");
    marker.className = "diff-marker";
    marker.textContent = row.type === "added" ? "+" : row.type === "removed" ? "−" : " ";
    const content = document.createElement("code");
    content.textContent = row.text || " ";
    line.append(marker, content);
    box.append(line);
  });
  if (rows.length > visible.length) {
    const note = document.createElement("div");
    note.className = "diff-truncated";
    note.textContent = "差異行數過多，畫面只顯示前 420 行。";
    box.append(note);
  }
  return box;
}

async function refreshReviewCount() {
  try {
    const data = await window.plume.getReviewChanges();
    state.review = data;
    $("#reviewCount").textContent = String(data.pending.length);
    return data;
  } catch (error) {
    showToast(error.message || "無法讀取待審查變更。", true);
    return state.review;
  }
}

async function renderReview() {
  const data = await refreshReviewCount();
  const pendingHost = $("#pendingReviewList");
  const historyHost = $("#changeHistoryList");
  pendingHost.replaceChildren();
  historyHost.replaceChildren();
  $("#pendingReviewCount").textContent = String(data.pending.length);

  if (!data.pending.length) appendReviewEmpty(pendingHost, "目前沒有待審查的檔案變更。");
  data.pending.forEach(change => {
    const card = document.createElement("article");
    card.className = "review-card";
    const header = document.createElement("div");
    header.className = "review-card-header";
    const pathBlock = document.createElement("div");
    pathBlock.className = "review-path-block";
    const path = document.createElement("strong");
    path.textContent = change.path;
    const root = document.createElement("small");
    root.textContent = change.workspaceRoot;
    pathBlock.append(path, root);
    const badge = document.createElement("span");
    badge.className = "review-status " + (change.action === "created" ? "created" : change.action === "deleted" ? "deleted" : "updated");
    badge.textContent = change.action === "created" ? "新增檔案" : change.action === "deleted" ? "刪除檔案" : "修改檔案";
    header.append(pathBlock, badge);

    const meta = document.createElement("div");
    meta.className = "review-meta";
    const beforeSize = change.beforeContent === null ? "不存在" : formatSize(new TextEncoder().encode(change.beforeContent).length);
    const afterSize = change.afterContent === null ? "刪除" : formatSize(new TextEncoder().encode(change.afterContent).length);
    meta.textContent = "修改前：" + beforeSize + "　修改後：" + afterSize;

    const diffLabel = document.createElement("div");
    diffLabel.className = "review-diff-label";
    diffLabel.textContent = "檔案差異";
    const diff = renderReviewDiff(change.beforeContent, change.afterContent);

    const actions = document.createElement("div");
    actions.className = "review-actions";
    const reject = document.createElement("button");
    reject.className = "secondary-button";
    reject.textContent = "拒絕這筆變更";
    reject.addEventListener("click", async () => {
      reject.disabled = true;
      try {
        const result = await window.plume.rejectChange(change.id);
        showToast("已拒絕變更：" + result.path + "。原始檔案沒有變動。");
        await renderReview();
      } catch (error) {
        showToast(error.message || "拒絕變更失敗。", true);
        reject.disabled = false;
      }
    });
    const accept = document.createElement("button");
    accept.className = "primary-button";
    accept.textContent = change.action === "deleted" ? "接受刪除" : "接受並套用";
    accept.addEventListener("click", async () => {
      accept.disabled = true;
      try {
        const result = await window.plume.acceptChange(change.id);
        if (result.accepted) showToast("已套用並備份：" + change.path);
        else showToast(result.message || "這筆變更沒有套用。");
        await renderReview();
      } catch (error) {
        showToast(error.message || "套用變更失敗。", true);
        accept.disabled = false;
      }
    });
    actions.append(reject, accept);
    card.append(header, meta, diffLabel, diff, actions);
    pendingHost.append(card);
  });

  const history = data.history || [];
  if (!history.length) appendReviewEmpty(historyHost, "尚無已套用的檔案修改紀錄。");
  history.forEach(entry => {
    const row = document.createElement("article");
    row.className = "history-change";
    const info = document.createElement("div");
    info.className = "history-change-info";
    const path = document.createElement("strong");
    path.textContent = entry.path;
    const detail = document.createElement("small");
    const date = entry.appliedAt ? new Date(entry.appliedAt).toLocaleString() : "時間不詳";
    detail.textContent = (entry.action === "created" ? "建立" : entry.action === "deleted" ? "刪除" : "修改") + " · " + date +
      (entry.revertedAt ? " · 已還原" : "");
    info.append(path, detail);
    const button = document.createElement("button");
    button.className = "secondary-button";
    button.textContent = entry.revertedAt ? "已還原" : "還原";
    button.disabled = Boolean(entry.revertedAt);
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const result = await window.plume.revertChange(entry.id);
        if (result.reverted) showToast("已還原：" + entry.path);
        else showToast(result.message || "未還原。");
        await renderReview();
      } catch (error) {
        showToast(error.message || "還原失敗。", true);
        button.disabled = false;
      }
    });
    row.append(info, button);
    historyHost.append(row);
  });
}

async function openReview() {
  await renderReview();
  $("#reviewDialog").showModal();
}

function bind() {
  $("#newChat").addEventListener("click", newConversation);
  $("#refreshChats").addEventListener("click", refreshConversationList);
  $("#navMemory").addEventListener("click", async () => { await renderMemory(); $("#memoryDialog").showModal(); });
  $("#navFiles").addEventListener("click", openFileBrowser);
  $("#closeFileBrowser").addEventListener("click", () => $("#fileBrowserDialog").close());
  $("#refreshFileBrowser").addEventListener("click", () => loadWorkspaceFolder(state.browserPath));
  $("#fileBrowserUp").addEventListener("click", () => loadWorkspaceFolder(browserParentPath(state.browserPath)));
  $("#navReview").addEventListener("click", openReview);
  $("#closeReview").addEventListener("click", () => $("#reviewDialog").close());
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
        file_edit: "正在建立專案修改草稿…",
        file_delete: "正在建立檔案刪除草稿…",
        project_run_command: "正在請求執行專案命令…",
        computer_capture_screen: "正在請求桌面截圖授權…",
        computer_open_app: "正在請求開啟應用程式授權…",
        computer_click: "正在請求滑鼠點擊授權…",
        computer_type_text: "正在請求輸入文字授權…",
        computer_keypress: "正在請求鍵盤操作授權…",
        memory_save: "正在請求保存長期記憶…",
        memory_search: "正在搜尋長期記憶…",
        media_create_image: "正在繪製並輸出 PNG 圖片…",
        media_create_video: "正在錄製 WebM 影片…"
      };
      const pathHint = event.args?.path ? " · " + event.args.path : "";
      const commandHint = event.args?.program ? " · " + [event.args.program, ...(event.args.args || [])].join(" ") : "";
      setActivity((labels[event.name] || "正在執行專案工具…") + pathHint + commandHint);
    } else if (event.type === "file-change") {
      const action = event.action === "created" ? "已建立" : "已修改";
      showToast(action + "專案檔案：" + event.path);
    } else if (event.type === "review-change") {
      const labels = { staged: "已加入待審查草稿", cleared: "已移除無差異草稿", applied: "已接受並套用", rejected: "已拒絕", reverted: "已還原" };
      showToast((labels[event.action] || "變更審查更新") + "：" + event.path);
      refreshReviewCount();
    } else if (event.type === "media-created") {
      showToast("已製作素材：" + event.path + " · " + formatSize(event.bytes));
      if ($("#fileBrowserDialog").open) loadWorkspaceFolder(state.browserPath);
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
  await refreshReviewCount();
  if (!state.models.length) await refreshModels();
}
boot().catch(error => showToast(error.message || "PlumeCoreAI 啟動失敗。", true));

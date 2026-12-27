const $ = selector => document.querySelector(selector);
const state = { conversations: [], conversation: null, memories: [], models: [], settings: {}, tasks: [], discussions: [], selectedDiscussionId: "", providerCatalog: [], providerProfiles: [], projectNotebook: { projectPath: "", entries: [] }, discussionSeatValues: [], selectedTaskId: "", engine: null, pendingImage: "", busy: false, review: { pending: [], history: [] }, browserPath: ".", browserSelection: "" };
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

function taskStatusLabel(status) {
  return ({ running: "執行中", waiting_review: "等待審查", completed: "已完成", failed: "失敗", interrupted: "已中斷" })[status] || "未知";
}

function renderTaskCount() {
  const count = state.tasks.filter(task => task.status === "running" || task.status === "waiting_review").length;
  $("#taskCount").textContent = String(count);
}

function renderTaskDetail(task) {
  const empty = $("#taskDetailEmpty");
  const panel = $("#taskDetail");
  empty.hidden = Boolean(task);
  panel.hidden = !task;
  if (!task) return;
  const status = $("#taskDetailStatus");
  status.textContent = taskStatusLabel(task.status);
  status.className = "task-status " + task.status;
  $("#taskDetailDate").textContent = task.updatedAt ? new Date(task.updatedAt).toLocaleString() : "";
  $("#taskDetailTitle").textContent = task.title || "未命名任務";
  $("#taskDetailProgress").style.width = Math.max(0, Math.min(100, Number(task.progress || 0))) + "%";
  $("#taskDetailPhase").textContent = task.phase || "等待開始";
  $("#taskDetailPercent").textContent = Math.round(task.progress || 0) + "%";
  const files = $("#taskActiveFiles");
  files.replaceChildren();
  (task.activeFiles || []).forEach(file => {
    const item = document.createElement("div");
    item.className = "task-file-item";
    item.textContent = file;
    files.append(item);
  });
  if (!files.children.length) {
    const emptyFile = document.createElement("div");
    emptyFile.className = "task-empty-note";
    emptyFile.textContent = "尚未操作任何專案檔案。";
    files.append(emptyFile);
  }
  const events = $("#taskEvents");
  events.replaceChildren();
  (task.events || []).forEach(entry => {
    const item = document.createElement("div");
    item.className = "task-event-item";
    const time = document.createElement("time");
    time.textContent = entry.at ? new Date(entry.at).toLocaleTimeString() : "";
    const text = document.createElement("span");
    text.textContent = entry.text || "";
    item.append(time, text);
    events.append(item);
  });
  if (!events.children.length) {
    const emptyEvent = document.createElement("div");
    emptyEvent.className = "task-empty-note";
    emptyEvent.textContent = "尚無執行紀錄。";
    events.append(emptyEvent);
  }
  $("#openTaskConversation").disabled = !task.conversationId;
}

function renderTaskBoard() {
  const host = $("#taskList");
  host.replaceChildren();
  renderTaskCount();
  if (!state.tasks.length) {
    const empty = document.createElement("div");
    empty.className = "task-empty-note";
    empty.textContent = "目前沒有任務。傳送一個專案工作需求後，這裡會顯示 AI 的執行階段與檔案操作紀錄。";
    host.append(empty);
    renderTaskDetail(null);
    return;
  }
  const selected = state.tasks.find(task => task.id === state.selectedTaskId) || state.tasks[0];
  state.selectedTaskId = selected.id;
  state.tasks.forEach(task => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "task-list-item" + (task.id === state.selectedTaskId ? " selected" : "");
    const title = document.createElement("strong");
    title.textContent = task.title || "未命名任務";
    const meta = document.createElement("div");
    meta.className = "task-list-meta";
    const status = document.createElement("span");
    status.className = "task-status " + task.status;
    status.textContent = taskStatusLabel(task.status);
    const percent = document.createElement("small");
    percent.textContent = Math.round(task.progress || 0) + "%";
    meta.append(status, percent);
    const phase = document.createElement("small");
    phase.textContent = task.phase || "";
    button.append(title, meta, phase);
    button.addEventListener("click", () => {
      state.selectedTaskId = task.id;
      renderTaskBoard();
    });
    host.append(button);
  });
  renderTaskDetail(selected);
}

async function refreshTasks() {
  state.tasks = await window.plume.getTasks();
  renderTaskBoard();
}

async function openTaskDialog() {
  await refreshTasks();
  $("#taskDialog").showModal();
}


async function refreshDiscussions() {
  state.discussions = await window.plume.getDiscussions();
  renderDiscussionList();
  $("#discussionCount").textContent = String(state.discussions.length);
  const selected = state.discussions.find(item => item.id === state.selectedDiscussionId);
  if (selected) renderDiscussionDetail(selected);
}

function discussionStatusLabel(status) {
  return ({
    queued: "等待開始", running: "討論中", completed: "已完成",
    partial: "部分完成", failed: "失敗", cancelled: "已取消", interrupted: "已中斷"
  })[status] || "未知狀態";
}

function renderDiscussionList() {
  const host = $("#discussionList");
  host.replaceChildren();
  if (!state.discussions.length) {
    const empty = document.createElement("div");
    empty.className = "discussion-list-empty";
    empty.textContent = "目前沒有討論串。你可以建立新討論，或在主對話中請 AI 自行召集其他模型討論。";
    host.append(empty);
  }
  state.discussions.forEach(item => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "discussion-list-item" + (item.id === state.selectedDiscussionId ? " selected" : "");
    const title = document.createElement("strong");
    title.textContent = item.title;
    const meta = document.createElement("small");
    meta.textContent = discussionStatusLabel(item.status) + " · " + item.participants.length + " 個席位";
    const phase = document.createElement("span");
    phase.textContent = item.phase || "";
    button.append(title, meta, phase);
    button.addEventListener("click", async () => {
      state.selectedDiscussionId = item.id;
      renderDiscussionList();
      renderDiscussionDetail(item);
    });
    host.append(button);
  });
}

function renderDiscussionDetail(discussion) {
  if (!discussion) {
    $("#discussionEmpty").hidden = false;
    $("#discussionDetail").hidden = true;
    return;
  }
  $("#discussionEmpty").hidden = true;
  $("#discussionDetail").hidden = false;
  $("#discussionStatus").textContent = discussionStatusLabel(discussion.status);
  $("#discussionStatus").className = "discussion-status " + String(discussion.status || "");
  $("#cancelDiscussion").disabled = discussion.status !== "running";
  $("#discussionTitle").textContent = discussion.title || "未命名討論";
  $("#discussionMeta").textContent = discussion.prompt || "";
  $("#discussionProgress").style.width = Math.max(0, Math.min(100, Number(discussion.progress || 0))) + "%";
  $("#discussionPhase").textContent = discussion.phase || "";
  const participants = $("#discussionParticipants");
  participants.replaceChildren();
  (discussion.participants || []).forEach(participant => {
    const chip = document.createElement("div");
    chip.className = "discussion-participant";
    const name = document.createElement("strong");
    name.textContent = participant.seatName;
    const model = document.createElement("small");
    model.textContent = participant.profileLabel + " · " + participant.model;
    chip.append(name, model);
    participants.append(chip);
  });
  const voteSummary = discussion.voteSummary || {};
  const voteHost = $("#discussionVoteSummary");
  voteHost.replaceChildren();
  $("#discussionVoteMeta").textContent = "已提交 " + Number(voteSummary.submitted || 0) +
    " 份審查；成功解析 " + Number(voteSummary.parsed || 0) + " 票" +
    (voteSummary.unparsed ? "；" + voteSummary.unparsed + " 票格式無法辨識" : "");
  (voteSummary.counts || []).forEach(vote => {
    const item = document.createElement("div");
    item.className = "discussion-vote-item";
    const label = document.createElement("strong");
    label.textContent = vote.label;
    const count = document.createElement("span");
    count.textContent = vote.count + " 票";
    item.append(label, count);
    voteHost.append(item);
  });
  if (!voteHost.childElementCount) {
    const emptyVote = document.createElement("small");
    emptyVote.className = "discussion-vote-empty";
    emptyVote.textContent = "尚無可辨識的投票結果。";
    voteHost.append(emptyVote);
  }

  const messages = $("#discussionMessages");
  messages.replaceChildren();
  (discussion.messages || []).forEach(message => {
    const card = document.createElement("article");
    card.className = "discussion-message " + String(message.kind || "message");
    const heading = document.createElement("div");
    heading.className = "discussion-message-heading";
    const seat = document.createElement("strong");
    seat.textContent = message.seatName || "AI 代理";
    const provenance = document.createElement("small");
    const roundLabel = ({ proposal: "獨立提案", review: "交叉審查／投票", decision: "主持決議", error: "錯誤紀錄" })[message.round] || message.round || "發言";
    provenance.textContent = roundLabel + " · " + (message.provider || "") + " / " + (message.model || "");
    heading.append(seat, provenance);
    const body = document.createElement("div");
    body.className = "discussion-message-content";
    body.textContent = message.content || "";
    card.append(heading, body);
    messages.append(card);
  });
  const hasDecision = Boolean(discussion.decision);
  $("#discussionDecision").hidden = !hasDecision;
  $("#discussionDecisionText").textContent = discussion.decision || "";
  if (messages.childElementCount) messages.lastElementChild.scrollIntoView({ block: "nearest" });
}

async function openDiscussionRoom() {
  await Promise.all([refreshDiscussions(), refreshAIProviders()]);
  if (state.discussions.length && !state.selectedDiscussionId) state.selectedDiscussionId = state.discussions[0].id;
  const selected = state.discussions.find(item => item.id === state.selectedDiscussionId);
  renderDiscussionDetail(selected || null);
  $("#discussionDialog").showModal();
}

async function refreshAIProviders() {
  const saved = await window.plume.getAIProviders();
  state.providerCatalog = (saved.providers || []).filter(item => item.id !== "deepseek");
  state.providerProfiles = saved.profiles || [];
  renderAIProviderList();
  return saved;
}

function renderAIProviderList() {
  const host = $("#aiProviderList");
  host.replaceChildren();
  if (!state.providerProfiles.length) {
    const empty = document.createElement("div");
    empty.className = "provider-empty";
    empty.textContent = "尚未保存 AI 連線。先新增 OpenAI、Google Gemini、OpenRouter 或其他支援的供應商。";
    host.append(empty);
  }
  state.providerProfiles.forEach(profile => {
    const card = document.createElement("article");
    card.className = "ai-provider-item";
    const info = document.createElement("div");
    info.className = "ai-provider-info";
    const name = document.createElement("strong");
    name.textContent = profile.label;
    const model = document.createElement("small");
    model.textContent = profile.provider + " · " + profile.model;
    const key = document.createElement("span");
    key.textContent = profile.hasKey ? "已保存 API Key" : "不需要 API Key";
    info.append(name, model, key);
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "secondary-button";
    edit.textContent = "編輯";
    edit.addEventListener("click", () => fillAIProviderForm(profile));
    card.append(info, edit);
    host.append(card);
  });
}

function resetAIProviderForm() {
  $("#aiProviderId").value = "";
  $("#aiProviderType").disabled = false;
  $("#aiProviderLabel").value = "";
  $("#aiProviderBaseUrl").value = state.providerCatalog[0]?.baseUrl || "";
  $("#aiProviderKey").value = "";
  $("#aiProviderModel").value = "";
  $("#aiProviderFormStatus").textContent = "";
  $("#deleteAIProvider").disabled = true;
  $("#aiProviderModelOptions").replaceChildren();
  if (state.providerCatalog.length) $("#aiProviderType").value = state.providerCatalog[0].id;
}

function fillAIProviderForm(profile) {
  $("#aiProviderId").value = profile.id;
  $("#aiProviderType").value = profile.provider;
  $("#aiProviderType").disabled = true;
  $("#aiProviderLabel").value = profile.label || "";
  $("#aiProviderBaseUrl").value = profile.baseUrl || "";
  $("#aiProviderKey").value = "";
  $("#aiProviderModel").value = profile.model || "";
  $("#aiProviderFormStatus").textContent = "編輯模式：API Key 欄位留空會保留原本的 Key。";
  $("#deleteAIProvider").disabled = false;
  $("#aiProviderModelOptions").replaceChildren();
}

function renderProviderCatalog() {
  const select = $("#aiProviderType");
  select.replaceChildren();
  state.providerCatalog.forEach(provider => select.append(new Option(provider.name, provider.id)));
}

async function openAIProviderDialog() {
  await refreshAIProviders();
  renderProviderCatalog();
  resetAIProviderForm();
  $("#aiProviderDialog").showModal();
}

async function discoverModelsFromProviderForm() {
  const input = {
    provider: $("#aiProviderType").value,
    baseUrl: $("#aiProviderBaseUrl").value.trim(),
    apiKey: $("#aiProviderKey").value.trim()
  };
  $("#aiProviderFormStatus").textContent = "正在讀取供應商模型清單…";
  $("#discoverAIProviderModels").disabled = true;
  try {
    const result = await window.plume.discoverAIProviderModelsInput(input);
    const options = $("#aiProviderModelOptions");
    options.replaceChildren();
    (result.models || []).forEach(model => options.append(new Option(model, model)));
    if (result.models?.length && !$("#aiProviderModel").value) $("#aiProviderModel").value = result.models[0];
    $("#aiProviderFormStatus").textContent = "找到 " + (result.models || []).length + " 個可用模型。";
  } catch (error) {
    $("#aiProviderFormStatus").textContent = error.message || "讀取模型失敗。";
  } finally {
    $("#discoverAIProviderModels").disabled = false;
  }
}

async function saveAIProvider() {
  const input = {
    id: $("#aiProviderId").value || undefined,
    provider: $("#aiProviderType").value,
    label: $("#aiProviderLabel").value.trim(),
    baseUrl: $("#aiProviderBaseUrl").value.trim(),
    apiKey: $("#aiProviderKey").value,
    model: $("#aiProviderModel").value.trim()
  };
  $("#saveAIProvider").disabled = true;
  $("#aiProviderFormStatus").textContent = "正在保存連線…";
  try {
    const result = await window.plume.saveAIProvider(input);
    await refreshAIProviders();
    fillAIProviderForm(result.profile);
    $("#aiProviderFormStatus").textContent = "連線已保存；API Key 不會顯示在清單或討論紀錄中。";
    showToast("AI 連線已保存。");
  } catch (error) {
    $("#aiProviderFormStatus").textContent = error.message || "保存失敗。";
  } finally {
    $("#saveAIProvider").disabled = false;
  }
}

async function deleteAIProvider() {
  const id = $("#aiProviderId").value;
  if (!id) return;
  if (!window.confirm("確定刪除這組 AI 連線？已保存的討論紀錄不會被刪除，但這組連線將無法再用於新討論。")) return;
  try {
    await window.plume.deleteAIProvider(id);
    state.providerProfiles = state.providerProfiles.filter(item => item.id !== id);
    resetAIProviderForm();
    renderAIProviderList();
    showToast("AI 連線已刪除。");
  } catch (error) {
    showToast(error.message || "刪除連線失敗。", true);
  }
}

function renderDiscussionSeatRows(values) {
  state.discussionSeatValues = [...values].slice(0, 10);
  const host = $("#discussionSeatList");
  host.replaceChildren();
  state.discussionSeatValues.forEach((value, index) => {
    const row = document.createElement("div");
    row.className = "discussion-seat-row";
    const number = document.createElement("strong");
    number.textContent = "席位 " + (index + 1);
    const select = document.createElement("select");
    select.className = "discussion-seat-select";
    select.setAttribute("aria-label", "第 " + (index + 1) + " 個 AI 席位");
    if (!state.providerProfiles.length) select.append(new Option("請先新增 AI 連線", ""));
    state.providerProfiles.forEach(profile => {
      select.append(new Option(profile.label + " · " + profile.model, profile.id));
    });
    select.value = state.providerProfiles.some(profile => profile.id === value) ? value : (state.providerProfiles[0]?.id || "");
    select.addEventListener("change", () => { state.discussionSeatValues[index] = select.value; });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "discussion-seat-remove";
    remove.textContent = "移除";
    remove.disabled = state.discussionSeatValues.length <= 2;
    remove.addEventListener("click", () => {
      if (state.discussionSeatValues.length <= 2) return;
      const next = [...state.discussionSeatValues];
      next.splice(index, 1);
      renderDiscussionSeatRows(next);
    });
    row.append(number, select, remove);
    host.append(row);
  });
}

async function openCreateDiscussion() {
  await refreshAIProviders();
  const defaults = Array.isArray(state.settings.discussionParticipantProfileIds) ? state.settings.discussionParticipantProfileIds : [];
  const usableDefaults = defaults.filter(id => state.providerProfiles.some(profile => profile.id === id));
  const fallback = state.providerProfiles.slice(0, 2).map(profile => profile.id);
  const seats = usableDefaults.length >= 2 ? usableDefaults : fallback;
  renderDiscussionSeatRows(seats.length >= 2 ? seats : ["", ""]);
  $("#discussionTitleInput").value = "";
  $("#discussionPromptInput").value = "";
  $("#saveDefaultDiscussionSeats").checked = false;
  $("#discussionFormStatus").textContent = state.providerProfiles.length < 2
    ? "請先到「管理 AI 連線」建立至少兩組連線（同一連線也能重複加入）。" : "";
  $("#startDiscussion").disabled = state.providerProfiles.length === 0;
  $("#createDiscussionDialog").showModal();
}

async function cancelActiveDiscussion() {
  $("#cancelDiscussion").disabled = true;
  try {
    const result = await window.plume.cancelDiscussion();
    if (result.cancelled) {
      $("#discussionPhase").textContent = "正在停止目前模型並保存已完成內容…";
    } else {
      showToast("目前沒有進行中的討論。", true);
    }
  } catch (error) {
    showToast(error.message || "停止討論失敗。", true);
    $("#cancelDiscussion").disabled = false;
  }
}

async function submitDiscussion() {
  const title = $("#discussionTitleInput").value.trim();
  const prompt = $("#discussionPromptInput").value.trim();
  const profileIds = [...document.querySelectorAll(".discussion-seat-select")].map(select => select.value).filter(Boolean);
  if (!title || !prompt) {
    $("#discussionFormStatus").textContent = "請填寫討論標題和主題需求。";
    return;
  }
  if (profileIds.length < 2 || profileIds.length > 10) {
    $("#discussionFormStatus").textContent = "討論必須包含 2 至 10 個有效席位。";
    return;
  }
  $("#startDiscussion").disabled = true;
  $("#discussionFormStatus").textContent = "正在建立討論串；授權確認後，各 AI 會依序發言…";
  try {
    if ($("#saveDefaultDiscussionSeats").checked) {
      state.settings.discussionParticipantProfileIds = await window.plume.setDefaultDiscussionSeats(profileIds);
    }
    $("#createDiscussionDialog").close();
    const result = await window.plume.startDiscussion({ title, prompt, profileIds });
    const index = state.discussions.findIndex(item => item.id === result.id);
    if (index >= 0) state.discussions[index] = result;
    else state.discussions.unshift(result);
    state.selectedDiscussionId = result.id;
    if (!$("#discussionDialog").open) $("#discussionDialog").showModal();
    renderDiscussionList();
    renderDiscussionDetail(result);
    showToast(result.status === "completed" ? "多 AI 討論已完成。" : "討論已保存：" + discussionStatusLabel(result.status), result.status === "failed");
  } catch (error) {
    showToast(error.message || "無法開始 AI 討論。", true);
    if (!$("#discussionDialog").open) $("#discussionDialog").showModal();
  } finally {
    $("#startDiscussion").disabled = false;
  }
}

function render3DEngineStatus() {
  const engine = state.engine || {};
  $("#threeDEngineStatus").textContent = engine.installed ? "已安裝，可供 AI 使用" : engine.installing ? "正在安裝…" : "尚未安裝";
  $("#threeDEngineVersion").textContent = engine.installed ? "Blender " + engine.version : "Blender 4.5.18（可選）";
  $("#threeDEngineLocation").textContent = engine.installRoot || "尚未選擇";
  $("#install3DEngine").disabled = Boolean(engine.installed || engine.installing || !engine.installRoot);
  $("#choose3DEngineLocation").disabled = Boolean(engine.installed || engine.installing);
  $("#open3DEngine").disabled = !engine.installed;
  $("#remove3DEngine").disabled = !engine.installed || Boolean(engine.installing);
}

async function refresh3DEngineStatus() {
  try {
    state.engine = await window.plume.get3DEngineStatus();
    render3DEngineStatus();
  } catch (error) {
    $("#threeDEngineStatus").textContent = error.message || "無法讀取引擎狀態";
  }
}

async function open3DStudio() {
  await refresh3DEngineStatus();
  $("#threeDQuality").value = state.settings.threeDQuality || "draft";
  $("#threeDStudioDialog").showModal();
}

async function choose3DEngineLocation() {
  try {
    const location = await window.plume.choose3DEngineLocation();
    if (location) {
      state.engine = { ...(state.engine || {}), installRoot: location };
      render3DEngineStatus();
      $("#threeDEngineMessage").textContent = "已選擇安裝位置。只有按下「下載並安裝 3D 引擎」才會下載大型模組。";
    }
  } catch (error) {
    showToast(error.message || "無法選擇安裝位置。", true);
  }
}

async function install3DEngine() {
  $("#install3DEngine").disabled = true;
  $("#threeDEngineProgressPanel").hidden = false;
  $("#threeDEngineProgress").style.width = "0%";
  $("#threeDEngineProgressText").textContent = "正在連線 Blender 官方下載伺服器…";
  $("#threeDEngineProgressPercent").textContent = "0%";
  try {
    state.engine = await window.plume.install3DEngine();
    render3DEngineStatus();
    $("#threeDEngineMessage").textContent = "Blender 已安裝完成。AI 現在可以依照你的文字描述建立 3D 場景、動畫，並輸出 MP4 與可編輯的 .blend 專案。";
    showToast("3D 影片引擎安裝完成。");
  } catch (error) {
    $("#threeDEngineMessage").textContent = error.message || "3D 引擎安裝失敗。";
    showToast(error.message || "3D 引擎安裝失敗。", true);
    await refresh3DEngineStatus();
  }
}

async function remove3DEngine() {
  try {
    const result = await window.plume.remove3DEngine();
    if (result.removed) {
      await refresh3DEngineStatus();
      $("#threeDEngineMessage").textContent = "已移除選用的 3D 引擎。原有 MP4 影片與 .blend 專案不會被刪除。";
      showToast("已移除 3D 影片引擎。");
    }
  } catch (error) {
    showToast(error.message || "移除 3D 引擎失敗。", true);
  }
}

async function open3DEngine() {
  try {
    await window.plume.open3DEngine();
  } catch (error) {
    showToast(error.message || "無法開啟 Blender。", true);
  }
}

async function refreshProjectNotebook() {
  state.projectNotebook = await window.plume.getProjectNotebook();
  renderProjectNotebook();
}
function renderProjectNotebook() {
  const notebook = state.projectNotebook || { projectPath: "", entries: [] };
  $("#projectNotebookPath").textContent = notebook.projectPath || "尚未選擇專案";
  $("#projectNotebookCount").textContent = (notebook.entries || []).length + " 則筆記";
  const host = $("#projectNotebookEntries");
  host.replaceChildren();
  if (!(notebook.entries || []).length) {
    const empty = document.createElement("div");
    empty.className = "project-notebook-empty";
    empty.textContent = "目前沒有筆記。討論中的 AI 會在發現值得長期保留的專案知識時，自動提出並保存。";
    host.append(empty);
    return;
  }
  notebook.entries.forEach(entry => {
    const card = document.createElement("article");
    card.className = "project-notebook-entry";
    const meta = document.createElement("small");
    meta.textContent = (entry.source || "未知來源") + " · " + new Date(entry.updatedAt || entry.createdAt).toLocaleString();
    const editor = document.createElement("textarea");
    editor.rows = 3;
    editor.maxLength = 2000;
    editor.value = entry.content;
    const actions = document.createElement("div");
    actions.className = "notebook-entry-actions";
    const save = document.createElement("button");
    save.type = "button";
    save.className = "secondary-button";
    save.textContent = "保存修改";
    save.addEventListener("click", async () => {
      try {
        await window.plume.updateProjectNotebookEntry({ id: entry.id, content: editor.value });
        await refreshProjectNotebook();
        showToast("已更新專案筆記。");
      } catch (error) { showToast(error.message, true); }
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "danger-button";
    remove.textContent = "刪除";
    remove.addEventListener("click", async () => {
      if (!confirm("確定刪除這則專案筆記？")) return;
      try {
        await window.plume.deleteProjectNotebookEntry(entry.id);
        await refreshProjectNotebook();
        showToast("已刪除專案筆記。");
      } catch (error) { showToast(error.message, true); }
    });
    actions.append(save, remove);
    card.append(meta, editor, actions);
    host.append(card);
  });
}
async function openProjectNotebook() {
  await refreshProjectNotebook();
  $("#projectNotebookInput").value = "";
  $("#projectNotebookDialog").showModal();
}
async function addProjectNotebookEntry() {
  const content = $("#projectNotebookInput").value.trim();
  if (!content) return showToast("請先輸入筆記內容。", true);
  try {
    await window.plume.addProjectNotebookEntry({ content, source: "使用者" });
    $("#projectNotebookInput").value = "";
    await refreshProjectNotebook();
    showToast("已保存到目前專案的共用筆記本。");
  } catch (error) { showToast(error.message, true); }
}

function bind() {
  $("#newChat").addEventListener("click", newConversation);
  $("#refreshChats").addEventListener("click", refreshConversationList);
  $("#navMemory").addEventListener("click", async () => { await renderMemory(); $("#memoryDialog").showModal(); });
  $("#navTasks").addEventListener("click", openTaskDialog);
  $("#navDiscussions").addEventListener("click", openDiscussionRoom);
  $("#navProjectNotebook").addEventListener("click", openProjectNotebook);
  $("#closeProjectNotebook").addEventListener("click", () => $("#projectNotebookDialog").close());
  $("#addProjectNotebookEntry").addEventListener("click", addProjectNotebookEntry);
  $("#closeDiscussions").addEventListener("click", () => $("#discussionDialog").close());
  $("#newDiscussion").addEventListener("click", openCreateDiscussion);
  $("#cancelDiscussion").addEventListener("click", cancelActiveDiscussion);
  $("#manageAIProviders").addEventListener("click", openAIProviderDialog);
  $("#closeCreateDiscussion").addEventListener("click", () => $("#createDiscussionDialog").close());
  $("#cancelCreateDiscussion").addEventListener("click", () => $("#createDiscussionDialog").close());
  $("#addDiscussionSeat").addEventListener("click", () => {
    const values = [...document.querySelectorAll(".discussion-seat-select")].map(select => select.value);
    if (values.length >= 10) { showToast("最多只能加入 10 個 AI 席位。", true); return; }
    values.push(state.providerProfiles[0]?.id || "");
    renderDiscussionSeatRows(values);
  });
  $("#startDiscussion").addEventListener("click", submitDiscussion);
  $("#closeAIProviders").addEventListener("click", () => $("#aiProviderDialog").close());
  $("#newAIProvider").addEventListener("click", resetAIProviderForm);
  $("#saveAIProvider").addEventListener("click", saveAIProvider);
  $("#deleteAIProvider").addEventListener("click", deleteAIProvider);
  $("#discoverAIProviderModels").addEventListener("click", discoverModelsFromProviderForm);
  $("#aiProviderType").addEventListener("change", () => {
    const provider = state.providerCatalog.find(item => item.id === $("#aiProviderType").value);
    if (provider) $("#aiProviderBaseUrl").value = provider.baseUrl;
    $("#aiProviderKey").value = "";
    $("#aiProviderModel").value = "";
    $("#aiProviderModelOptions").replaceChildren();
  });
  $("#closeTasks").addEventListener("click", () => $("#taskDialog").close());
  $("#refreshTasks").addEventListener("click", refreshTasks);
  $("#openTaskConversation").addEventListener("click", async () => {
    const task = state.tasks.find(item => item.id === state.selectedTaskId);
    if (task?.conversationId) {
      $("#taskDialog").close();
      await openConversation(task.conversationId);
    }
  });
  $("#nav3DStudio").addEventListener("click", open3DStudio);
  $("#close3DStudio").addEventListener("click", () => $("#threeDStudioDialog").close());
  $("#choose3DEngineLocation").addEventListener("click", choose3DEngineLocation);
  $("#install3DEngine").addEventListener("click", install3DEngine);
  $("#remove3DEngine").addEventListener("click", remove3DEngine);
  $("#open3DEngine").addEventListener("click", open3DEngine);
  $("#threeDQuality").addEventListener("change", async event => {
    try {
      state.settings = await window.plume.updateSettings({ threeDQuality: event.target.value });
      showToast("3D 算圖品質已更新。");
    } catch (error) {
      showToast(error.message || "無法儲存 3D 品質設定。", true);
    }
  });
  $("#insert3DPrompt").addEventListener("click", () => {
    $("#threeDStudioDialog").close();
    $("#prompt").value = "請製作一段 5 秒的 3D 動畫：一顆金屬藍色球體在深藍色舞台上由左向右移動並旋轉，搭配柔和面積燈光與慢速鏡頭推近。輸出到 generated/3d-orb.mp4，並保留可編輯的 Blender 專案。";
    $("#prompt").focus();
  });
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
    if (event.type === "project-notebook-update") {
      state.projectNotebook = event.notebook || state.projectNotebook;
      if ($("#projectNotebookDialog").open) renderProjectNotebook();
      showToast("AI 已將重要資訊保存到專案筆記本。");
    }
    if (event.type === "discussion-update" && event.discussion) {
      const itemIndex = state.discussions.findIndex(item => item.id === event.discussion.id);
      if (itemIndex >= 0) state.discussions[itemIndex] = event.discussion;
      else state.discussions.unshift(event.discussion);
      state.discussions = state.discussions.slice(0, 80);
      $("#discussionCount").textContent = String(state.discussions.length);
      if (event.discussion.status === "queued" || event.discussion.status === "running") state.selectedDiscussionId = event.discussion.id;
      else if (!state.selectedDiscussionId) state.selectedDiscussionId = event.discussion.id;
      if ($("#discussionDialog").open) {
        renderDiscussionList();
        if (state.selectedDiscussionId === event.discussion.id) renderDiscussionDetail(event.discussion);
      }
    }
    if (event.task) {
      const taskIndex = state.tasks.findIndex(task => task.id === event.task.id);
      if (taskIndex >= 0) state.tasks[taskIndex] = event.task;
      else state.tasks.unshift(event.task);
      state.tasks = state.tasks.slice(0, 40);
      renderTaskCount();
      if ($("#taskDialog").open) renderTaskBoard();
    }
    if (event.type === "thinking") setActivity(event.text);
    else if (event.type === "tool") {
      const labels = {
        project_tree: "正在分析專案結構…",
        project_search: "正在跨檔案搜尋程式碼…",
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
        media_create_video: "正在錄製 WebM 影片…",
        media_create_3d_video: "正在使用 Blender 製作 3D 影片…"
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
    } else if (event.type === "3d-render-progress") {
      setActivity(event.text || "Blender 正在算圖…");
    } else if (event.type === "task-update" && event.task) {
      const index = state.tasks.findIndex(task => task.id === event.task.id);
      if (index >= 0) state.tasks[index] = event.task;
      else state.tasks.unshift(event.task);
      state.tasks = state.tasks.slice(0, 40);
      renderTaskCount();
      if ($("#taskDialog").open) renderTaskBoard();
    } else if (event.type === "engine-install-progress") {
      state.engine = { ...(state.engine || {}), installing: true };
      render3DEngineStatus();
      $("#threeDEngineProgressPanel").hidden = false;
      const percent = Number.isFinite(Number(event.percent)) ? Math.round(Number(event.percent)) : 0;
      const sizeLabel = event.stage === "download" && event.total
        ? "（" + formatSize(event.received || 0) + " / " + formatSize(event.total) + "）"
        : "";
      $("#threeDEngineProgressText").textContent = (event.text || "正在安裝 Blender…") + sizeLabel;
      $("#threeDEngineProgress").style.width = percent + "%";
      $("#threeDEngineProgressPercent").textContent = event.percent === null || event.percent === undefined ? "…" : percent + "%";
      $("#threeDEngineStatus").textContent = event.stage === "download" ? "正在下載" : event.stage === "extract" ? "正在解壓" : event.stage === "verify" ? "正在驗證" : "正在安裝";
    } else if (event.type === "engine-install-status" && event.status) {
      state.engine = event.status;
      render3DEngineStatus();
    } else if (event.type === "engine-installed") {
      state.engine = event.status;
      render3DEngineStatus();
      $("#threeDEngineProgressText").textContent = "安裝完成。";
      $("#threeDEngineProgress").style.width = "100%";
      $("#threeDEngineProgressPercent").textContent = "100%";
    } else if (event.type === "engine-install-failed") {
      $("#threeDEngineMessage").textContent = event.text || "安裝失敗。";
      refresh3DEngineStatus();
    } else if (event.type === "engine-removed") {
      refresh3DEngineStatus();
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
  state.tasks = data.tasks || [];
  state.discussions = data.discussions || [];
  $("#discussionCount").textContent = String(state.discussions.length);
  if (state.discussions.length) state.selectedDiscussionId = state.discussions[0].id;
  $("#versionLabel").textContent = "桌面版 " + (data.version || "0.6.0");
  $("#memoryCount").textContent = String(state.memories.length);
  renderModels();
  renderWorkspace();
  renderConversationList();
  renderTaskCount();
  renderDiscussionList();
  await refresh3DEngineStatus();
  if (state.conversations.length) await openConversation(state.conversations[0].id);
  else await newConversation();
  await refreshReviewCount();
  if (!state.models.length) await refreshModels();
}
boot().catch(error => showToast(error.message || "PlumeCoreAI 啟動失敗。", true));

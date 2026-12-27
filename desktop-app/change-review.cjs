const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const {
  resolveWorkspacePath,
  relativePathForDisplay,
  writeWorkspaceFile
} = require("./workspace.cjs");

function hashText(value) {
  return crypto.createHash("sha256").update(Buffer.from(value, "utf8")).digest("hex");
}

async function readSnapshot(workspaceRoot, requestedPath) {
  const fullPath = await resolveWorkspacePath(workspaceRoot, requestedPath);
  const stat = await fs.lstat(fullPath).catch(error => error.code === "ENOENT" ? null : Promise.reject(error));
  if (!stat) return { fullPath, relativePath: relativePathForDisplay(workspaceRoot, fullPath), exists: false, content: null, hash: null };
  if (stat.isSymbolicLink()) throw new Error("為避免修改工作區外的檔案，不接受符號連結目標。");
  if (stat.isDirectory()) throw new Error("指定路徑是資料夾，不能當成檔案。");
  if (!stat.isFile()) throw new Error("指定路徑不是一般檔案。");
  if (stat.size > 512000) throw new Error("檔案超過 500 KB，暫時不能加入變更審查。");
  const buffer = await fs.readFile(fullPath);
  if (buffer.includes(0)) throw new Error("這是二進位檔案，不能用文字變更審查修改。");
  const content = buffer.toString("utf8");
  return { fullPath, relativePath: relativePathForDisplay(workspaceRoot, fullPath), exists: true, content, hash: hashText(content) };
}

function findPendingIndex(pendingChanges, workspaceRoot, relativePath) {
  const root = path.resolve(workspaceRoot);
  return pendingChanges.findIndex(item =>
    item.status === "pending" &&
    path.resolve(item.workspaceRoot) === root &&
    path.normalize(item.path) === path.normalize(relativePath)
  );
}

async function stageWorkspaceChange(workspaceRoot, pendingChanges, requestedPath, afterContent, metadata = {}) {
  const content = String(afterContent ?? "");
  if (content.length > 150000) throw new Error("檔案內容超出 150,000 字元上限。");
  const snapshot = await readSnapshot(workspaceRoot, requestedPath);
  const existingIndex = findPendingIndex(pendingChanges, workspaceRoot, snapshot.relativePath);

  let beforeContent = snapshot.content;
  let beforeHash = snapshot.hash;
  let createdAt = new Date().toISOString();
  let id = crypto.randomUUID();

  if (existingIndex >= 0) {
    const previous = pendingChanges[existingIndex];
    if (previous.baseHash !== snapshot.hash) {
      throw new Error("檔案在待審查期間已被其他程式修改。為避免覆蓋新內容，這筆變更已無法更新；請重新讀取檔案後再提出修改。");
    }
    beforeContent = previous.beforeContent;
    beforeHash = previous.baseHash;
    createdAt = previous.createdAt;
    id = previous.id;
  }

  if (content === beforeContent) {
    if (existingIndex >= 0) pendingChanges.splice(existingIndex, 1);
    return { change: null, removedAsNoop: true, path: snapshot.relativePath };
  }

  const change = {
    id,
    workspaceRoot: path.resolve(workspaceRoot),
    path: snapshot.relativePath,
    beforeContent,
    afterContent: content,
    baseHash: beforeHash,
    afterHash: hashText(content),
    action: beforeContent === null ? "created" : "updated",
    status: "pending",
    conversationId: String(metadata.conversationId || ""),
    createdAt,
    updatedAt: new Date().toISOString()
  };

  if (existingIndex >= 0) pendingChanges[existingIndex] = change;
  else pendingChanges.unshift(change);

  return { change, removedAsNoop: false, path: snapshot.relativePath };
}

async function stageWorkspaceDeletion(workspaceRoot, pendingChanges, requestedPath, metadata = {}) {
  const snapshot = await readSnapshot(workspaceRoot, requestedPath);
  const existingIndex = findPendingIndex(pendingChanges, workspaceRoot, snapshot.relativePath);
  let beforeContent = snapshot.content;
  let beforeHash = snapshot.hash;
  let createdAt = new Date().toISOString();
  let id = crypto.randomUUID();

  if (existingIndex >= 0) {
    const previous = pendingChanges[existingIndex];
    if (previous.baseHash !== snapshot.hash) {
      throw new Error("檔案在待審查期間已被其他程式修改。為避免刪除新內容，這筆刪除草稿無法建立；請重新讀取檔案。");
    }
    beforeContent = previous.beforeContent;
    beforeHash = previous.baseHash;
    createdAt = previous.createdAt;
    id = previous.id;
  }

  if (beforeContent === null) {
    if (existingIndex >= 0) pendingChanges.splice(existingIndex, 1);
    return {
      change: null,
      removedAsNoop: true,
      path: snapshot.relativePath,
      message: "這個檔案原本不存在；已取消尚未套用的新增草稿。"
    };
  }

  const change = {
    id,
    workspaceRoot: path.resolve(workspaceRoot),
    path: snapshot.relativePath,
    beforeContent,
    afterContent: null,
    baseHash: beforeHash,
    afterHash: null,
    action: "deleted",
    status: "pending",
    conversationId: String(metadata.conversationId || ""),
    createdAt,
    updatedAt: new Date().toISOString()
  };
  if (existingIndex >= 0) pendingChanges[existingIndex] = change;
  else pendingChanges.unshift(change);
  return { change, removedAsNoop: false, path: snapshot.relativePath };
}

async function applyWorkspaceChange(change, backupDirectory) {
  if (!change || change.status !== "pending") throw new Error("這筆變更已不在待審查清單中。");
  const snapshot = await readSnapshot(change.workspaceRoot, change.path);
  if (snapshot.hash !== change.baseHash) {
    throw new Error("檔案已在審查期間被修改，為保護你的內容，本次不會套用。請重新讓 AI 讀取最新檔案並產生變更。");
  }
  if (snapshot.content !== change.beforeContent) {
    throw new Error("目前檔案內容與審查基準不一致，已取消套用。");
  }

  let backupPath = null;
  if (change.beforeContent !== null) {
    await fs.mkdir(backupDirectory, { recursive: true });
    backupPath = path.join(backupDirectory, change.id + "-" + Date.now() + ".bak");
    await fs.writeFile(backupPath, change.beforeContent, { encoding: "utf8", flag: "wx" });
  }

  if (change.action === "deleted") {
    if (!snapshot.exists) throw new Error("要刪除的檔案已不存在，沒有套用變更。");
    await fs.unlink(snapshot.fullPath);
  } else {
    await writeWorkspaceFile(change.workspaceRoot, change.path, change.afterContent);
  }

  return {
    id: change.id,
    workspaceRoot: change.workspaceRoot,
    path: change.path,
    beforeHash: change.baseHash,
    afterHash: change.afterHash,
    backupPath,
    action: change.action,
    appliedAt: new Date().toISOString(),
    revertedAt: null
  };
}

async function revertWorkspaceChange(historyEntry) {
  if (!historyEntry || historyEntry.revertedAt) throw new Error("這筆修改已經還原，或找不到修改紀錄。");
  const snapshot = await readSnapshot(historyEntry.workspaceRoot, historyEntry.path);
  if (snapshot.hash !== historyEntry.afterHash) {
    throw new Error("檔案在套用後又被修改。為避免覆蓋新內容，無法自動還原；請先自行備份並檢查檔案。");
  }

  if (historyEntry.beforeHash === null) {
    if (!snapshot.exists) throw new Error("要還原的新檔案已不存在，沒有執行任何操作。");
    await fs.unlink(snapshot.fullPath);
    return { path: historyEntry.path, deletedCreatedFile: true };
  }

  if (!historyEntry.backupPath) throw new Error("找不到原始檔案備份，無法還原。");
  const backup = await fs.readFile(historyEntry.backupPath, "utf8");
  if (hashText(backup) !== historyEntry.beforeHash) throw new Error("原始檔案備份驗證失敗，已停止還原。");
  const result = await writeWorkspaceFile(historyEntry.workspaceRoot, historyEntry.path, backup);
  return { path: historyEntry.path, deletedCreatedFile: false, bytes: result.bytes };
}

module.exports = {
  hashText,
  readSnapshot,
  stageWorkspaceChange,
  stageWorkspaceDeletion,
  applyWorkspaceChange,
  revertWorkspaceChange
};

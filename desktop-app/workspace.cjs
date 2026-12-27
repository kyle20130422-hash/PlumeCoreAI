const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const IGNORED_DIRECTORIES = new Set([
  ".git", "node_modules", ".next", ".nuxt", ".output", "dist", "build",
  "coverage", ".venv", "venv", "__pycache__", ".idea", ".vs"
]);

function isInside(base, candidate) {
  const relative = path.relative(base, candidate);
  return relative === "" || (relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative));
}

async function resolveWorkspacePath(workspaceRoot, requestedPath = ".") {
  if (!workspaceRoot) throw new Error("尚未選擇專案工作區。請先選擇專案資料夾。");
  const base = await fs.realpath(workspaceRoot);
  const raw = String(requestedPath || ".").trim();
  if (raw.includes("\0")) throw new Error("檔案路徑包含無效字元。");
  const candidate = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(base, raw);
  if (!isInside(base, candidate)) {
    throw new Error("指定路徑不在已選取的專案工作區內。請在 PlumeCoreAI 選擇包含該路徑的資料夾。");
  }

  let probe = candidate;
  while (true) {
    try {
      const actual = await fs.realpath(probe);
      if (!isInside(base, actual)) {
        throw new Error("這個路徑透過符號連結指向工作區以外的位置，已拒絕存取。");
      }
      break;
    } catch (error) {
      if (error.message && error.message.includes("符號連結")) throw error;
      if (error.code !== "ENOENT") throw error;
      const parent = path.dirname(probe);
      if (parent === probe) throw error;
      probe = parent;
    }
  }
  return candidate;
}

function relativePathForDisplay(workspaceRoot, absolutePath) {
  return path.relative(path.resolve(workspaceRoot), path.resolve(absolutePath)) || ".";
}

async function listWorkspaceDirectory(workspaceRoot, requestedPath = ".") {
  const folder = await resolveWorkspacePath(workspaceRoot, requestedPath);
  const info = await fs.stat(folder);
  if (!info.isDirectory()) throw new Error("指定路徑不是資料夾。");
  const entries = await fs.readdir(folder, { withFileTypes: true });
  const sorted = entries.sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return a.name.localeCompare(b.name, "zh-Hant");
  });
  const rows = [];
  for (const entry of sorted.slice(0, 250)) {
    const entryPath = path.join(folder, entry.name);
    let suffix = "";
    if (entry.isFile()) {
      const stat = await fs.stat(entryPath);
      suffix = " (" + stat.size + " bytes)";
    } else if (entry.isSymbolicLink()) {
      suffix = " (符號連結，讀寫時仍會檢查目標位置)";
    }
    rows.push((entry.isDirectory() ? "[資料夾] " : entry.isFile() ? "[檔案] " : "[其他] ") + entry.name + suffix);
  }
  return { path: relativePathForDisplay(workspaceRoot, folder), entries: rows, truncated: entries.length > 250 };
}

async function listWorkspaceTree(workspaceRoot, options = {}) {
  const maxEntries = Math.max(1, Math.min(Number(options.maxEntries) || 350, 600));
  const maxDepth = Math.max(1, Math.min(Number(options.maxDepth) || 8, 12));
  const base = await fs.realpath(workspaceRoot);
  const output = [];
  let truncated = false;

  async function walk(folder, depth) {
    if (depth > maxDepth || output.length >= maxEntries) {
      truncated = true;
      return;
    }
    const entries = await fs.readdir(folder, { withFileTypes: true });
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name, "en");
    });
    for (const entry of entries) {
      if (output.length >= maxEntries) {
        truncated = true;
        return;
      }
      if (entry.isDirectory() && IGNORED_DIRECTORIES.has(entry.name)) continue;
      if (entry.isSymbolicLink()) continue;
      const fullPath = path.join(folder, entry.name);
      const relative = path.relative(base, fullPath).split(path.sep).join("/");
      if (entry.isDirectory()) {
        output.push(relative + "/");
        await walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        output.push(relative);
      }
    }
  }

  await walk(base, 0);
  return { entries: output, truncated };
}

async function readWorkspaceFile(workspaceRoot, requestedPath, options = {}) {
  const fullPath = await resolveWorkspacePath(workspaceRoot, requestedPath);
  const info = await fs.stat(fullPath);
  if (!info.isFile()) throw new Error("指定路徑不是檔案。");
  const maxBytes = Math.max(1024, Number(options.maxBytes) || 512000);
  if (info.size > maxBytes) throw new Error("檔案大小超過 " + Math.round(maxBytes / 1024) + " KB 上限，請改用較小的檔案或分段處理。");
  const buffer = await fs.readFile(fullPath);
  if (buffer.includes(0)) throw new Error("這是二進位檔案，不能當成文字檔讀取。");
  const content = buffer.toString("utf8");
  const maxChars = Math.max(1000, Number(options.maxChars) || 100000);
  return {
    path: relativePathForDisplay(workspaceRoot, fullPath),
    content: content.slice(0, maxChars),
    truncated: content.length > maxChars,
    bytes: info.size
  };
}

async function writeWorkspaceFile(workspaceRoot, requestedPath, content) {
  const text = String(content ?? "");
  const initialPath = await resolveWorkspacePath(workspaceRoot, requestedPath);
  await fs.mkdir(path.dirname(initialPath), { recursive: true });
  const fullPath = await resolveWorkspacePath(workspaceRoot, requestedPath);
  const existing = await fs.lstat(fullPath).catch(error => error.code === "ENOENT" ? null : Promise.reject(error));
  if (existing?.isDirectory()) throw new Error("指定位置是資料夾，不能當成檔案覆寫。");
  if (existing?.isSymbolicLink()) throw new Error("為避免誤改其他檔案，PlumeCoreAI 不會直接覆寫符號連結。");
  const temporaryPath = fullPath + ".plumecoreai-" + crypto.randomUUID() + ".tmp";
  try {
    await fs.writeFile(temporaryPath, text, { encoding: "utf8", flag: "wx" });
    await fs.rename(temporaryPath, fullPath);
  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
  const relative = relativePathForDisplay(workspaceRoot, fullPath);
  return {
    path: relative,
    bytes: Buffer.byteLength(text, "utf8"),
    created: !existing
  };
}

async function editWorkspaceFile(workspaceRoot, requestedPath, searchText, replacementText, replaceAll = false) {
  const search = String(searchText ?? "");
  if (!search) throw new Error("搜尋內容不可空白。");
  const current = await readWorkspaceFile(workspaceRoot, requestedPath, { maxBytes: 512000, maxChars: 512000 });
  let count = 0;
  let index = 0;
  while ((index = current.content.indexOf(search, index)) !== -1) {
    count += 1;
    index += search.length;
  }
  if (count === 0) throw new Error("找不到要替換的原始內容，檔案沒有變更。");
  if (!replaceAll && count !== 1) throw new Error("原始內容出現 " + count + " 次，為避免誤改，請提供更精確的片段，或明確要求全部替換。");
  const updated = replaceAll
    ? current.content.split(search).join(String(replacementText ?? ""))
    : current.content.replace(search, String(replacementText ?? ""));
  const result = await writeWorkspaceFile(workspaceRoot, requestedPath, updated);
  return { ...result, replacements: replaceAll ? count : 1 };
}

module.exports = {
  resolveWorkspacePath,
  relativePathForDisplay,
  listWorkspaceDirectory,
  listWorkspaceTree,
  readWorkspaceFile,
  writeWorkspaceFile,
  editWorkspaceFile
};

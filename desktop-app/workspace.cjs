const fs = require("node:fs/promises");
const fsSync = require("node:fs");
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

// Resolve existing path segments to their canonical names, then append missing
// segments. This handles Windows 8.3 short names without weakening workspace
// boundary checks for symlinks.
async function canonicalizePath(input) {
  let probe = path.resolve(input);
  const missingSegments = [];
  while (true) {
    try {
      const actual = await fs.realpath(probe);
      return path.resolve(actual, ...missingSegments);
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      const parent = path.dirname(probe);
      if (parent === probe) throw error;
      missingSegments.unshift(path.basename(probe));
      probe = parent;
    }
  }
}

function canonicalizePathSync(input) {
  let probe = path.resolve(input);
  const missingSegments = [];
  while (true) {
    try {
      const actual = fsSync.realpathSync.native(probe);
      return path.resolve(actual, ...missingSegments.reverse());
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      const parent = path.dirname(probe);
      if (parent === probe) return path.resolve(input);
      missingSegments.unshift(path.basename(probe));
      probe = parent;
    }
  }
}

async function resolveWorkspacePath(workspaceRoot, requestedPath = ".") {
  if (!workspaceRoot) throw new Error("尚未選擇專案工作區。請先選擇專案資料夾。");
  const base = await fs.realpath(workspaceRoot);
  const raw = String(requestedPath || ".").trim();
  if (raw.includes("\0")) throw new Error("檔案路徑包含無效字元。");
  const requested = path.isAbsolute(raw) ? raw : path.resolve(base, raw);
  const candidate = await canonicalizePath(requested);
  if (!isInside(base, candidate)) {
    throw new Error("指定路徑不在已選取的專案工作區內。請在 PlumeCoreAI 選擇包含該路徑的資料夾。");
  }
  return candidate;
}

function relativePathForDisplay(workspaceRoot, absolutePath) {
  const base = canonicalizePathSync(workspaceRoot);
  const candidate = canonicalizePathSync(absolutePath);
  return path.relative(base, candidate) || ".";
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
  const root = await fs.realpath(workspaceRoot);
  const items = [];
  for (const entry of sorted.slice(0, 250)) {
    const entryPath = path.join(folder, entry.name);
    const relativePath = path.relative(root, entryPath).split(path.sep).join("/");
    let type = "other";
    let size = null;
    if (entry.isSymbolicLink()) {
      type = "symlink";
    } else if (entry.isDirectory()) {
      type = "directory";
    } else if (entry.isFile()) {
      type = "file";
      const stat = await fs.stat(entryPath);
      size = stat.size;
    }
    items.push({ name: entry.name, type, path: relativePath, size });
  }
  const displayPath = relativePathForDisplay(workspaceRoot, folder).split(path.sep).join("/") || ".";
  const rows = items.map(item => {
    const prefix = item.type === "directory" ? "[資料夾] " : item.type === "file" ? "[檔案] " : item.type === "symlink" ? "[符號連結] " : "[其他] ";
    return prefix + item.name + (item.size === null ? "" : " (" + item.size + " bytes)");
  });
  return {
    path: displayPath,
    items,
    entries: rows,
    truncated: entries.length > 250,
    total: entries.length
  };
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

async function readWorkspacePreview(workspaceRoot, requestedPath, options = {}) {
  const fullPath = await resolveWorkspacePath(workspaceRoot, requestedPath);
  const info = await fs.stat(fullPath);
  if (!info.isFile()) throw new Error("指定路徑不是檔案。");
  const extension = path.extname(fullPath).toLowerCase();
  const imageTypes = {
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".gif": "image/gif", ".webp": "image/webp", ".bmp": "image/bmp",
    ".avif": "image/avif", ".svg": "image/svg+xml"
  };
  const videoTypes = {
    ".webm": "video/webm", ".mp4": "video/mp4", ".m4v": "video/mp4",
    ".mov": "video/quicktime", ".ogv": "video/ogg"
  };
  const audioTypes = {
    ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg",
    ".m4a": "audio/mp4", ".flac": "audio/flac", ".aac": "audio/aac"
  };
  const mime = imageTypes[extension] || videoTypes[extension] || audioTypes[extension];
  if (!mime) return readWorkspaceFile(workspaceRoot, requestedPath, options);
  const kind = imageTypes[extension] ? "image" : videoTypes[extension] ? "video" : "audio";
  const defaults = { image: 20 * 1024 * 1024, video: 40 * 1024 * 1024, audio: 20 * 1024 * 1024 };
  const maxBytes = Math.max(1024, Number(options.maxMediaBytes) || defaults[kind]);
  if (info.size > maxBytes) {
    throw new Error("素材大小超過預覽上限 " + Math.round(maxBytes / 1024 / 1024) + " MB；檔案仍保留在專案中。");
  }
  const buffer = await fs.readFile(fullPath);
  return {
    path: relativePathForDisplay(workspaceRoot, fullPath),
    kind,
    mime,
    dataUrl: "data:" + mime + ";base64," + buffer.toString("base64"),
    bytes: info.size,
    truncated: false
  };
}

const { searchWorkspaceFiles } = require('./workspace-search.cjs');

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
  readWorkspacePreview,
  searchWorkspaceFiles,
  writeWorkspaceFile,
  editWorkspaceFile
};

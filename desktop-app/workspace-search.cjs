const fs = require("node:fs/promises");
const path = require("node:path");
const { resolveWorkspacePath, relativePathForDisplay } = require("./workspace.cjs");

const IGNORED = new Set([".git", "node_modules", "dist", "build", ".next", ".venv", "venv", "coverage", ".cache"]);

async function searchWorkspaceFiles(workspaceRoot, query, options = {}) {
  const needle = String(query || "").trim();
  if (!needle) throw new Error("搜尋文字不可空白。");
  if (needle.length > 200) throw new Error("搜尋文字最多 200 個字元。");
  const requestedPath = String(options.path || ".").trim() || ".";
  const base = await resolveWorkspacePath(workspaceRoot, requestedPath);
  const baseInfo = await fs.stat(base);
  if (!baseInfo.isDirectory()) throw new Error("搜尋起點必須是工作區內的資料夾。");

  const maxFiles = Math.min(2000, Math.max(1, Number(options.maxFiles) || 600));
  const maxMatches = Math.min(200, Math.max(1, Number(options.maxMatches) || 80));
  const maxFileBytes = Math.min(1024 * 1024, Math.max(1024, Number(options.maxFileBytes) || 512000));
  const maxDepth = Math.min(16, Math.max(1, Number(options.maxDepth) || 10));
  const insensitive = options.caseSensitive !== true;
  const target = insensitive ? needle.toLowerCase() : needle;
  const matches = [];
  let scannedFiles = 0;
  let skippedBinary = 0;
  let truncated = false;

  async function walk(folder, depth) {
    if (truncated || depth > maxDepth) return;
    const entries = await fs.readdir(folder, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (truncated) return;
      if (entry.isSymbolicLink() || IGNORED.has(entry.name) || entry.name.startsWith(".plumecoreai-")) continue;
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      scannedFiles += 1;
      if (scannedFiles > maxFiles) {
        truncated = true;
        return;
      }
      const info = await fs.stat(full);
      if (info.size > maxFileBytes) continue;
      const buffer = await fs.readFile(full);
      if (buffer.includes(0)) {
        skippedBinary += 1;
        continue;
      }
      const content = buffer.toString("utf8");
      const lines = content.split(/\r?\n/);
      for (let index = 0; index < lines.length; index += 1) {
        const haystack = insensitive ? lines[index].toLowerCase() : lines[index];
        if (!haystack.includes(target)) continue;
        matches.push({
          path: relativePathForDisplay(workspaceRoot, full).split(path.sep).join("/"),
          line: index + 1,
          text: lines[index].trim().slice(0, 260)
        });
        if (matches.length >= maxMatches) {
          truncated = true;
          return;
        }
      }
    }
  }

  await walk(base, 0);
  return { query: needle, path: relativePathForDisplay(workspaceRoot, base), matches, scannedFiles: Math.min(scannedFiles, maxFiles), skippedBinary, truncated };
}

module.exports = { searchWorkspaceFiles };

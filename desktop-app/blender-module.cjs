const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { createWriteStream } = require("node:fs");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);
const BLENDER_VERSION = "4.5.18";
const BLENDER_ARCHIVE_URL = "https://cdn.builder.blender.org/download/daily/blender-4.5.18-stable%2Bv45.4b433dc91dcc-windows.x64-release.zip";
const BLENDER_HASH_URL = BLENDER_ARCHIVE_URL + ".sha256";
const MAX_ARCHIVE_BYTES = 1500 * 1024 * 1024;

function parseSha256(text) {
  const token = String(text || "").trim().split(/\s+/).find(value => /^[a-f0-9]{64}$/i.test(value));
  if (!token) throw new Error("Blender 官方 SHA-256 校驗檔格式不正確。");
  return token.toLowerCase();
}

function validateArchiveEntries(listing) {
  const lines = String(listing || "").split(/\r?\n/).filter(Boolean);
  if (!lines.length) throw new Error("Blender 壓縮檔沒有任何內容。");
  for (const line of lines) {
    const normalized = line.replace(/\\/g, "/");
    if (normalized.startsWith("/") || /^[a-z]:/i.test(normalized) ||
        normalized.split("/").some(part => part === "..") || normalized.includes("\0")) {
      throw new Error("Blender 壓縮檔包含不安全的路徑，已停止解壓。");
    }
  }
  return lines.length;
}

async function findBlenderExecutable(root, maxDepth = 5) {
  async function walk(folder, depth) {
    if (depth > maxDepth) return "";
    const entries = await fs.readdir(folder, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(folder, entry.name);
      if (entry.isFile() && entry.name.toLowerCase() === "blender.exe") return full;
      if (entry.isDirectory()) {
        const found = await walk(full, depth + 1);
        if (found) return found;
      }
    }
    return "";
  }
  return walk(root, 0);
}

async function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  const stream = require("node:fs").createReadStream(filePath);
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest("hex");
}

async function downloadToFile(url, destination, onProgress) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20 * 60 * 1000) });
  if (!response.ok || !response.body) throw new Error("從 Blender 官方下載伺服器取得檔案失敗（HTTP " + response.status + "）。");
  const total = Number(response.headers.get("content-length")) || 0;
  if (total && total > MAX_ARCHIVE_BYTES) throw new Error("Blender 安裝檔超過 1.5 GB 安全上限。");
  if (total && typeof fs.statfs === "function") {
    const disk = await fs.statfs(path.dirname(destination));
    const available = Number(disk.bavail) * Number(disk.bsize);
    const required = Math.ceil(total * 2.35);
    if (available < required) {
      throw new Error("安裝磁碟空間不足。下載及解壓約需要 " +
        (required / 1024 / 1024 / 1024).toFixed(1) + " GB，目前可用 " +
        (available / 1024 / 1024 / 1024).toFixed(1) + " GB。請選擇其他磁碟或先清出空間。");
    }
  }
  let received = 0;
  const meter = new (require("node:stream").Transform)({
    transform(chunk, _encoding, callback) {
      received += chunk.length;
      if (received > MAX_ARCHIVE_BYTES) return callback(new Error("Blender 壓縮檔超過 1.5 GB 安全上限。"));
      if (onProgress) onProgress({ received, total, percent: total ? Math.min(100, received / total * 100) : null });
      callback(null, chunk);
    }
  });
  await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(destination, { flags: "wx" }));
  return { received, total };
}

async function installBlender(installRoot, onProgress = () => {}) {
  const requestedRoot = String(installRoot || "").trim();
  if (!requestedRoot) throw new Error("請先選擇 3D 引擎安裝資料夾。");
  const root = path.resolve(requestedRoot);
  await fs.mkdir(root, { recursive: true });
  const finalRoot = path.join(root, "Blender-" + BLENDER_VERSION);
  if (await fs.stat(finalRoot).then(() => true).catch(() => false)) {
    throw new Error("安裝資料夾已存在，請先移除舊版或選擇其他資料夾。");
  }

  const stage = await fs.mkdtemp(path.join(root, ".plumecoreai-blender-"));
  const archivePath = path.join(stage, "blender.zip");
  const extractPath = path.join(stage, "extract");
  try {
    onProgress({ stage: "checksum", text: "正在取得 Blender 官方校驗碼…" });
    const hashResponse = await fetch(BLENDER_HASH_URL, { signal: AbortSignal.timeout(30000) });
    if (!hashResponse.ok) throw new Error("無法取得 Blender 官方 SHA-256 校驗檔。");
    const expectedHash = parseSha256(await hashResponse.text());

    onProgress({ stage: "download", text: "正在下載 Blender " + BLENDER_VERSION + "…" });
    const download = await downloadToFile(BLENDER_ARCHIVE_URL, archivePath, progress => {
      onProgress({ stage: "download", ...progress, text: "正在下載 Blender " + BLENDER_VERSION });
    });
    if (!download.received) throw new Error("下載的 Blender 壓縮檔是空的。");

    onProgress({ stage: "verify", percent: 0, text: "正在驗證 SHA-256…" });
    const actualHash = await sha256File(archivePath);
    if (actualHash !== expectedHash) throw new Error("Blender 壓縮檔 SHA-256 不相符；已拒絕安裝。");
    onProgress({ stage: "verify", percent: 100, text: "SHA-256 驗證成功。" });

    await fs.mkdir(extractPath, { recursive: true });
    onProgress({ stage: "extract", percent: 0, text: "正在檢查壓縮檔內容…" });
    const listing = await execFileAsync("tar.exe", ["-tf", archivePath], { windowsHide: true, timeout: 120000, maxBuffer: 32 * 1024 * 1024 });
    const entries = validateArchiveEntries(listing.stdout);
    onProgress({ stage: "extract", percent: 5, text: "正在解壓 Blender 檔案（" + entries + " 個項目）…" });
    await execFileAsync("tar.exe", ["-xf", archivePath, "-C", extractPath], { windowsHide: true, timeout: 15 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 });

    onProgress({ stage: "verify-install", text: "正在檢查 Blender 執行檔…" });
    const executable = await findBlenderExecutable(extractPath);
    if (!executable) throw new Error("解壓完成，但找不到 blender.exe；安裝已取消。");
    const blenderFolder = path.dirname(executable);
    await fs.rename(blenderFolder, finalRoot);
    const finalExe = path.join(finalRoot, "blender.exe");
    await fs.access(finalExe);
    onProgress({ stage: "complete", percent: 100, text: "Blender " + BLENDER_VERSION + " 已安裝。" });
    return { version: BLENDER_VERSION, root: finalRoot, executable: finalExe, archiveBytes: download.received };
  } finally {
    await fs.rm(stage, { recursive: true, force: true }).catch(() => {});
  }
}

async function removeBlender(installRoot, expectedBase) {
  const root = await fs.realpath(path.resolve(installRoot));
  const base = await fs.realpath(path.resolve(expectedBase));
  const relative = path.relative(base, root);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative) || path.basename(root) !== "Blender-" + BLENDER_VERSION) {
    throw new Error("3D 引擎安裝路徑不符合安全限制，拒絕刪除。");
  }
  await fs.rm(root, { recursive: true, force: false });
  return true;
}

module.exports = {
  BLENDER_VERSION, BLENDER_ARCHIVE_URL, BLENDER_HASH_URL,
  parseSha256, validateArchiveEntries, findBlenderExecutable,
  installBlender, removeBlender
};

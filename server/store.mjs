import os from "node:os";
import path from "node:path";
import { randomBytes, createCipheriv, createDecipheriv, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename, chmod } from "node:fs/promises";
import { PROVIDERS, validateBaseUrl } from "./catalog.mjs";

function dataDirectory() {
  if (process.env.PLUMECOREAI_DATA_DIR) return path.resolve(process.env.PLUMECOREAI_DATA_DIR);
  if (process.platform === "win32") {
    return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "PlumeCoreAI");
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "PlumeCoreAI");
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "PlumeCoreAI");
}

const directory = dataDirectory();
const keyPath = path.join(directory, "vault.key");
const dbPath = path.join(directory, "providers.v1.json");
let cachedKey;

async function ensureDirectory() {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try { await chmod(directory, 0o700); } catch {}
}

async function getMasterKey() {
  if (cachedKey) return cachedKey;
  await ensureDirectory();
  try {
    const stored = await readFile(keyPath);
    if (stored.length !== 32) throw new Error("本機金鑰檔格式不正確。");
    cachedKey = stored;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const key = randomBytes(32);
    try {
      await writeFile(keyPath, key, { flag: "wx", mode: 0o600 });
      try { await chmod(keyPath, 0o600); } catch {}
      cachedKey = key;
    } catch (writeError) {
      if (writeError.code !== "EEXIST") throw writeError;
      cachedKey = await readFile(keyPath);
    }
  }
  return cachedKey;
}

function encryptSecret(secret, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(String(secret), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), encrypted.toString("base64")].join(".");
}

function decryptSecret(value, key) {
  if (!value) return "";
  const [version, iv64, tag64, data64] = String(value).split(".");
  if (version !== "v1" || !iv64 || !tag64 || !data64) throw new Error("本機 API Key 保險庫格式不正確。");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv64, "base64"));
  decipher.setAuthTag(Buffer.from(tag64, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(data64, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

async function readDatabase() {
  await ensureDirectory();
  try {
    const parsed = JSON.parse(await readFile(dbPath, "utf8"));
    return {
      version: 1,
      defaultProfileId: parsed.defaultProfileId || null,
      profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
    };
  } catch (error) {
    if (error.code === "ENOENT") return { version: 1, defaultProfileId: null, profiles: [] };
    throw new Error("讀取本機供應商設定失敗：" + error.message);
  }
}

async function writeDatabase(database) {
  await ensureDirectory();
  const tempPath = dbPath + ".tmp";
  await writeFile(tempPath, JSON.stringify(database, null, 2), { mode: 0o600 });
  try { await chmod(tempPath, 0o600); } catch {}
  await rename(tempPath, dbPath);
}

function publicProfile(profile) {
  return {
    id: profile.id,
    provider: profile.provider,
    label: profile.label,
    baseUrl: profile.baseUrl,
    model: profile.model,
    hasKey: Boolean(profile.secret),
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

export async function listProfiles() {
  const database = await readDatabase();
  return {
    profiles: database.profiles.map(publicProfile),
    defaultProfileId: database.defaultProfileId,
  };
}

export async function saveProfile(input) {
  const providerId = String(input.provider || "");
  const provider = PROVIDERS[providerId];
  if (!provider) throw new Error("不支援的 AI 供應商。");

  const label = String(input.label || provider.name).trim().slice(0, 60);
  const model = String(input.model || "").trim().slice(0, 180);
  if (!label) throw new Error("請輸入這組連線的名稱。");
  if (!model) throw new Error("請輸入模型名稱；模型名稱不會被寫死，可以之後更換。");

  const baseUrl = validateBaseUrl(input.baseUrl || provider.baseUrl, providerId);
  const database = await readDatabase();
  const existing = input.id ? database.profiles.find(item => item.id === input.id) : null;
  if (input.id && !existing) throw new Error("找不到要更新的連線設定。");

  const key = await getMasterKey();
  let secret = existing?.secret || "";
  const newSecret = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
  if (newSecret) secret = encryptSecret(newSecret, key);
  if (provider.requiresKey && !secret) throw new Error("這個供應商需要 API Key。");
  if (providerId === "ollama") secret = "";

  const now = new Date().toISOString();
  const profile = {
    id: existing?.id || randomUUID(),
    provider: providerId,
    label,
    baseUrl,
    model,
    secret,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (existing) {
    database.profiles = database.profiles.map(item => item.id === existing.id ? profile : item);
  } else {
    database.profiles.push(profile);
  }
  if (!database.defaultProfileId) database.defaultProfileId = profile.id;
  await writeDatabase(database);
  return { profile: publicProfile(profile), defaultProfileId: database.defaultProfileId };
}

export async function getProfile(id) {
  const database = await readDatabase();
  const profile = database.profiles.find(item => item.id === id);
  if (!profile) throw new Error("找不到指定的 AI 連線。");
  const key = await getMasterKey();
  return { ...profile, apiKey: decryptSecret(profile.secret, key) };
}

export async function setDefaultProfile(id) {
  const database = await readDatabase();
  if (!database.profiles.some(item => item.id === id)) throw new Error("找不到指定的 AI 連線。");
  database.defaultProfileId = id;
  await writeDatabase(database);
  return { defaultProfileId: id };
}

export async function deleteProfile(id) {
  const database = await readDatabase();
  database.profiles = database.profiles.filter(item => item.id !== id);
  if (database.defaultProfileId === id) database.defaultProfileId = database.profiles[0]?.id || null;
  await writeDatabase(database);
  return { profiles: database.profiles.map(publicProfile), defaultProfileId: database.defaultProfileId };
}

export function getDataDirectory() {
  return directory;
}

import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";

const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "plumecoreai-test-"));
process.env.PLUMECOREAI_DATA_DIR = temporaryDirectory;

const store = await import("../server/store.mjs");
const catalog = await import("../server/catalog.mjs");

test("provider catalog includes local and cloud provider families", () => {
  const ids = catalog.publicProviderCatalog().map(provider => provider.id);
  assert.ok(ids.includes("openai"));
  assert.ok(ids.includes("anthropic"));
  assert.ok(ids.includes("gemini"));
  assert.ok(ids.includes("ollama"));
});

test("remote provider endpoints require HTTPS", () => {
  assert.throws(
    () => catalog.validateBaseUrl("http://example.com/v1", "custom"),
    /HTTPS/,
  );
  assert.equal(
    catalog.validateBaseUrl("http://127.0.0.1:11434", "ollama"),
    "http://127.0.0.1:11434",
  );
});

test("API keys are not returned by profile listing and remain usable after encryption", async () => {
  const saved = await store.saveProfile({
    provider: "openai",
    label: "測試 OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "test-model",
    apiKey: "test-secret-never-return-this",
  });

  const listed = await store.listProfiles();
  const profile = listed.profiles.find(item => item.id === saved.profile.id);
  assert.equal(profile.hasKey, true);
  assert.equal("apiKey" in profile, false);
  assert.equal(JSON.stringify(listed).includes("test-secret-never-return-this"), false);

  const privateProfile = await store.getProfile(saved.profile.id);
  assert.equal(privateProfile.apiKey, "test-secret-never-return-this");
});

test("updating profile metadata without a new key keeps the encrypted key", async () => {
  const saved = await store.saveProfile({
    provider: "openai",
    label: "Keep Key",
    baseUrl: "https://api.openai.com/v1",
    model: "model-a",
    apiKey: "keep-this-key",
  });
  const updated = await store.saveProfile({
    id: saved.profile.id,
    provider: "openai",
    label: "Updated",
    baseUrl: "https://api.openai.com/v1",
    model: "model-b",
    apiKey: "",
  });
  assert.equal(updated.profile.label, "Updated");
  assert.equal((await store.getProfile(saved.profile.id)).apiKey, "keep-this-key");
});

test("deleting a profile clears the default selection", async () => {
  const saved = await store.saveProfile({
    provider: "ollama",
    label: "Local Ollama",
    baseUrl: "http://127.0.0.1:11434",
    model: "local-model",
    apiKey: "",
  });
  await store.setDefaultProfile(saved.profile.id);
  const result = await store.deleteProfile(saved.profile.id);
  assert.equal(result.profiles.some(item => item.id === saved.profile.id), false);
  assert.notEqual(result.defaultProfileId, saved.profile.id);
});

test.after(async () => {
  await rm(temporaryDirectory, { recursive: true, force: true });
});

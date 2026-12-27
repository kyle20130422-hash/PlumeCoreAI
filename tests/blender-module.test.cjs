const test = require("node:test");
const assert = require("node:assert/strict");
const {
  BLENDER_VERSION,
  parseSha256,
  validateArchiveEntries
} = require("../desktop-app/blender-module.cjs");

test("pins the optional Blender module to a stable version", () => {
  assert.equal(BLENDER_VERSION, "4.5.18");
});

test("parses the official SHA-256 text and rejects malformed values", () => {
  const hash = "a".repeat(64);
  assert.equal(parseSha256(hash + "  blender.zip"), hash);
  assert.throws(() => parseSha256("not a checksum"), /SHA-256/);
});

test("rejects unsafe archive paths before extraction", () => {
  assert.equal(validateArchiveEntries("blender-4.5.18/\nblender-4.5.18/blender.exe\n"), 2);
  assert.throws(() => validateArchiveEntries("../outside.exe"), /不安全的路徑/);
  assert.throws(() => validateArchiveEntries("C:/outside.exe"), /不安全的路徑/);
});


test("pins the Blender installer to the official stable Windows x64 package", () => {
  const { BLENDER_ARCHIVE_URL, BLENDER_HASH_URL } = require("../desktop-app/blender-module.cjs");
  assert.equal(BLENDER_ARCHIVE_URL.startsWith("https://cdn.builder.blender.org/download/daily/"), true);
  assert.equal(BLENDER_ARCHIVE_URL.includes("blender-4.5.18-stable"), true);
  assert.equal(BLENDER_HASH_URL, BLENDER_ARCHIVE_URL + ".sha256");
});

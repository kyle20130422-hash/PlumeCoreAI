const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {
  stageWorkspaceChange,
  stageWorkspaceDeletion,
  applyWorkspaceChange,
  revertWorkspaceChange
} = require("../desktop-app/change-review.cjs");

async function makeWorkspace(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "plumecoreai-review-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test("stages a new file without changing the project until accepted", async t => {
  const root = await makeWorkspace(t);
  const pending = [];
  const staged = await stageWorkspaceChange(root, pending, "src/new.txt", "hello");
  assert.equal(staged.change.action, "created");
  assert.equal(pending.length, 1);
  await assert.rejects(fs.stat(path.join(root, "src", "new.txt")), { code: "ENOENT" });
});

test("stages modifications and preserves the original snapshot", async t => {
  const root = await makeWorkspace(t);
  await fs.writeFile(path.join(root, "app.js"), "const value = 1;\n", "utf8");
  const pending = [];
  const first = await stageWorkspaceChange(root, pending, "app.js", "const value = 2;\n");
  const second = await stageWorkspaceChange(root, pending, "app.js", "const value = 3;\n");
  assert.equal(first.change.id, second.change.id);
  assert.equal(second.change.beforeContent, "const value = 1;\n");
  assert.equal(second.change.afterContent, "const value = 3;\n");
  assert.equal(await fs.readFile(path.join(root, "app.js"), "utf8"), "const value = 1;\n");
});

test("removes a staged change when the proposal returns to original content", async t => {
  const root = await makeWorkspace(t);
  await fs.writeFile(path.join(root, "app.js"), "original", "utf8");
  const pending = [];
  await stageWorkspaceChange(root, pending, "app.js", "updated");
  const result = await stageWorkspaceChange(root, pending, "app.js", "original");
  assert.equal(result.removedAsNoop, true);
  assert.equal(pending.length, 0);
});

test("applies an accepted change and creates a verified backup", async t => {
  const root = await makeWorkspace(t);
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "plumecoreai-backups-"));
  t.after(() => fs.rm(data, { recursive: true, force: true }));
  await fs.writeFile(path.join(root, "app.js"), "before", "utf8");
  const pending = [];
  const staged = await stageWorkspaceChange(root, pending, "app.js", "after");
  const history = await applyWorkspaceChange(staged.change, data);
  assert.equal(Object.hasOwn(history, "beforeContent"), false);
  assert.equal(await fs.readFile(path.join(root, "app.js"), "utf8"), "after");
  assert.equal(await fs.readFile(history.backupPath, "utf8"), "before");
});

test("refuses to apply if the file changes after review", async t => {
  const root = await makeWorkspace(t);
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "plumecoreai-backups-"));
  t.after(() => fs.rm(data, { recursive: true, force: true }));
  await fs.writeFile(path.join(root, "app.js"), "before", "utf8");
  const pending = [];
  const staged = await stageWorkspaceChange(root, pending, "app.js", "after");
  await fs.writeFile(path.join(root, "app.js"), "external edit", "utf8");
  await assert.rejects(applyWorkspaceChange(staged.change, data), /已在審查期間被修改/);
  assert.equal(await fs.readFile(path.join(root, "app.js"), "utf8"), "external edit");
});

test("reverts an accepted modification when the file has not changed since", async t => {
  const root = await makeWorkspace(t);
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "plumecoreai-backups-"));
  t.after(() => fs.rm(data, { recursive: true, force: true }));
  await fs.writeFile(path.join(root, "app.js"), "before", "utf8");
  const pending = [];
  const staged = await stageWorkspaceChange(root, pending, "app.js", "after");
  const history = await applyWorkspaceChange(staged.change, data);
  await revertWorkspaceChange(history);
  assert.equal(await fs.readFile(path.join(root, "app.js"), "utf8"), "before");
});

test("reverts by deleting a file that was originally new", async t => {
  const root = await makeWorkspace(t);
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "plumecoreai-backups-"));
  t.after(() => fs.rm(data, { recursive: true, force: true }));
  const pending = [];
  const staged = await stageWorkspaceChange(root, pending, "new.txt", "created");
  const history = await applyWorkspaceChange(staged.change, data);
  await revertWorkspaceChange(history);
  await assert.rejects(fs.stat(path.join(root, "new.txt")), { code: "ENOENT" });
});

test("refuses rollback when a file has been edited after accepting a change", async t => {
  const root = await makeWorkspace(t);
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "plumecoreai-backups-"));
  t.after(() => fs.rm(data, { recursive: true, force: true }));
  await fs.writeFile(path.join(root, "app.js"), "before", "utf8");
  const pending = [];
  const staged = await stageWorkspaceChange(root, pending, "app.js", "after");
  const history = await applyWorkspaceChange(staged.change, data);
  await fs.writeFile(path.join(root, "app.js"), "changed again", "utf8");
  await assert.rejects(revertWorkspaceChange(history), /套用後又被修改/);
  assert.equal(await fs.readFile(path.join(root, "app.js"), "utf8"), "changed again");
});


test("stages file deletion without removing the file before acceptance", async t => {
  const root = await makeWorkspace(t);
  const pending = [];
  const target = path.join(root, "remove-me.txt");
  await fs.writeFile(target, "important content", "utf8");
  const staged = await stageWorkspaceDeletion(root, pending, "remove-me.txt");
  assert.equal(staged.change.action, "deleted");
  assert.equal(staged.change.afterContent, null);
  assert.equal(await fs.readFile(target, "utf8"), "important content");
});

test("cancels a new-file draft when that proposed file is deleted", async t => {
  const root = await makeWorkspace(t);
  const pending = [];
  await stageWorkspaceChange(root, pending, "new.txt", "draft");
  const result = await stageWorkspaceDeletion(root, pending, "new.txt");
  assert.equal(result.removedAsNoop, true);
  assert.equal(pending.length, 0);
  await assert.rejects(fs.stat(path.join(root, "new.txt")), { code: "ENOENT" });
});

test("accepts deletion with backup and restores the deleted file", async t => {
  const root = await makeWorkspace(t);
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "plumecoreai-backups-"));
  t.after(() => fs.rm(data, { recursive: true, force: true }));
  const target = path.join(root, "remove-me.txt");
  await fs.writeFile(target, "preserve this", "utf8");
  const pending = [];
  const staged = await stageWorkspaceDeletion(root, pending, "remove-me.txt");
  const history = await applyWorkspaceChange(staged.change, data);
  await assert.rejects(fs.stat(target), { code: "ENOENT" });
  assert.equal(await fs.readFile(history.backupPath, "utf8"), "preserve this");
  const result = await revertWorkspaceChange(history);
  assert.equal(result.deletedCreatedFile, false);
  assert.equal(await fs.readFile(target, "utf8"), "preserve this");
});

test("refuses deletion if the original file changes after the proposal", async t => {
  const root = await makeWorkspace(t);
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "plumecoreai-backups-"));
  t.after(() => fs.rm(data, { recursive: true, force: true }));
  const target = path.join(root, "remove-me.txt");
  await fs.writeFile(target, "before", "utf8");
  const pending = [];
  const staged = await stageWorkspaceDeletion(root, pending, "remove-me.txt");
  await fs.writeFile(target, "newer content", "utf8");
  await assert.rejects(applyWorkspaceChange(staged.change, data), /已在審查期間被修改/);
  assert.equal(await fs.readFile(target, "utf8"), "newer content");
});

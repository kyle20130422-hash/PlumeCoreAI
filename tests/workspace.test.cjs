const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {
  resolveWorkspacePath,
  listWorkspaceTree,
  listWorkspaceDirectory,
  readWorkspaceFile,
  readWorkspacePreview,
  writeWorkspaceFile,
  editWorkspaceFile,
  relativePathForDisplay
} = require("../desktop-app/workspace.cjs");
const { searchWorkspaceFiles } = require("../desktop-app/workspace-search.cjs");

async function makeWorkspace(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "plumecoreai-workspace-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test("creates nested files in the selected workspace", async t => {
  const root = await makeWorkspace(t);
  const result = await writeWorkspaceFile(root, "src/pages/home.js", "export default 1;\n");
  assert.equal(result.created, true);
  assert.equal(result.path, path.join("src", "pages", "home.js"));
  assert.equal(await fs.readFile(path.join(root, "src", "pages", "home.js"), "utf8"), "export default 1;\n");
});

test("blocks parent traversal and absolute paths outside the workspace", async t => {
  const root = await makeWorkspace(t);
  const outside = path.join(path.dirname(root), "plumecoreai-outside.txt");
  await assert.rejects(resolveWorkspacePath(root, "../plumecoreai-outside.txt"), /不在已選取的專案工作區/);
  await assert.rejects(resolveWorkspacePath(root, outside), /不在已選取的專案工作區/);
});

test("allows an absolute path that is still inside the selected workspace", async t => {
  const root = await makeWorkspace(t);
  const target = path.join(root, "notes.txt");
  const resolved = await resolveWorkspacePath(root, target);
  assert.equal(resolved, path.join(await fs.realpath(root), "notes.txt"));
});


test("displays paths relative to the canonical workspace root", async t => {
  const root = await makeWorkspace(t);
  const target = path.join(root, "src", "main.js");
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, "ok", "utf8");
  assert.equal(relativePathForDisplay(root, target), path.join("src", "main.js"));
});

test("edits exactly one matching section and refuses ambiguous replacement", async t => {
  const root = await makeWorkspace(t);
  await writeWorkspaceFile(root, "src/app.js", "const title = 'old';\nconst footer = 'old';\n");
  await assert.rejects(editWorkspaceFile(root, "src/app.js", "'old'", "'new'"), /出現 2 次/);
  const result = await editWorkspaceFile(root, "src/app.js", "const title = 'old';", "const title = 'new';");
  assert.equal(result.replacements, 1);
  const file = await readWorkspaceFile(root, "src/app.js");
  assert.match(file.content, /const title = 'new'/);
  assert.match(file.content, /const footer = 'old'/);
});

test("project tree skips dependency and build folders", async t => {
  const root = await makeWorkspace(t);
  await writeWorkspaceFile(root, "src/main.js", "console.log('ok');");
  await writeWorkspaceFile(root, "node_modules/pkg/index.js", "ignored");
  await writeWorkspaceFile(root, "dist/bundle.js", "ignored");
  const tree = await listWorkspaceTree(root);
  assert.deepEqual(tree.entries, ["src/", "src/main.js"]);
});


test("returns structured file browser entries with relative paths and sizes", async t => {
  const root = await makeWorkspace(t);
  await writeWorkspaceFile(root, "src/main.js", "console.log('ok');");
  await writeWorkspaceFile(root, "README.md", "hello");
  const listing = await listWorkspaceDirectory(root, ".");
  assert.equal(listing.path, ".");
  assert.equal(listing.total, 2);
  assert.deepEqual(listing.items.map(item => item.type), ["directory", "file"]);
  assert.equal(listing.items[0].path, "src");
  assert.equal(listing.items[1].path, "README.md");
  assert.equal(listing.items[1].size, 5);
});

test("lists a nested folder using slash-separated workspace paths", async t => {
  const root = await makeWorkspace(t);
  await writeWorkspaceFile(root, "src/nested/app.js", "app");
  const listing = await listWorkspaceDirectory(root, "src/nested");
  assert.equal(listing.path, "src/nested");
  assert.equal(listing.items[0].path, "src/nested/app.js");
});


test("previews PNG image files as bounded data URLs", async t => {
  const root = await makeWorkspace(t);
  const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  await fs.writeFile(path.join(root, "poster.png"), bytes);
  const preview = await readWorkspacePreview(root, "poster.png");
  assert.equal(preview.kind, "image");
  assert.equal(preview.mime, "image/png");
  assert.equal(preview.dataUrl, "data:image/png;base64," + bytes.toString("base64"));
  assert.equal(preview.bytes, bytes.length);
});

test("previews WebM and audio files without interpreting binary bytes as text", async t => {
  const root = await makeWorkspace(t);
  await fs.writeFile(path.join(root, "clip.webm"), Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 1]));
  await fs.writeFile(path.join(root, "voice.mp3"), Buffer.from([0xff, 0xfb, 0x90, 0x64]));
  const video = await readWorkspacePreview(root, "clip.webm");
  const audio = await readWorkspacePreview(root, "voice.mp3");
  assert.equal(video.kind, "video");
  assert.equal(video.mime, "video/webm");
  assert.equal(audio.kind, "audio");
  assert.equal(audio.mime, "audio/mpeg");
});

test("keeps bounded UTF-8 text preview and rejects oversized media", async t => {
  const root = await makeWorkspace(t);
  await fs.writeFile(path.join(root, "notes.txt"), "Hello PlumeCoreAI", "utf8");
  const textPreview = await readWorkspacePreview(root, "notes.txt");
  assert.equal(textPreview.content, "Hello PlumeCoreAI");
  assert.equal(textPreview.kind, undefined);
  await fs.writeFile(path.join(root, "large.png"), Buffer.alloc(2048, 1));
  await assert.rejects(
    readWorkspacePreview(root, "large.png", { maxMediaBytes: 1024 }),
    /預覽上限/
  );
});


test("searches across source files with line numbers and skips binary/dependency files", async t => {
  const root = await makeWorkspace(t);
  await writeWorkspaceFile(root, "src/alpha.js", ["const greeting = 'hello';", "console.log(greeting);"].join("\n"));
  await writeWorkspaceFile(root, "src/beta.js", "const other = 'hello world';");
  await writeWorkspaceFile(root, "node_modules/pkg/index.js", "hello ignored");
  await fs.writeFile(path.join(root, "src", "image.bin"), Buffer.from([0, 1, 2]));
  const result = await searchWorkspaceFiles(root, "hello");
  assert.equal(result.matches.length, 2);
  assert.equal(result.matches[0].path, "src/alpha.js");
  assert.equal(result.matches[0].line, 1);
  assert.equal(result.skippedBinary, 1);
});

test("bounds project search results and rejects empty queries", async t => {
  const root = await makeWorkspace(t);
  await writeWorkspaceFile(root, "a.txt", ["needle", "needle", "needle"].join("\n"));
  await assert.rejects(searchWorkspaceFiles(root, ""), /不可空白/);
  const result = await searchWorkspaceFiles(root, "needle", { maxMatches: 2 });
  assert.equal(result.matches.length, 2);
  assert.equal(result.truncated, true);
});

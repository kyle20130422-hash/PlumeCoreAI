const test = require("node:test");
const assert = require("node:assert/strict");
const { validateMediaSpec, parseMediaTextCommand } = require("../desktop-app/media-tools.cjs");

test("validates and normalizes a PNG image instruction", () => {
  const spec = validateMediaSpec("image", {
    path: "assets/poster",
    width: 1280,
    height: 720,
    background: "#172033",
    elements: [{ type: "text", x: 80, y: 90, width: 800, height: 100, text: "Hello", fill: "#ffffff" }]
  });
  assert.equal(spec.path, "assets/poster.png");
  assert.equal(spec.kind, "image");
  assert.equal(spec.elements[0].fontFamily, "Segoe UI");
});

test("requires the correct output extension and blocks traversal", () => {
  assert.throws(() => validateMediaSpec("image", { path: "../outside.png" }), /相對路徑|不允許/);
  assert.throws(() => validateMediaSpec("image", { path: "assets/movie.webm" }), /副檔名/);
  assert.throws(() => validateMediaSpec("video", { path: "C:/outside.webm" }), /相對路徑/);
});

test("rejects oversized canvases and unsupported element types", () => {
  assert.throws(() => validateMediaSpec("image", { path: "a.png", width: 2048, height: 2048, elements: [] }), /像素總量/);
  assert.throws(() => validateMediaSpec("image", { path: "a.png", elements: [{ type: "script" }] }), /不支援/);
});

test("validates animated WebM settings and motion ranges", () => {
  const spec = validateMediaSpec("video", {
    path: "generated/intro.webm",
    width: 1280,
    height: 720,
    fps: 24,
    duration: 6,
    elements: [{ type: "circle", x: 10, y: 10, width: 100, height: 100, motion: { from: { x: 10 }, to: { x: 800 }, easing: "ease-in-out" } }]
  });
  assert.equal(spec.fps, 24);
  assert.equal(spec.elements[0].motion.to.x, 800);
  assert.throws(() => validateMediaSpec("video", { path: "a.webm", duration: 30, elements: [] }), /duration/);
  assert.throws(() => validateMediaSpec("video", { path: "a.webm", elements: [{ type: "rect", motion: { to: { opacity: 2 } } }] }), /motion.to.opacity/);
});


test("accepts optional empty strokes and rejects invalid color lengths", () => {
  const spec = validateMediaSpec("image", {
    path: "assets/shape.png",
    elements: [{ type: "rect", stroke: "" }]
  });
  assert.equal(spec.elements[0].stroke, "");
  assert.throws(() => validateMediaSpec("image", {
    path: "assets/bad.png",
    elements: [{ type: "rect", fill: "#12345" }]
  }), /基本顏色名稱/);
});

test("does not allow a motion keyframe to continue beyond the video", () => {
  assert.throws(() => validateMediaSpec("video", {
    path: "assets/too-long.webm",
    duration: 4,
    elements: [{ type: "circle", motion: { delay: 3, duration: 2, from: { x: 0 }, to: { x: 100 } } }]
  }), /不能超過影片總長度/);
});


test("parses the dedicated text media command block", () => {
  const result = parseMediaTextCommand('我將建立圖片。\n[[PLUME_MEDIA_COMMAND]]\n{"tool":"media_create_image","args":{"path":"art.png","elements":[]}}\n[[/PLUME_MEDIA_COMMAND]]');
  assert.equal(result.tool, "media_create_image");
  assert.equal(result.args.path, "art.png");
  assert.equal(result.remainingText, "我將建立圖片。");
});

test("text media commands cannot invoke arbitrary tools or execute code", () => {
  assert.throws(() => parseMediaTextCommand('[[PLUME_MEDIA_COMMAND]]{"tool":"project_run_command","args":{}}[[/PLUME_MEDIA_COMMAND]]'), /只允許/);
  assert.throws(() => parseMediaTextCommand('[[PLUME_MEDIA_COMMAND]]process.exit() [[/PLUME_MEDIA_COMMAND]]'), /有效 JSON/);
  assert.throws(() => parseMediaTextCommand('[[PLUME_MEDIA_COMMAND]]{"tool":"media_create_video","args":{}}'), /完整/);
});


test("supports safe vector paths and blocks unsupported SVG commands", () => {
  const spec = validateMediaSpec("image", {
    path: "assets/character.png",
    elements: [{ type: "path", pathData: "M 10 10 C 20 0 40 0 50 10 Q 60 20 50 30 L 10 30 Z", fill: "#ffffff" }]
  });
  assert.equal(spec.elements[0].pathData.startsWith("M"), true);
  assert.throws(() => validateMediaSpec("image", {
    path: "assets/unsafe.png",
    elements: [{ type: "path", pathData: "M 0 0 A 10 10 0 0 0 20 20" }]
  }), /M\/L\/H\/V\/C\/Q\/Z/);
});


test("accepts the optional 3D video tool but continues to reject arbitrary tools", () => {
  const parsed = parseMediaTextCommand('[[PLUME_MEDIA_COMMAND]]{"tool":"media_create_3d_video","args":{"path":"clip.mp4","objects":[]}}[[/PLUME_MEDIA_COMMAND]]');
  assert.equal(parsed.tool, "media_create_3d_video");
  assert.throws(() => parseMediaTextCommand('[[PLUME_MEDIA_COMMAND]]{"tool":"computer_click","args":{}}[[/PLUME_MEDIA_COMMAND]]'), /只允許/);
});

const test = require("node:test");
const assert = require("node:assert/strict");
const { validate3DScene } = require("../desktop-app/scene3d-tools.cjs");

test("validates an animated 3D scene and normalizes its defaults", () => {
  const scene = validate3DScene({
    path: "renders/intro",
    quality: "standard",
    width: 1280,
    height: 720,
    fps: 24,
    frameEnd: 120,
    objects: [{
      name: "Orb",
      type: "sphere",
      location: [0, 0, 1],
      material: { color: "#44aaff", metallic: 0.6 },
      keyframes: [
        { frame: 1, location: [-2, 0, 1] },
        { frame: 120, location: [2, 0, 1], rotation: [0, 0, 720] }
      ]
    }]
  });
  assert.equal(scene.path, "renders/intro.mp4");
  assert.equal(scene.objects[0].material.color, "#44aaff");
  assert.equal(scene.quality, "standard");
  assert.deepEqual(scene.lights[0].type, "AREA");
});

test("blocks traversal, unexpected file extensions and oversized video jobs", () => {
  assert.throws(() => validate3DScene({ path: "../escape.mp4", objects: [{ type: "cube" }] }), /相對路徑|不允許/);
  assert.throws(() => validate3DScene({ path: "out.avi", objects: [{ type: "cube" }] }), /\.mp4/);
  assert.throws(() => validate3DScene({ path: "out.mp4", quality: "high", frameEnd: 900, objects: [{ type: "cube" }] }), /360/);
  assert.throws(() => validate3DScene({ path: "out.mp4", frameStart: 120, frameEnd: 60, objects: [{ type: "cube" }] }), /不能小於/);
});

test("rejects scripts, unknown objects, invalid materials and unsafe animation", () => {
  assert.throws(() => validate3DScene({ path: "out.mp4", objects: [{ type: "python", script: "import os" }] }), /類型不支援/);
  assert.throws(() => validate3DScene({ path: "out.mp4", objects: [{ type: "cube", material: { color: "red" } }] }), /#RRGGBB/);
  assert.throws(() => validate3DScene({ path: "out.mp4", quality: "standard", frameEnd: 120, objects: [{ type: "cube", keyframes: [{ frame: 99, location: [0, 0, 0] }, { frame: 2, scale: [1, 1, 1] }] }] }), /遞增/);
});

test("limits scene size and validates 3D vectors", () => {
  assert.throws(() => validate3DScene({ path: "out.mp4", width: 4096, objects: [{ type: "cube" }] }), /width/);
  assert.throws(() => validate3DScene({ path: "out.mp4", objects: [{ type: "cube", location: [1, 2] }] }), /三個數字/);
  assert.throws(() => validate3DScene({ path: "out.mp4", lights: Array(9).fill({ type: "POINT" }), objects: [{ type: "cube" }] }), /8 盞燈光/);
});

test("uses low-resource draft quality by default and enforces each preset", () => {
  const draft = validate3DScene({ path: "draft.mp4", objects: [{ type: "cube" }] });
  assert.equal(draft.quality, "draft");
  assert.equal(draft.width, 854);
  assert.equal(draft.height, 480);
  assert.equal(draft.samples, 8);
  assert.equal(draft.frameEnd, 72);
  assert.equal(draft.threads, 2);
  assert.equal(draft.engine, "BLENDER_WORKBENCH");
  assert.throws(() => validate3DScene({ path: "draft.mp4", width: 1280, objects: [{ type: "cube" }] }), /width/);
  assert.throws(() => validate3DScene({ path: "draft.mp4", quality: "draft", frameEnd: 121, objects: [{ type: "cube" }] }), /frameEnd|120/);
  assert.throws(() => validate3DScene({ path: "draft.mp4", quality: "draft", objects: Array(31).fill({ type: "cube" }) }), /30 個物件/);
  const high = validate3DScene({ path: "high.mp4", quality: "high", width: 1920, height: 1080, fps: 30, frameEnd: 360, samples: 32, objects: [{ type: "cube" }] });
  assert.equal(high.width, 1920);
  assert.equal(high.samples, 32);
  assert.equal(high.threads, 8);
  assert.equal(high.engine, "BLENDER_EEVEE_NEXT");
});

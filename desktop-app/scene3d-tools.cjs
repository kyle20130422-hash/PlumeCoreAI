const path = require("node:path");

function number(value, fallback, min, max, label) {
  const n = value === undefined || value === null ? fallback : Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(label + " 必須介於 " + min + " 與 " + max + " 之間。");
  return n;
}

function vector(value, fallback, min, max, label) {
  const source = value === undefined ? fallback : value;
  if (!Array.isArray(source) || source.length !== 3) throw new Error(label + " 必須是包含三個數字的陣列。");
  return source.map((v, i) => number(v, fallback[i], min, max, label + "[" + i + "]"));
}

function color(value, fallback, label) {
  const v = value === undefined ? fallback : String(value);
  if (!/^#[0-9a-f]{6}$/i.test(v)) throw new Error(label + " 必須使用 #RRGGBB 色碼。");
  return v.toLowerCase();
}

function relativeOutputPath(value) {
  const raw = String(value || "").trim().replace(/\\/g, "/");
  if (!raw || raw.length > 220 || raw.startsWith("/") || /^[a-z]:/i.test(raw)) throw new Error("3D 影片輸出路徑必須是工作區內的相對路徑。");
  const parts = raw.split("/");
  if (parts.some(part => !part || part === "." || part === ".." || /[<>:"|?*]/.test(part))) throw new Error("3D 影片輸出路徑包含不允許的字元。");
  const normalized = path.posix.normalize(raw);
  const extension = path.posix.extname(normalized).toLowerCase();
  if (extension && extension !== ".mp4") throw new Error("3D 影片輸出檔必須使用 .mp4 副檔名。");
  return extension ? normalized : normalized + ".mp4";
}

function validate3DScene(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("3D 場景指令必須是 JSON 物件。");
  const outputPath = relativeOutputPath(input.path);
  const quality = String(input.quality || "draft");
  const limits = {
    draft: { width: 854, height: 480, fps: 24, samples: 8, frames: 120, objects: 30, threads: 2, engine: "BLENDER_WORKBENCH" },
    standard: { width: 1280, height: 720, fps: 24, samples: 16, frames: 240, objects: 60, threads: 4, engine: "BLENDER_EEVEE_NEXT" },
    high: { width: 1920, height: 1080, fps: 30, samples: 32, frames: 360, objects: 80, threads: 8, engine: "BLENDER_EEVEE_NEXT" }
  };
  if (!Object.hasOwn(limits, quality)) throw new Error("3D 畫質必須是 draft、standard 或 high。");
  const limit = limits[quality];
  const width = number(input.width, limit.width, 320, limit.width, "width");
  const height = number(input.height, limit.height, 180, limit.height, "height");
  const fps = number(input.fps, Math.min(24, limit.fps), 12, limit.fps, "fps");
  const frameStart = number(input.frameStart, 1, 1, limit.frames, "frameStart");
  const frameEnd = number(input.frameEnd, Math.min(72, limit.frames), 1, limit.frames, "frameEnd");
  if (frameEnd < frameStart) throw new Error("frameEnd 不能小於 frameStart。");
  if (frameEnd - frameStart + 1 > limit.frames) throw new Error("目前畫質最多只能渲染 " + limit.frames + " 格。");

  const objectTypes = new Set(["cube", "sphere", "ico_sphere", "cylinder", "cone", "torus", "plane", "monkey", "text"]);
  const objects = Array.isArray(input.objects) ? input.objects : [];
  if (!objects.length || objects.length > limit.objects) throw new Error("目前畫質最多只能使用 " + limit.objects + " 個物件。");
  const names = new Set();
  const normalizedObjects = objects.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("第 " + (index + 1) + " 個物件格式不正確。");
    const type = String(item.type || "");
    if (!objectTypes.has(type)) throw new Error("第 " + (index + 1) + " 個物件類型不支援。");
    const name = String(item.name || type + "_" + (index + 1)).slice(0, 80);
    if (names.has(name)) throw new Error("3D 物件名稱不可重複：" + name);
    names.add(name);
    const material = item.material || {};
    const text = type === "text" ? String(item.text || "").slice(0, 120) : "";
    if (type === "text" && !text.trim()) throw new Error("文字物件不能是空白。");
    const keyframes = Array.isArray(item.keyframes) ? item.keyframes : [];
    if (keyframes.length > 12) throw new Error("每個物件最多只能設定 12 個動畫關鍵影格。");
    let previousFrame = 0;
    const normalizedKeyframes = keyframes.map((keyframe, frameIndex) => {
      const frame = number(keyframe.frame, 1, frameStart, frameEnd, "keyframes.frame");
      if (frame <= previousFrame) throw new Error("物件 " + name + " 的關鍵影格必須依照時間遞增且不能重複。");
      previousFrame = frame;
      const result = { frame };
      if (keyframe.location !== undefined) result.location = vector(keyframe.location, [0, 0, 0], -100, 100, "keyframes.location");
      if (keyframe.rotation !== undefined) result.rotation = vector(keyframe.rotation, [0, 0, 0], -3600, 3600, "keyframes.rotation");
      if (keyframe.scale !== undefined) result.scale = vector(keyframe.scale, [1, 1, 1], 0.05, 20, "keyframes.scale");
      if (Object.keys(result).length === 1) throw new Error("關鍵影格至少需要 location、rotation 或 scale。");
      return result;
    });
    return {
      name, type, text,
      location: vector(item.location, [0, 0, 0], -100, 100, "object.location"),
      rotation: vector(item.rotation, [0, 0, 0], -3600, 3600, "object.rotation"),
      scale: vector(item.scale, [1, 1, 1], 0.05, 20, "object.scale"),
      bevel: number(item.bevel, type === "text" ? 0.03 : 0, 0, 0.5, "object.bevel"),
      material: {
        color: color(material.color, "#7ad7bf", "material.color"),
        metallic: number(material.metallic, 0, 0, 1, "material.metallic"),
        roughness: number(material.roughness, 0.55, 0.02, 1, "material.roughness"),
        emission: number(material.emission, 0, 0, 5, "material.emission")
      },
      keyframes: normalizedKeyframes
    };
  });

  const lights = Array.isArray(input.lights) ? input.lights : [];
  if (lights.length > 8) throw new Error("最多只能設定 8 盞燈光。");
  const normalizedLights = lights.map((light, index) => {
    const type = ["AREA", "POINT", "SUN"].includes(String(light.type || "AREA").toUpperCase()) ? String(light.type || "AREA").toUpperCase() : null;
    if (!type) throw new Error("第 " + (index + 1) + " 盞燈光類型不支援。");
    return {
      type,
      location: vector(light.location, [4, -4, 7], -100, 100, "light.location"),
      rotation: vector(light.rotation, [0, 0, 0], -3600, 3600, "light.rotation"),
      color: color(light.color, "#ffffff", "light.color"),
      power: number(light.power, 1200, 1, 100000, "light.power"),
      size: number(light.size, 5, 0.1, 50, "light.size")
    };
  });

  const camera = input.camera || {};
  return {
    path: outputPath,
    quality,
    width, height, fps, frameStart, frameEnd,
    samples: number(input.samples, Math.min(8, limit.samples), 1, limit.samples, "samples"),
    threads: limit.threads,
    engine: limit.engine,
    background: color(input.background, "#151c29", "background"),
    camera: {
      location: vector(camera.location, [8, -12, 8], -200, 200, "camera.location"),
      target: vector(camera.target, [0, 0, 0], -100, 100, "camera.target"),
      lens: number(camera.lens, 50, 18, 120, "camera.lens")
    },
    lights: normalizedLights.length ? normalizedLights : [{
      type: "AREA", location: [4, -4, 7], rotation: [25, 0, 25], color: "#ffffff", power: 1400, size: 5
    }],
    objects: normalizedObjects
  };
}

module.exports = { validate3DScene, relativeOutputPath };

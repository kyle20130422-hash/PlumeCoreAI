const path = require("node:path");

const COLOR_NAMES = new Set(["transparent", "white", "black", "red", "green", "blue", "yellow", "orange", "purple", "gray", "grey"]);
const FONT_FAMILIES = new Set(["Arial", "Segoe UI", "Georgia", "Consolas", "sans-serif", "serif", "monospace"]);
const MOTION_KEYS = new Set(["x", "y", "scale", "rotation", "opacity"]);

function finiteNumber(value, fallback, min, max, label) {
  const number = value === undefined || value === null ? fallback : Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new Error(label + " 必須介於 " + min + " 與 " + max + " 之間。");
  }
  return number;
}

function safeColor(value, fallback, label) {
  const color = value === undefined || value === null ? fallback : String(value).trim();
  if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color) && !COLOR_NAMES.has(color.toLowerCase())) {
    throw new Error(label + " 必須使用十六進位色碼或支援的基本顏色名稱。");
  }
  return color;
}

function outputPath(value, extension) {
  const raw = String(value || "").trim().replace(/\\/g, "/");
  if (!raw || raw.length > 220 || raw.includes("\0") || raw.startsWith("/") || /^[a-z]:/i.test(raw) || raw.startsWith("//")) {
    throw new Error("輸出路徑必須是工作區內的相對路徑。");
  }
  const parts = raw.split("/");
  if (parts.some(part => !part || part === "." || part === ".." || /[<>:"|?*]/.test(part))) {
    throw new Error("輸出路徑包含不允許的資料夾或檔名字元。");
  }
  const normalized = path.posix.normalize(raw);
  if (normalized.startsWith("../") || normalized === "..") throw new Error("輸出路徑不能離開工作區。");
  const ext = path.posix.extname(normalized).toLowerCase();
  if (!ext) return normalized + extension;
  if (ext !== extension) throw new Error("這項素材必須使用 " + extension + " 副檔名。");
  return normalized;
}

function normalizeMotion(input, duration) {
  if (input === undefined || input === null) return null;
  if (typeof input !== "object" || Array.isArray(input)) throw new Error("motion 必須是物件。");
  const from = {};
  const to = {};
  for (const key of MOTION_KEYS) {
    if (input.from?.[key] !== undefined) from[key] = finiteNumber(input.from[key], 0, key === "opacity" ? 0 : key === "scale" ? 0.05 : -10000, key === "opacity" ? 1 : key === "scale" ? 20 : 10000, "motion.from." + key);
    if (input.to?.[key] !== undefined) to[key] = finiteNumber(input.to[key], 0, key === "opacity" ? 0 : key === "scale" ? 0.05 : -10000, key === "opacity" ? 1 : key === "scale" ? 20 : 10000, "motion.to." + key);
  }
  if (!Object.keys(from).length && !Object.keys(to).length) throw new Error("motion 至少需要一個 from 或 to 屬性。");
  const easing = ["linear", "ease-in", "ease-out", "ease-in-out"].includes(input.easing) ? input.easing : "ease-in-out";
  const delay = finiteNumber(input.delay, 0, 0, duration, "motion.delay");
  const motionDuration = finiteNumber(input.duration, duration - delay, 0.1, duration, "motion.duration");
  if (delay + motionDuration > duration + 0.000001) {
    throw new Error("motion.delay + motion.duration 不能超過影片總長度。");
  }
  return { from, to, delay, duration: motionDuration, easing };
}

function normalizeElement(element, index, duration) {
  if (!element || typeof element !== "object" || Array.isArray(element)) throw new Error("第 " + (index + 1) + " 個畫面元素格式不正確。");
  const type = String(element.type || "");
  if (!["rect", "circle", "line", "text", "polygon", "path"].includes(type)) throw new Error("第 " + (index + 1) + " 個元素類型不支援。");
  const normalized = {
    type,
    x: finiteNumber(element.x, 0, -10000, 10000, "element.x"),
    y: finiteNumber(element.y, 0, -10000, 10000, "element.y"),
    width: finiteNumber(element.width, type === "circle" ? 100 : 160, 0, 4096, "element.width"),
    height: finiteNumber(element.height, type === "circle" ? 100 : 80, 0, 4096, "element.height"),
    radius: finiteNumber(element.radius, 16, 0, 2048, "element.radius"),
    fill: safeColor(element.fill, "#ffffff", "element.fill"),
    stroke: element.stroke ? safeColor(element.stroke, "", "element.stroke") : "",
    lineWidth: finiteNumber(element.lineWidth, 2, 0, 128, "element.lineWidth"),
    opacity: finiteNumber(element.opacity, 1, 0, 1, "element.opacity"),
    rotation: finiteNumber(element.rotation, 0, -3600, 3600, "element.rotation"),
    text: String(element.text || "").slice(0, 400),
    fontSize: finiteNumber(element.fontSize, 36, 8, 256, "element.fontSize"),
    fontFamily: FONT_FAMILIES.has(element.fontFamily) ? element.fontFamily : "Segoe UI",
    align: ["left", "center", "right"].includes(element.align) ? element.align : "left",
    points: []
  };
  if (type === "path") {
    const pathData = String(element.pathData || "").trim();
    if (!pathData || pathData.length > 5000 || !/[Mm]/.test(pathData) || /[^MmLlHhVvCcQqZz0-9.,+\-\s]/.test(pathData)) {
      throw new Error("向量路徑只能使用 M/L/H/V/C/Q/Z 繪圖命令及數字參數，且不得超過 5000 字元。");
    }
    normalized.pathData = pathData;
  }
  if (type === "polygon") {
    if (!Array.isArray(element.points) || element.points.length < 3 || element.points.length > 32) {
      throw new Error("多邊形至少需要 3 個、最多 32 個頂點。");
    }
    normalized.points = element.points.map((point, pointIndex) => ({
      x: finiteNumber(point?.x, 0, -4096, 4096, "polygon.points[" + pointIndex + "].x"),
      y: finiteNumber(point?.y, 0, -4096, 4096, "polygon.points[" + pointIndex + "].y")
    }));
  }
  normalized.motion = normalizeMotion(element.motion, duration);
  return normalized;
}

function parseMediaTextCommand(text) {
  const source = String(text || "");
  const startMarker = "[[PLUME_MEDIA_COMMAND]]";
  const endMarker = "[[/PLUME_MEDIA_COMMAND]]";
  const starts = source.split(startMarker).length - 1;
  const ends = source.split(endMarker).length - 1;
  if (!starts && !ends) return null;
  if (starts !== 1 || ends !== 1) throw new Error("每則回答只能包含一組完整的 PLUME_MEDIA_COMMAND 指令區塊。");
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker);
  if (end < start + startMarker.length) throw new Error("素材指令結束標記位置不正確。");
  const jsonText = source.slice(start + startMarker.length, end).trim();
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("素材指令區塊必須包含有效 JSON。");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("素材指令必須是 JSON 物件。");
  if (!["media_create_image", "media_create_video", "media_create_3d_video"].includes(parsed.tool)) {
    throw new Error("文字素材指令只允許 media_create_image 或 media_create_video。");
  }
  if (!parsed.args || typeof parsed.args !== "object" || Array.isArray(parsed.args)) {
    throw new Error("素材指令 args 必須是 JSON 物件。");
  }
  const remainingText = (source.slice(0, start) + source.slice(end + endMarker.length)).trim();
  return { tool: parsed.tool, args: parsed.args, remainingText };
}

function validateMediaSpec(kind, input) {
  if (kind !== "image" && kind !== "video") throw new Error("不支援的素材類型。");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("素材參數必須是 JSON 物件。");
  const extension = kind === "image" ? ".png" : ".webm";
  const pathValue = outputPath(input.path, extension);
  const width = finiteNumber(input.width, kind === "image" ? 1280 : 1280, 64, kind === "image" ? 2048 : 1280, "width");
  const height = finiteNumber(input.height, kind === "image" ? 720 : 720, 64, kind === "image" ? 2048 : 720, "height");
  const maxPixels = kind === "image" ? 3500000 : 921600;
  if (width * height > maxPixels) throw new Error("畫布像素總量超過安全上限。");
  const duration = kind === "video" ? finiteNumber(input.duration, 5, 1, 12, "duration") : 0;
  const fps = kind === "video" ? finiteNumber(input.fps, 24, 12, 30, "fps") : 0;
  const elements = Array.isArray(input.elements) ? input.elements : [];
  if (elements.length > 80) throw new Error("每張畫面最多只能包含 80 個元素。");
  return {
    kind,
    path: pathValue,
    width,
    height,
    background: safeColor(input.background, "#10151c", "background"),
    fps,
    duration,
    elements: elements.map((element, index) => normalizeElement(element, index, duration || 1))
  };
}

module.exports = { validateMediaSpec, parseMediaTextCommand };

const canvas = document.getElementById("mediaCanvas");
const ctx = canvas.getContext("2d", { alpha: false });

function ease(value, type) {
  const t = Math.max(0, Math.min(1, value));
  if (type === "ease-in") return t * t;
  if (type === "ease-out") return 1 - (1 - t) * (1 - t);
  if (type === "ease-in-out") return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  return t;
}
function lerp(a, b, t) { return a + (b - a) * t; }
function paint(ctx, color) { return color || "#ffffff"; }

function drawElement(element, seconds, totalDuration) {
  const motion = element.motion;
  let x = element.x, y = element.y, scale = 1, rotation = element.rotation, opacity = element.opacity;
  if (motion) {
    const progress = ease((seconds - motion.delay) / motion.duration, motion.easing);
    for (const key of ["x", "y", "scale", "rotation", "opacity"]) {
      const start = motion.from[key] ?? (key === "x" ? element.x : key === "y" ? element.y : key === "scale" ? 1 : key === "rotation" ? element.rotation : element.opacity);
      const end = motion.to[key] ?? start;
      const value = lerp(start, end, progress);
      if (key === "x") x = value;
      else if (key === "y") y = value;
      else if (key === "scale") scale = value;
      else if (key === "rotation") rotation = value;
      else opacity = value;
    }
  }
  const width = element.width, height = element.height;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
  ctx.translate(x + width / 2, y + height / 2);
  ctx.rotate(rotation * Math.PI / 180);
  ctx.scale(scale, scale);
  ctx.translate(-width / 2, -height / 2);
  ctx.fillStyle = paint(ctx, element.fill);
  ctx.strokeStyle = element.stroke || element.fill;
  ctx.lineWidth = element.lineWidth;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  if (element.type === "rect") {
    const radius = Math.min(element.radius, width / 2, height / 2);
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(0, 0, width, height, radius);
    else ctx.rect(0, 0, width, height);
    if (element.fill) ctx.fill();
    if (element.stroke) ctx.stroke();
  } else if (element.type === "circle") {
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, Math.min(width, height) / 2 || element.radius, 0, Math.PI * 2);
    if (element.fill) ctx.fill();
    if (element.stroke) ctx.stroke();
  } else if (element.type === "line") {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(width, height);
    ctx.stroke();
  } else if (element.type === "polygon") {
    ctx.beginPath();
    element.points.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.closePath();
    if (element.fill) ctx.fill();
    if (element.stroke) ctx.stroke();
  } else if (element.type === "path") {
    const vectorPath = new Path2D(element.pathData);
    if (element.fill) ctx.fill(vectorPath);
    if (element.stroke) ctx.stroke(vectorPath);
  } else if (element.type === "text") {
    ctx.font = "700 " + element.fontSize + "px " + JSON.stringify(element.fontFamily);
    ctx.textAlign = element.align;
    ctx.textBaseline = "top";
    const lines = element.text.split("\n").slice(0, 8);
    lines.forEach((line, index) => ctx.fillText(line, element.align === "center" ? width / 2 : element.align === "right" ? width : 0, index * element.fontSize * 1.25, Math.max(1, width)));
  }
  ctx.restore();
}

function drawFrame(spec, seconds) {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = spec.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  spec.elements.forEach(element => drawElement(element, seconds, spec.duration || 0));
  ctx.restore();
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

async function plumeRenderMedia(spec) {
  canvas.width = spec.width;
  canvas.height = spec.height;
  if (spec.kind === "image") {
    drawFrame(spec, 0);
    return "data:image/png;base64," + canvas.toDataURL("image/png").split(",")[1];
  }
  if (!window.MediaRecorder || !canvas.captureStream) throw new Error("此 Electron 版本不支援內建影片錄製。");
  const stream = canvas.captureStream(spec.fps);
  const mimeType = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType) {
    stream.getTracks().forEach(track => track.stop());
    throw new Error("瀏覽器沒有可用的 WebM 編碼器。");
  }
  const chunks = [];
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2400000 });
  const stopped = new Promise((resolve, reject) => {
    recorder.onerror = event => reject(event.error || new Error("影片錄製失敗。"));
    recorder.onstop = async () => {
      try {
        const blob = new Blob(chunks, { type: mimeType });
        const buffer = await blob.arrayBuffer();
        resolve("data:video/webm;base64," + toBase64(buffer));
      } catch (error) { reject(error); }
    };
  });
  recorder.ondataavailable = event => { if (event.data && event.data.size) chunks.push(event.data); };
  recorder.start(250);
  const frameCount = Math.max(1, Math.ceil(spec.duration * spec.fps));
  const delay = 1000 / spec.fps;
  for (let frame = 0; frame < frameCount; frame++) {
    drawFrame(spec, frame / spec.fps);
    await new Promise(resolve => setTimeout(resolve, delay));
  }
  recorder.stop();
  const result = await stopped;
  stream.getTracks().forEach(track => track.stop());
  return result;
}

window.plumeRenderMedia = plumeRenderMedia;

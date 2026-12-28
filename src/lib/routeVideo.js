/**
 * Video vertical del recorrido para compartir (estilo "Relive", sin mapa de
 * fondo: OpenStreetMap no permite usar sus mapas dentro de un video).
 *
 * El trazo se dibuja con los colores de zona sobre el fondo de la marca, con
 * un punto que avanza y los datos en vivo; al final, la tarjeta de resumen.
 * Se graba en el navegador con MediaRecorder (MP4 si el equipo lo permite,
 * si no WebM). Sin dependencias.
 */
import { replayAt, segmentsUpTo, fmtClock } from "./routeMap.js";

export const VIDEO_W = 720;
export const VIDEO_H = 1280;
// ~42 s: el recorrido se dibuja en 36 s y el resumen queda 6 s en pantalla.
export const VIDEO_SECONDS = 42;
const ROUTE_SECONDS = 36;

const NAVY = "#0d1f38";
const NAVY_2 = "#16305a";
const ORANGE = "#f97316";

/** Proyección equirectangular que encaja la ruta en una caja manteniendo proporciones. */
export function makeProjector(coords, box) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const [lat, lng] of coords) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const spanX = Math.max(1e-9, (maxLng - minLng) * k);
  const spanY = Math.max(1e-9, maxLat - minLat);
  const scale = Math.min(box.w / spanX, box.h / spanY);
  const offX = box.x + (box.w - spanX * scale) / 2;
  const offY = box.y + (box.h - spanY * scale) / 2;
  return ([lat, lng]) => [offX + (lng - minLng) * k * scale, offY + (maxLat - lat) * scale];
}

function fmtPace(s) {
  if (!(s > 0)) return "—";
  const m = Math.floor(s / 60);
  const ss = Math.round(s % 60);
  return ss === 60 ? `${m + 1}:00` : `${m}:${String(ss).padStart(2, "0")}`;
}
const fmtKm = (km) => (km == null ? "—" : km.toFixed(2).replace(".", ","));

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function strokePath(ctx, pts, project) {
  if (pts.length < 2) return;
  ctx.beginPath();
  const [x0, y0] = project(pts[0]);
  ctx.moveTo(x0, y0);
  for (let i = 1; i < pts.length; i += 1) {
    const [x, y] = project(pts[i]);
    ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function stat(ctx, x, label, value, unit) {
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(255,255,255,.6)";
  ctx.font = "800 22px system-ui, sans-serif";
  ctx.fillText(label, x, 1106);
  ctx.fillStyle = "#fff";
  ctx.font = "900 50px system-ui, sans-serif";
  ctx.fillText(value, x, 1162);
  const w = ctx.measureText(value).width;
  ctx.fillStyle = ORANGE;
  ctx.font = "800 24px system-ui, sans-serif";
  ctx.fillText(unit, x + w + 6, 1162);
}

/**
 * @param {object} scene {coords, dist, time, segments, title, subtitle, summary: {km, time, pace, hr}}
 * @param {number} t segundos del video (0 … VIDEO_SECONDS)
 */
export function drawRouteVideoFrame(ctx, scene, t) {
  const W = VIDEO_W;
  const H = VIDEO_H;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, NAVY_2);
  g.addColorStop(1, NAVY);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Encabezado
  ctx.textAlign = "left";
  ctx.fillStyle = ORANGE;
  ctx.font = "900 22px system-ui, sans-serif";
  ctx.fillText("RUNNING APEX FLOW", 48, 78);
  ctx.fillStyle = "#fff";
  ctx.font = "900 50px system-ui, sans-serif";
  const title = String(scene.title || "Mi entreno");
  ctx.fillText(title.length > 24 ? `${title.slice(0, 23)}…` : title, 48, 140);
  ctx.fillStyle = "rgba(255,255,255,.7)";
  ctx.font = "600 26px system-ui, sans-serif";
  ctx.fillText(scene.subtitle || "", 48, 180);

  const project = scene.project;
  const progress = Math.min(1, t / ROUTE_SECONDS);
  const at = replayAt(scene, progress);

  // Ruta completa tenue
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(255,255,255,.13)";
  ctx.lineWidth = 10;
  strokePath(ctx, scene.coords, project);

  // Recorrido hasta ahora, con colores de zona
  const vis = segmentsUpTo(scene.segments, at.idx, at.point);
  ctx.strokeStyle = "rgba(0,0,0,.45)";
  ctx.lineWidth = 16;
  for (const s of vis) strokePath(ctx, s.positions, project);
  ctx.lineWidth = 10;
  for (const s of vis) {
    ctx.strokeStyle = s.color;
    strokePath(ctx, s.positions, project);
  }

  // Inicio
  const [sx, sy] = project(scene.coords[0]);
  ctx.fillStyle = "#16a34a";
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(sx, sy, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Punto que avanza, con halo
  const [px, py] = project(at.point);
  const halo = ctx.createRadialGradient(px, py, 0, px, py, 46);
  halo.addColorStop(0, "rgba(249,115,22,.55)");
  halo.addColorStop(1, "rgba(249,115,22,0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(px, py, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(px, py, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ORANGE;
  ctx.beginPath();
  ctx.arc(px, py, 7, 0, Math.PI * 2);
  ctx.fill();

  // Datos en vivo
  ctx.fillStyle = "rgba(255,255,255,.08)";
  roundRect(ctx, 32, 1060, W - 64, 140, 24);
  ctx.fill();
  stat(ctx, 64, "DISTANCIA", fmtKm(at.km), "km");
  stat(ctx, 300, "TIEMPO", fmtClock(at.elapsedS), "");
  stat(ctx, 500, "RITMO", fmtPace(at.paceS), "/km");

  // Resumen final
  if (t > ROUTE_SECONDS) {
    const a = Math.min(1, (t - ROUTE_SECONDS) / 0.8);
    ctx.globalAlpha = a;
    ctx.fillStyle = "rgba(13,31,56,.82)";
    ctx.fillRect(0, 0, W, H);
    const s = scene.summary || {};
    ctx.textAlign = "center";
    ctx.fillStyle = ORANGE;
    ctx.font = "900 28px system-ui, sans-serif";
    ctx.fillText("ENTRENO COMPLETADO", W / 2, 420);
    ctx.fillStyle = "#fff";
    ctx.font = "900 150px system-ui, sans-serif";
    ctx.fillText(s.km != null ? String(s.km).replace(".", ",") : "—", W / 2, 590);
    ctx.font = "800 40px system-ui, sans-serif";
    ctx.fillStyle = "rgba(255,255,255,.75)";
    ctx.fillText("kilómetros", W / 2, 645);
    const rows = [["TIEMPO", s.time], ["RITMO", s.pace ? `${s.pace}/km` : null], ["FC MEDIA", s.hr ? `${s.hr} lpm` : null]].filter((r) => r[1]);
    rows.forEach(([k, v], i) => {
      const x = (W / (rows.length + 1)) * (i + 1);
      ctx.fillStyle = "rgba(255,255,255,.6)";
      ctx.font = "800 22px system-ui, sans-serif";
      ctx.fillText(k, x, 760);
      ctx.fillStyle = "#fff";
      ctx.font = "900 40px system-ui, sans-serif";
      ctx.fillText(v, x, 810);
    });
    ctx.fillStyle = "rgba(255,255,255,.55)";
    ctx.font = "700 24px system-ui, sans-serif";
    ctx.fillText(scene.subtitle || "", W / 2, 900);
    ctx.globalAlpha = 1;
    ctx.textAlign = "left";
  }
}

/** MP4 si el equipo lo graba (mejor para Instagram/WhatsApp); si no, WebM. */
export function pickVideoMime() {
  const MR = globalThis.MediaRecorder;
  if (!MR?.isTypeSupported) return null;
  const options = [
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  return options.find((m) => MR.isTypeSupported(m)) || null;
}

export function canRecordVideo() {
  return Boolean(pickVideoMime() && typeof HTMLCanvasElement !== "undefined" && HTMLCanvasElement.prototype.captureStream);
}

/**
 * Graba el video en tiempo real (≈15 s). onProgress(0..1).
 * @returns {Promise<{blob: Blob, mime: string, ext: string}>}
 */
export function recordRouteVideo(scene, { onProgress, fps = 30 } = {}) {
  return new Promise((resolve, reject) => {
    const mime = pickVideoMime();
    if (!mime) {
      reject(new Error("Este equipo no puede grabar video"));
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = VIDEO_W;
    canvas.height = VIDEO_H;
    const ctx = canvas.getContext("2d");
    const project = makeProjector(scene.coords, { x: 70, y: 240, w: VIDEO_W - 140, h: 780 });
    const full = { ...scene, project };
    drawRouteVideoFrame(ctx, full, 0);
    const stream = canvas.captureStream(fps);
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 3_000_000 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    rec.onerror = (e) => reject(e?.error || new Error("Error al grabar"));
    rec.onstop = () => {
      const type = mime.split(";")[0];
      resolve({ blob: new Blob(chunks, { type }), mime: type, ext: type === "video/mp4" ? "mp4" : "webm" });
    };
    rec.start(250);
    const t0 = performance.now();
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      drawRouteVideoFrame(ctx, full, Math.min(t, VIDEO_SECONDS));
      onProgress?.(Math.min(1, t / VIDEO_SECONDS));
      if (t < VIDEO_SECONDS) requestAnimationFrame(tick);
      else setTimeout(() => rec.stop(), 150);
    };
    requestAnimationFrame(tick);
  });
}

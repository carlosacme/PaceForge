/**
 * Tarjeta para compartir un entreno hecho (1080x1350, formato vertical de
 * Instagram y WhatsApp). Se dibuja en <canvas>, sin librerías.
 *
 * shareCardData() es puro (pruebas en node); drawShareCard() pinta.
 */
import { getWorkoutDetailGroups } from "./intervals.js";
import { computeWorkoutTotals } from "./workoutTotals.js";
import {
  workoutExecutedKm,
  workoutExecutedDurationMin,
  workoutExecutedPaceSec,
  formatExecutedDuration,
  formatPacePerKm,
} from "../../lib/executedSummaries.js";

const TYPE_LABEL = { easy: "Rodaje suave", recovery: "Recuperación", long: "Largo", tempo: "Tempo", interval: "Intervalos", race: "Carrera" };
const TONE_COLOR = { easy: "#5eead4", steady: "#fbbf24", hard: "#fb923c", rest: "#cbd5e1" };

export const SHARE_W = 1080;
export const SHARE_H = 1350;

function fmtDateEs(ymd) {
  const s = String(ymd || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" });
}

export function shareCardData(w, vdot = 42.5) {
  const km = Number(workoutExecutedKm(w)) || 0;
  const plannedKm = Number(w?.total_km) || 0;
  const mins = workoutExecutedDurationMin(w);
  const pace = workoutExecutedPaceSec(w);
  let segments = [];
  try {
    segments = computeWorkoutTotals(getWorkoutDetailGroups(w || {}, vdot).groups).segments || [];
  } catch {
    segments = [];
  }
  const kmShown = km > 0 ? km : plannedKm;
  return {
    title: String(w?.title || "Entreno").replace(/^S\d+\s+\w+\s+-\s+/, "").trim(),
    typeLabel: TYPE_LABEL[w?.type] || "Entreno",
    date: fmtDateEs(w?.scheduled_date),
    km: kmShown > 0 ? String(Number(kmShown.toFixed(kmShown >= 10 ? 1 : 2))) : null,
    kmIsReal: km > 0,
    duration: mins ? formatExecutedDuration(mins) : null,
    pace: pace ? formatPacePerKm(pace) : null,
    rpe: Number(w?.rpe) > 0 ? Number(w.rpe) : null,
    segments: segments.map((s) => ({ secs: s.secs, height: s.height, color: TONE_COLOR[s.tone] || TONE_COLOR.easy })),
  };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx, text, maxW, size, weight = 800) {
  let s = size;
  ctx.font = `${weight} ${s}px "Plus Jakarta Sans", system-ui, sans-serif`;
  while (ctx.measureText(text).width > maxW && s > 28) {
    s -= 2;
    ctx.font = `${weight} ${s}px "Plus Jakarta Sans", system-ui, sans-serif`;
  }
  return s;
}

export function drawShareCard(canvas, data, { athleteName = "" } = {}) {
  canvas.width = SHARE_W;
  canvas.height = SHARE_H;
  const ctx = canvas.getContext("2d");
  const F = (w, s) => `${w} ${s}px "Plus Jakarta Sans", system-ui, sans-serif`;

  // Fondo navy con un brillo naranja suave arriba a la derecha.
  ctx.fillStyle = "#0d1f38";
  ctx.fillRect(0, 0, SHARE_W, SHARE_H);
  const glow = ctx.createRadialGradient(920, 120, 20, 920, 120, 700);
  glow.addColorStop(0, "rgba(234,88,12,.45)");
  glow.addColorStop(1, "rgba(234,88,12,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SHARE_W, SHARE_H);

  const X = 90;
  // Tipo + fecha
  ctx.fillStyle = "#ff8a3d";
  ctx.font = F(800, 34);
  ctx.fillText(data.typeLabel.toUpperCase(), X, 170);
  ctx.fillStyle = "rgba(248,250,252,.7)";
  ctx.font = F(600, 34);
  if (data.date) ctx.fillText(data.date.charAt(0).toUpperCase() + data.date.slice(1), X, 222);

  // Título
  ctx.fillStyle = "#f8fafc";
  fitText(ctx, data.title, SHARE_W - 2 * X, 64, 900);
  ctx.fillText(data.title, X, 320);

  // Km grande
  if (data.km) {
    ctx.fillStyle = "#ffffff";
    ctx.font = F(900, 230);
    ctx.fillText(data.km, X - 8, 590);
    const w = ctx.measureText(data.km).width;
    ctx.fillStyle = "#ff8a3d";
    ctx.font = F(800, 70);
    ctx.fillText("km", X + w + 10, 590);
  }

  // Métricas
  const stats = [
    ["Tiempo", data.duration],
    ["Ritmo", data.pace],
    ["Esfuerzo", data.rpe ? `${data.rpe}/10` : null],
  ].filter(([, v]) => v);
  const colW = (SHARE_W - 2 * X) / Math.max(stats.length, 1);
  stats.forEach(([label, value], i) => {
    const x = X + i * colW;
    ctx.fillStyle = "rgba(248,250,252,.6)";
    ctx.font = F(700, 30);
    ctx.fillText(label, x, 690);
    ctx.fillStyle = "#f8fafc";
    fitText(ctx, value, colW - 20, 58, 800);
    ctx.fillText(value, x, 755);
  });

  // Perfil de intensidad
  const segs = data.segments || [];
  if (segs.length) {
    const top = 840, h = 230, w = SHARE_W - 2 * X;
    roundRect(ctx, X - 24, top - 30, w + 48, h + 70, 32);
    ctx.fillStyle = "rgba(255,255,255,.05)";
    ctx.fill();
    const total = segs.reduce((a, s) => a + (s.secs || 60), 0) || 1;
    const gap = segs.length > 40 ? 2 : 6;
    const usable = w - gap * (segs.length - 1);
    let x = X;
    for (const s of segs) {
      const sw = Math.max(4, (usable * (s.secs || 60)) / total);
      const sh = Math.max(16, h * Math.min(1, s.height || 0.3));
      roundRect(ctx, x, top + h - sh, sw, sh, Math.min(10, sw / 2));
      ctx.fillStyle = s.color;
      ctx.fill();
      x += sw + gap;
    }
  }

  // Pie: atleta + marca
  ctx.fillStyle = "rgba(248,250,252,.85)";
  ctx.font = F(700, 34);
  if (athleteName) ctx.fillText(athleteName, X, SHARE_H - 110);
  ctx.fillStyle = "#f8fafc";
  ctx.font = F(900, 36);
  const brand = "RUNNING";
  ctx.fillText(brand, X, SHARE_H - 60);
  let bx = X + ctx.measureText(brand).width;
  ctx.fillStyle = "#ff8a3d";
  ctx.fillText("APEX", bx, SHARE_H - 60);
  bx += ctx.measureText("APEX").width;
  ctx.fillStyle = "#f8fafc";
  ctx.fillText("FLOW", bx, SHARE_H - 60);
  return canvas;
}

/** Comparte la imagen (Web Share con archivo) o la descarga. Devuelve cómo salió. */
export async function shareOrDownload(canvas, fileName) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return "error";
  return shareBlobOrDownload(blob, fileName);
}

const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1] || "");
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

/**
 * App nativa (Android/iOS): el WebView no trae Web Share ni descargas, así que
 * se escribe el archivo en la caché y se abre la hoja de compartir del sistema
 * (Instagram, WhatsApp, TikTok, Guardar en galería…). Necesita los plugins
 * Share y Filesystem en la app instalada; si es una versión vieja devuelve null.
 */
async function shareNative(blob, fileName, title) {
  const { Capacitor } = await import("@capacitor/core");
  if (!Capacitor.isNativePlatform()) return null;
  if (!Capacitor.isPluginAvailable("Share") || !Capacitor.isPluginAvailable("Filesystem")) return "needs_update";
  const [{ Share }, { Filesystem, Directory }] = await Promise.all([import("@capacitor/share"), import("@capacitor/filesystem")]);
  const data = await blobToBase64(blob);
  const { uri } = await Filesystem.writeFile({ path: fileName, data, directory: Directory.Cache });
  try {
    await Share.share({ title, files: [uri], dialogTitle: "Compartir" });
    return "shared";
  } catch (e) {
    return /cancel/i.test(String(e?.message || e)) ? "cancelled" : "error";
  }
}

/** Comparte un archivo (Web Share) o lo descarga si el equipo no puede. */
export async function shareBlobOrDownload(blob, fileName, title = "Mi entreno") {
  try {
    const native = await shareNative(blob, fileName, title);
    if (native) return native;
  } catch {
    /* sigue con la vía web */
  }
  const file = typeof File !== "undefined" ? new File([blob], fileName, { type: blob.type || "image/png" }) : null;
  try {
    if (file && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title });
      return "shared";
    }
  } catch (e) {
    if (e?.name === "AbortError") return "cancelled";
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return "downloaded";
  } catch {
    return "error";
  }
}

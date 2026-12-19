/**
 * Análisis de técnica de carrera a partir de puntos del cuerpo (MediaPipe Pose)
 * en un video de perfil. Todo es geometría sobre coordenadas normalizadas
 * (x a la derecha, y hacia abajo). Sin dependencias: se prueba en node.
 *
 * frames: [{ t: segundos, lm: [{x,y,visibility}] × 33 }]
 */

// Índices de MediaPipe Pose.
export const LM = {
  nose: 0, lEar: 7, rEar: 8,
  lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
  lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28, lFoot: 31, rFoot: 32,
};

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mean = (xs) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const pct = (xs, p) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))))];
};
/** Ángulo en b (grados) formado por a-b-c. */
export function angleAt(a, b, c) {
  const v1 = { x: a.x - b.x, y: a.y - b.y };
  const v2 = { x: c.x - b.x, y: c.y - b.y };
  const d = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
  if (!d) return null;
  const cos = Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / d));
  return (Math.acos(cos) * 180) / Math.PI;
}

const usable = (f) => f && Array.isArray(f.lm) && f.lm.length >= 33;

/** +1 si corre hacia la derecha de la imagen, -1 hacia la izquierda. */
export function runDirection(frames) {
  const v = frames.filter(usable).map((f) => {
    const ear = mid(f.lm[LM.lEar], f.lm[LM.rEar]);
    return f.lm[LM.nose].x - ear.x;
  });
  const m = mean(v);
  return m == null ? 1 : (m >= 0 ? 1 : -1);
}

/** Lado más visible para la cámara ("l" o "r"). */
export function nearSide(frames) {
  let l = 0; let r = 0;
  for (const f of frames.filter(usable)) {
    l += (f.lm[LM.lHip].visibility ?? 1) + (f.lm[LM.lKnee].visibility ?? 1) + (f.lm[LM.lAnkle].visibility ?? 1);
    r += (f.lm[LM.rHip].visibility ?? 1) + (f.lm[LM.rKnee].visibility ?? 1) + (f.lm[LM.rAnkle].visibility ?? 1);
  }
  return l >= r ? "l" : "r";
}

/**
 * Apoyos: para cada pie, el punto más bajo del tobillo en cada zancada
 * (máximo local de y), separados al menos minGap segundos.
 */
export function footContacts(frames, side, minGap = 0.4) {
  const f = frames.filter(usable);
  const k = side === "l" ? LM.lAnkle : LM.rAnkle;
  const ys = f.map((x) => x.lm[k].y);
  const lo = pct(ys, 15); const hi = pct(ys, 95);
  if (lo == null || hi - lo < 0.01) return [];
  const thr = lo + (hi - lo) * 0.6;
  const out = [];
  for (let i = 1; i < f.length - 1; i += 1) {
    const y = ys[i];
    if (y < thr || y < ys[i - 1] || y < ys[i + 1]) continue;
    const last = out[out.length - 1];
    if (last && f[i].t - last.t < minGap) {
      if (y > ys[last.i]) out[out.length - 1] = { i, t: f[i].t, frame: f[i] };
      continue;
    }
    out.push({ i, t: f[i].t, frame: f[i] });
  }
  return out;
}

/**
 * Cadencia por el rebote de la cadera: sube y baja una vez por paso, así que
 * su periodo (autocorrelación) es el tiempo entre pasos. Más robusto que
 * contar apoyos, porque la cámara a veces confunde pie izquierdo y derecho.
 */
export function cadenceFromBounce(frames, { min = 130, max = 230 } = {}) {
  const f = frames.filter(usable);
  if (f.length < 20) return null;
  const span = f[f.length - 1].t - f[0].t;
  if (span < 2) return null;
  // Remuestreo a 30 Hz.
  const hz = 30;
  const n = Math.floor(span * hz);
  const ys = [];
  let j = 0;
  for (let k = 0; k < n; k += 1) {
    const t = f[0].t + k / hz;
    while (j < f.length - 2 && f[j + 1].t < t) j += 1;
    const a = f[j]; const b = f[j + 1];
    const ya = mid(a.lm[LM.lHip], a.lm[LM.rHip]).y; const yb = mid(b.lm[LM.lHip], b.lm[LM.rHip]).y;
    const w = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
    ys.push(ya + (yb - ya) * Math.max(0, Math.min(1, w)));
  }
  const m = mean(ys);
  const d = ys.map((y) => y - m);
  const energy = d.reduce((s, v) => s + v * v, 0);
  if (!energy) return null;
  let best = null;
  const loLag = Math.floor((60 / max) * hz); const hiLag = Math.ceil((60 / min) * hz);
  const corr = [];
  for (let lag = loLag; lag <= hiLag && lag < d.length - 5; lag += 1) {
    let c = 0;
    for (let k = 0; k + lag < d.length; k += 1) c += d[k] * d[k + lag];
    corr.push({ lag, c: c / energy });
  }
  for (let k = 1; k < corr.length - 1; k += 1) {
    if (corr[k].c >= corr[k - 1].c && corr[k].c >= corr[k + 1].c && (!best || corr[k].c > best.c)) best = corr[k];
  }
  if (!best || best.c < 0.2) return null;
  // Afinar el pico con una parábola.
  const k = corr.indexOf(best);
  const y0 = corr[k - 1].c; const y1 = corr[k].c; const y2 = corr[k + 1].c;
  const den = y0 - 2 * y1 + y2;
  const lag = best.lag + (den ? (0.5 * (y0 - y2)) / den : 0);
  return Math.round((60 * hz) / lag);
}

const STATUS = { good: "good", warn: "warn", bad: "bad" };

/**
 * Métricas y reporte. heightCm sirve para pasar la oscilación a centímetros.
 * Devuelve null si no hay suficientes cuadros con cuerpo detectado.
 */
export function analyzeRunningForm(frames, { heightCm = 170 } = {}) {
  const f = (frames || []).filter(usable);
  if (f.length < 15) return null;
  const dir = runDirection(f);
  const side = nearSide(f);
  const S = side === "l"
    ? { sh: LM.lShoulder, el: LM.lElbow, wr: LM.lWrist, hip: LM.lHip, kn: LM.lKnee, an: LM.lAnkle }
    : { sh: LM.rShoulder, el: LM.rElbow, wr: LM.rWrist, hip: LM.rHip, kn: LM.rKnee, an: LM.rAnkle };

  // Tamaños de referencia del cuerpo en la imagen.
  const torso = median(f.map((x) => dist(mid(x.lm[LM.lShoulder], x.lm[LM.rShoulder]), mid(x.lm[LM.lHip], x.lm[LM.rHip]))));
  const leg = median(f.map((x) => dist(x.lm[S.hip], x.lm[S.kn]) + dist(x.lm[S.kn], x.lm[S.an])));
  if (!torso || !leg) return null;

  // 1) Inclinación del tronco: hombro respecto a la cadera, + hacia delante.
  const leans = f.map((x) => {
    const hip = mid(x.lm[LM.lHip], x.lm[LM.rHip]);
    const sh = mid(x.lm[LM.lShoulder], x.lm[LM.rShoulder]);
    return (Math.atan2((sh.x - hip.x) * dir, hip.y - sh.y) * 180) / Math.PI;
  });
  const trunkLean = median(leans);

  // 2) Apoyos de ambos pies → rodilla y sobrezancada al contacto, cadencia.
  const contacts = [...footContacts(f, "l").map((c) => ({ ...c, side: "l" })), ...footContacts(f, "r").map((c) => ({ ...c, side: "r" }))]
    .sort((a, b) => a.t - b.t);
  const kneeAtContact = [];
  const overstride = [];
  for (const c of contacts) {
    const lm = c.frame.lm;
    const hip = c.side === "l" ? lm[LM.lHip] : lm[LM.rHip];
    const kn = c.side === "l" ? lm[LM.lKnee] : lm[LM.rKnee];
    const an = c.side === "l" ? lm[LM.lAnkle] : lm[LM.rAnkle];
    const ang = angleAt(hip, kn, an);
    if (ang != null) kneeAtContact.push(180 - ang);
    const hipC = mid(lm[LM.lHip], lm[LM.rHip]);
    overstride.push(((an.x - hipC.x) * dir) / leg);
  }
  const kneeFlex = median(kneeAtContact);
  const overstrideRatio = median(overstride);
  const cadence = cadenceFromBounce(f);

  // 3) Oscilación vertical: rango de la cadera (p10–p90), en cm según la estatura.
  const hipYs = f.map((x) => mid(x.lm[LM.lHip], x.lm[LM.rHip]).y);
  const oscNorm = pct(hipYs, 90) - pct(hipYs, 10);
  // Pierna (cadera→tobillo) ≈ 47 % de la estatura.
  const oscCm = Math.round(((oscNorm / leg) * heightCm * 0.47) * 10) / 10;

  // 4) Brazos: ángulo del codo y amplitud adelante/atrás de la mano.
  const elbow = median(f.map((x) => angleAt(x.lm[S.sh], x.lm[S.el], x.lm[S.wr])).filter((v) => v != null));
  const wristRel = f.map((x) => ((x.lm[S.wr].x - x.lm[S.sh].x) * dir) / torso);
  const armSwing = pct(wristRel, 90) - pct(wristRel, 10);

  const metrics = [];
  const push = (m) => metrics.push(m);

  if (trunkLean != null) {
    const v = Math.round(trunkLean);
    push({
      id: "lean", label: "Inclinación del tronco", value: `${v}°`,
      status: v >= 3 && v <= 12 ? STATUS.good : (v < 0 || v > 18 ? STATUS.bad : STATUS.warn),
      ideal: "Entre 3° y 12° hacia delante, desde el tobillo",
      text: v < 3 ? "Corres muy erguido o echado atrás: te frena y carga las rodillas."
        : v > 12 ? "Te inclinas demasiado, probablemente doblando la cadera: cuesta más sostener el tronco."
          : "Buena inclinación: el cuerpo cae hacia delante sin quebrar la cadera.",
      exercises: v < 3 ? ["plank", "hip_flexor", "dead_bug"] : v > 12 ? ["glute_bridge", "bird_dog", "hip_flexor"] : [],
    });
  }
  if (kneeFlex != null && kneeAtContact.length >= 2) {
    const v = Math.round(kneeFlex);
    push({
      id: "knee", label: "Rodilla al apoyar", value: `${v}° de flexión`,
      status: v >= 12 && v <= 30 ? STATUS.good : (v < 6 ? STATUS.bad : STATUS.warn),
      ideal: "Entre 12° y 30° de flexión al tocar el suelo",
      text: v < 12 ? "Apoyas con la pierna casi recta: el impacto sube por la rodilla y la cadera."
        : v > 30 ? "Mucha flexión al apoyar: hundes la zancada y gastas más energía."
          : "Rodilla bien amortiguada al apoyar.",
      exercises: v < 12 ? ["squat", "bulgarian", "single_calf"] : v > 30 ? ["squat_jump", "single_calf", "wall_sit"] : [],
    });
  }
  if (overstrideRatio != null && overstride.length >= 2) {
    const r = overstrideRatio;
    push({
      id: "overstride", label: "Pie respecto a la cadera", value: r <= 0.12 ? "Bajo la cadera" : `${Math.round(r * 100)} % de la pierna por delante`,
      status: r <= 0.15 ? STATUS.good : (r > 0.3 ? STATUS.bad : STATUS.warn),
      ideal: "El pie cae cerca de la vertical de la cadera",
      text: r > 0.15 ? "Sobrezancada: el pie cae muy por delante y frena cada paso. Sube un poco la cadencia y piensa en apoyar debajo del cuerpo."
        : "Apoyas cerca de la vertical de la cadera, sin frenarte.",
      exercises: r > 0.15 ? ["high_knees", "pogo", "single_calf"] : [],
    });
  }
  if (cadence != null) {
    push({
      id: "cadence", label: "Cadencia", value: `${cadence} pasos/min`,
      status: cadence >= 165 ? STATUS.good : (cadence < 150 ? STATUS.bad : STATUS.warn),
      ideal: "170–185 pasos/min en rodaje (depende de tu estatura y ritmo)",
      text: cadence < 165 ? "Cadencia baja: suele ir de la mano de la sobrezancada. Prueba subirla un 5 %." : "Cadencia en buen rango.",
      exercises: cadence < 165 ? ["pogo", "high_knees"] : [],
    });
  }
  if (Number.isFinite(oscCm)) {
    push({
      id: "osc", label: "Oscilación vertical", value: `≈ ${oscCm.toLocaleString("es-CO")} cm`,
      status: oscCm <= 10 ? STATUS.good : (oscCm > 13 ? STATUS.bad : STATUS.warn),
      ideal: "6–10 cm (estimado con tu estatura)",
      text: oscCm > 10 ? "Rebotas demasiado: parte de la energía va hacia arriba en lugar de hacia delante."
        : "Poco rebote: avanzas sin perder energía hacia arriba.",
      exercises: oscCm > 10 ? ["pogo", "plank", "glute_bridge"] : [],
    });
  }
  if (elbow != null) {
    const v = Math.round(elbow);
    const swingOk = Number.isFinite(armSwing) && armSwing >= 0.35;
    const elbowOk = v >= 70 && v <= 110;
    push({
      id: "arms", label: "Braceo", value: `codo a ${v}°`,
      status: elbowOk && swingOk ? STATUS.good : STATUS.warn,
      ideal: "Codo cerca de 90°, braceo de atrás hacia delante",
      text: !elbowOk ? (v > 110 ? "Brazos muy estirados: el braceo pierde ritmo." : "Codos muy cerrados: hombros tensos.")
        : !swingOk ? "Braceo corto: deja que el codo vaya más hacia atrás."
          : "Braceo relajado y con buen recorrido.",
      exercises: elbowOk && swingOk ? [] : ["plank", "bird_dog"],
    });
  }

  const strengths = metrics.filter((m) => m.status === STATUS.good);
  const improve = metrics.filter((m) => m.status !== STATUS.good);
  const exerciseIds = [...new Set(improve.flatMap((m) => m.exercises))].slice(0, 6);
  const score = metrics.length
    ? Math.round((metrics.reduce((s, m) => s + (m.status === "good" ? 1 : m.status === "warn" ? 0.55 : 0.2), 0) / metrics.length) * 100)
    : null;

  return {
    dir, side, frames: f.length, contacts: contacts.length, score,
    metrics, strengths, improve, exerciseIds,
    raw: { trunkLean, kneeFlex, overstrideRatio, cadence, oscCm, elbow, armSwing },
  };
}

/** Texto para mandar al coach por el chat. */
export function reportToMessage(report, labelFor = (id) => id) {
  if (!report) return "";
  const lines = ["📹 Análisis de técnica (video de perfil)"];
  if (report.score != null) lines.push(`Puntaje: ${report.score}/100`);
  for (const m of report.metrics) {
    const mark = m.status === "good" ? "✅" : m.status === "warn" ? "⚠️" : "❗";
    lines.push(`${mark} ${m.label}: ${m.value}`);
  }
  if (report.exerciseIds.length) lines.push(`Ejercicios sugeridos: ${report.exerciseIds.map(labelFor).join(", ")}`);
  return lines.join("\n");
}

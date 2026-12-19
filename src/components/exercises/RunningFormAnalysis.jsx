import React, { useEffect, useRef, useState } from "react";
import "./exercises.css";
import StickFigure from "./StickFigure";
import Icon from "../shared/Icon";
import { analyzeRunningForm, reportToMessage, LM } from "../../lib/runningForm";
import { EXERCISE_BY_ID } from "../../lib/exercises/catalog";
import { supabase } from "../../lib/supabase";
import { sendChatPushNotification } from "../shared/appShared";
import { analysisRow } from "../../lib/runningFormHistory";
import RunningFormHistory from "./RunningFormHistory";

const MP_VERSION = "1.5.0";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task";
const MAX_SECS = 10;
const FPS = 15;
const HEIGHT_KEY = "raf_form_height_cm";

let landmarkerPromise = null;
async function getLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
      const make = (delegate) => PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: "VIDEO",
        numPoses: 1,
      });
      try { return await make("GPU"); } catch { return await make("CPU"); }
    })().catch((e) => { landmarkerPromise = null; throw e; });
  }
  return landmarkerPromise;
}

const seek = (video, t) => new Promise((resolve) => {
  const done = () => { video.removeEventListener("seeked", done); resolve(); };
  video.addEventListener("seeked", done);
  video.currentTime = t;
});

const BONES = [
  [LM.lShoulder, LM.rShoulder], [LM.lHip, LM.rHip],
  [LM.lShoulder, LM.lHip], [LM.rShoulder, LM.rHip],
  [LM.lShoulder, LM.lElbow], [LM.lElbow, LM.lWrist], [LM.rShoulder, LM.rElbow], [LM.rElbow, LM.rWrist],
  [LM.lHip, LM.lKnee], [LM.lKnee, LM.lAnkle], [LM.rHip, LM.rKnee], [LM.rKnee, LM.rAnkle],
  [LM.lAnkle, LM.lFoot], [LM.rAnkle, LM.rFoot],
];

/** Cuadro del video con el esqueleto encima (para el reporte). */
function snapshot(video, lm, side) {
  const w = video.videoWidth; const h = video.videoHeight;
  const scale = Math.min(1, 720 / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  const g = c.getContext("2d");
  g.drawImage(video, 0, 0, c.width, c.height);
  g.lineCap = "round";
  for (const [a, b] of BONES) {
    const near = side === "l" ? [11, 13, 15, 23, 25, 27, 31].includes(a) : [12, 14, 16, 24, 26, 28, 32].includes(a);
    g.strokeStyle = near ? "#f97316" : "rgba(255,255,255,.75)";
    g.lineWidth = near ? 6 : 4;
    g.beginPath();
    g.moveTo(lm[a].x * c.width, lm[a].y * c.height);
    g.lineTo(lm[b].x * c.width, lm[b].y * c.height);
    g.stroke();
  }
  return c.toDataURL("image/jpeg", 0.82);
}

const STATUS_UI = {
  good: { label: "Bien", bg: "#dcfce7", fg: "#166534" },
  warn: { label: "Mejorable", bg: "#fef3c7", fg: "#92400e" },
  bad: { label: "A trabajar", bg: "#fee2e2", fg: "#991b1b" },
};

/**
 * Análisis de técnica tipo Ochy: video de perfil de ~10 s, puntos del cuerpo
 * con MediaPipe en el propio teléfono (el video no se sube a ningún lado).
 */
export default function RunningFormAnalysis({ athleteId = null, coachId = null, athleteName = "", notify, onClose }) {
  const [stage, setStage] = useState("intro"); // intro | work | result | error
  const [height, setHeight] = useState(() => {
    try { return Number(localStorage.getItem(HEIGHT_KEY)) || 170; } catch { return 170; }
  });
  const [progress, setProgress] = useState({ label: "", pct: 0 });
  const [report, setReport] = useState(null);
  const [shot, setShot] = useState(null);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [histKey, setHistKey] = useState(0);
  const cancelRef = useRef(false);
  const urlRef = useRef(null);

  useEffect(() => () => {
    cancelRef.current = true;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  const run = async (file) => {
    if (!file) return;
    cancelRef.current = false;
    setStage("work");
    setError("");
    setSent(false);
    try { localStorage.setItem(HEIGHT_KEY, String(height)); } catch { /* sin almacenamiento */ }
    try {
      setProgress({ label: "Preparando el análisis…", pct: 3 });
      const landmarker = await getLandmarker();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(file);
      const video = document.createElement("video");
      video.muted = true; video.playsInline = true; video.preload = "auto";
      video.src = urlRef.current;
      await new Promise((resolve, reject) => {
        video.onloadeddata = resolve;
        video.onerror = () => reject(new Error("No se pudo abrir el video. Prueba con otro formato (MP4)."));
      });
      const dur = Number.isFinite(video.duration) ? video.duration : MAX_SECS;
      const start = dur > MAX_SECS + 1 ? (dur - MAX_SECS) / 2 : 0;
      const end = Math.min(dur, start + MAX_SECS);
      const frames = [];
      let tsMs = 0;
      const total = Math.max(1, Math.floor((end - start) * FPS));
      for (let i = 0; i < total; i += 1) {
        if (cancelRef.current) return;
        const t = start + i / FPS;
        await seek(video, t);
        tsMs += 1000 / FPS;
        const res = landmarker.detectForVideo(video, Math.round(tsMs));
        const lm = res?.landmarks?.[0];
        if (lm) frames.push({ t: t - start, lm });
        if (i % 3 === 0) setProgress({ label: "Buscando tu postura cuadro a cuadro…", pct: 5 + Math.round((i / total) * 90) });
      }
      const rep = analyzeRunningForm(frames, { heightCm: height });
      if (!rep) throw new Error("No se vio el cuerpo completo en suficientes cuadros. Graba de perfil, con todo el cuerpo (cabeza a pies) dentro del encuadre y buena luz.");
      // Cuadro de muestra con el esqueleto detectado.
      const mid = frames[Math.floor(frames.length / 2)];
      await seek(video, start + mid.t);
      setShot(snapshot(video, mid.lm, rep.side));
      setReport(rep);
      setStage("result");
      // Historial: se guardan solo las métricas (el video no sale del teléfono).
      if (athleteId) {
        supabase.from("running_form_analyses").insert(analysisRow(rep, { athleteId, heightCm: height }))
          .then(({ error: e }) => { if (!e) setHistKey((k) => k + 1); }, () => {});
      }
    } catch (e) {
      if (cancelRef.current) return;
      const msg = String(e?.message || e);
      setError(/fetch|network|Failed to load|import/i.test(msg)
        ? "No se pudo descargar el motor de análisis. Revisa tu conexión e inténtalo de nuevo."
        : msg);
      setStage("error");
    }
  };

  const sendToCoach = async () => {
    if (!report || !athleteId || !coachId) return;
    setSending(true);
    const body = reportToMessage(report, (id) => EXERCISE_BY_ID[id]?.name || id);
    const { error: err } = await supabase.from("messages").insert({ athlete_id: athleteId, coach_id: coachId, sender_role: "athlete", body });
    setSending(false);
    if (err) {
      notify?.(`No se pudo enviar: ${err.message}`);
      return;
    }
    setSent(true);
    sendChatPushNotification({
      toUserId: coachId,
      title: `${athleteName || "Tu atleta"} compartió su análisis de técnica`,
      body: body.split("\n").slice(0, 3).join(" · "),
      data: { type: "coach_chat", athlete_id: athleteId },
      logLabel: "análisis técnica",
    }).catch(() => {});
  };

  const pick = (capture) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "video/*";
    if (capture) input.setAttribute("capture", "environment");
    input.onchange = () => run(input.files?.[0]);
    input.click();
  };

  return (
    <div className="pf-ex-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && stage !== "work") onClose?.(); }}>
      <div className="pf-ex-sheet" role="dialog" aria-modal="true" aria-label="Análisis de técnica">
        <div className="pf-ex-head">
          <div>
            <div className="t">Análisis de técnica</div>
            <div className="s">Video de perfil · se analiza en tu teléfono</div>
          </div>
          <button type="button" className="pf-btn" aria-label="Cerrar" onClick={() => { cancelRef.current = true; onClose?.(); }} style={{ width: 40, padding: 0 }}><Icon name="x" size={16} /></button>
        </div>
        <div className="pf-ex-body">
          {stage === "intro" ? (
            <>
              <div className="pf-form-tips">
                <div className="k">Cómo grabar</div>
                <ol>
                  <li>Teléfono quieto, de lado, a la altura de la cadera y a 3–5 m.</li>
                  <li>Que se vea todo el cuerpo, de la cabeza a los pies.</li>
                  <li>Corre a ritmo de rodaje unos 10 s: en caminadora es ideal; en la calle, que alguien te siga de lado.</li>
                  <li>Buena luz y ropa que contraste con el fondo.</li>
                </ol>
              </div>
              <label className="pf-form-height">
                <span>Tu estatura (para estimar el rebote en cm)</span>
                <input type="number" min={120} max={220} inputMode="numeric" value={height} onChange={(e) => setHeight(Number(e.target.value) || 170)} /> cm
              </label>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="pf-btn-primary" style={{ flex: 1, minHeight: 48 }} onClick={() => pick(true)}>🎥 Grabar video</button>
                <button type="button" className="pf-btn" style={{ flex: 1, minHeight: 48 }} onClick={() => pick(false)}>Subir un video</button>
              </div>
              {athleteId ? <RunningFormHistory athleteId={athleteId} refreshKey={histKey} /> : null}
              <div className="pf-ex-note" style={{ color: "#475569", background: "#f1f5f9" }}>
                El video no sale de tu teléfono. Es una estimación de cámara, no un laboratorio: úsala para ver tendencias y hablarlo con tu coach.
              </div>
            </>
          ) : null}

          {stage === "work" ? (
            <div style={{ padding: "30px 0", textAlign: "center", display: "grid", gap: 12 }}>
              <div style={{ fontWeight: 800 }}>{progress.label}</div>
              <div className="pf-player-bar" style={{ background: "#e2e8f0" }}><i style={{ width: `${progress.pct}%` }} /></div>
              <div style={{ fontSize: ".78em", color: "#64748b" }}>La primera vez descarga el motor (unos segundos).</div>
            </div>
          ) : null}

          {stage === "error" ? (
            <div style={{ display: "grid", gap: 12 }}>
              <div className="pf-ex-note">{error}</div>
              <button type="button" className="pf-btn-primary" onClick={() => setStage("intro")}>Intentar de nuevo</button>
            </div>
          ) : null}

          {stage === "result" && report ? (
            <>
              <div className="pf-form-score">
                {shot ? <img src={shot} alt="Tu postura detectada" /> : null}
                <div>
                  <div className="n">{report.score}<span>/100</span></div>
                  <div className="s">{report.strengths.length} puntos fuertes · {report.improve.length} por mejorar</div>
                </div>
              </div>
              {[...report.improve, ...report.strengths].map((m) => (
                <div key={m.id} className="pf-form-metric">
                  <div className="row">
                    <b>{m.label}</b>
                    <span className="chip" style={{ background: STATUS_UI[m.status].bg, color: STATUS_UI[m.status].fg }}>{STATUS_UI[m.status].label}</span>
                  </div>
                  <div className="v">{m.value}</div>
                  <div className="t">{m.text}</div>
                  <div className="i">Ideal: {m.ideal}</div>
                </div>
              ))}
              {report.exerciseIds.length ? (
                <>
                  <div style={{ fontWeight: 900, marginTop: 4 }}>Ejercicios para mejorar</div>
                  <div className="pf-ex-grid">
                    {report.exerciseIds.map((id) => EXERCISE_BY_ID[id]).filter(Boolean).map((e) => (
                      <div key={e.id} className="pf-ex-card" style={{ cursor: "default" }}>
                        <StickFigure poses={e.poses} size={84} title={e.name} />
                        <b>{e.name}</b>
                        <span className="lvl">{e.cues[0]}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : null}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {athleteId && coachId ? (
                  <button type="button" className="pf-btn-primary" style={{ flex: 1, minHeight: 46 }} disabled={sent || sending} onClick={sendToCoach}>
                    {sent ? "✓ Enviado a tu coach" : sending ? "Enviando…" : "Enviar a mi coach"}
                  </button>
                ) : null}
                <button type="button" className="pf-btn" style={{ flex: 1, minHeight: 46 }} onClick={() => setStage("intro")}>Analizar otro video</button>
              </div>
              {athleteId ? <RunningFormHistory athleteId={athleteId} refreshKey={histKey} /> : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

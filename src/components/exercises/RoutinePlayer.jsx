import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./exercises.css";
import StickFigure from "./StickFigure";
import { playerSteps } from "../../lib/exercises/routines";
import Icon from "../shared/Icon";

function speak(text, enabled) {
  if (!enabled || typeof window === "undefined" || !window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "es-ES";
    u.rate = 1.02;
    window.speechSynthesis.speak(u);
  } catch { /* sin voz */ }
}

let audioCtx = null;
function beep(enabled, high = false) {
  if (!enabled) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = high ? 1046 : 784;
    g.gain.setValueAtTime(0.18, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.18);
    o.connect(g).connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + 0.2);
  } catch { /* sin audio */ }
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.ceil(s % 60)) % 60).padStart(2, "0")}`;

function announce(step, next) {
  if (!step) return "";
  if (step.kind === "warmup") return "Calentamiento. Trota en el sitio y mueve las articulaciones.";
  if (step.kind === "rest") return next?.exercise ? `Descanso. Siguiente: ${next.exercise.name}${next.side ? `, ${next.side}` : ""}.` : "Descanso.";
  const what = step.unit === "secs" ? `${step.amount} segundos` : `${step.amount} repeticiones`;
  return `${step.exercise.name}${step.side ? `, ${step.side}` : ""}. Serie ${step.set} de ${step.sets}. ${what}.`;
}

/**
 * Modo guiado: pasos de trabajo y descanso con temporizador, voz y pitidos.
 * Trabajo por tiempo avanza solo; por repeticiones, con «Listo».
 */
export default function RoutinePlayer({ title, items, warmupMin = 0, onClose, onComplete }) {
  const steps = useMemo(() => playerSteps({ items, warmupMin }), [items, warmupMin]);
  const [idx, setIdx] = useState(0);
  const [left, setLeft] = useState(steps[0]?.seconds ?? null);
  const [paused, setPaused] = useState(false);
  const [voice, setVoice] = useState(true);
  const [done, setDone] = useState(false);
  const wakeRef = useRef(null);
  const step = steps[idx];
  const next = steps[idx + 1];

  // Pantalla encendida mientras dura la rutina.
  useEffect(() => {
    let released = false;
    navigator.wakeLock?.request?.("screen").then((l) => { if (released) l.release(); else wakeRef.current = l; }).catch(() => {});
    return () => { released = true; wakeRef.current?.release?.().catch?.(() => {}); window.speechSynthesis?.cancel?.(); };
  }, []);

  const go = useCallback((n) => {
    if (n >= steps.length) {
      setDone(true);
      speak("¡Rutina completada! Buen trabajo.", voice);
      return;
    }
    setIdx(n);
    setLeft(steps[n].seconds ?? null);
    speak(announce(steps[n], steps[n + 1]), voice);
    beep(voice, steps[n].kind === "work");
  }, [steps, voice]);

  useEffect(() => {
    speak(announce(steps[0], steps[1]), voice);
    // solo al abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (done || paused || left == null) return undefined;
    if (left <= 0) {
      go(idx + 1);
      return undefined;
    }
    const t = setTimeout(() => {
      if (left <= 4 && left > 1) beep(voice);
      setLeft((l) => (l == null ? l : l - 1));
    }, 1000);
    return () => clearTimeout(t);
  }, [left, paused, done, idx, go, voice]);

  const progress = done ? 1 : idx / Math.max(1, steps.length);

  if (done) {
    return (
      <div className="pf-player">
        <div className="pf-player-done">
          <div style={{ fontSize: 54 }}>🏆</div>
          <div className="t">¡Rutina completada!</div>
          <div className="s">{title}</div>
          {onComplete ? (
            <button type="button" className="pf-btn-primary" onClick={onComplete} style={{ minHeight: 48, width: "100%" }}>Marcar como hecha</button>
          ) : null}
          <button type="button" className="pf-btn" onClick={onClose} style={{ minHeight: 46, width: "100%" }}>Cerrar</button>
        </div>
      </div>
    );
  }

  const isWork = step?.kind === "work";
  return (
    <div className="pf-player" role="dialog" aria-modal="true" aria-label={`Rutina guiada: ${title}`}>
      <div className="pf-player-top">
        <button type="button" className="pf-player-icon" aria-label="Salir" onClick={onClose}><Icon name="x" size={18} /></button>
        <div className="pf-player-title">{title}</div>
        <button type="button" className="pf-player-icon" aria-label={voice ? "Silenciar voz" : "Activar voz"} onClick={() => setVoice((v) => !v)}>{voice ? "🔊" : "🔇"}</button>
      </div>
      <div className="pf-player-bar"><i style={{ width: `${progress * 100}%` }} /></div>

      <div className={`pf-player-body is-${step?.kind}`}>
        {isWork ? (
          <>
            <div className="pf-player-kicker">Serie {step.set} de {step.sets}{step.side ? ` · ${step.side}` : ""}</div>
            <div className="pf-player-name">{step.exercise.name}</div>
            <StickFigure poses={step.exercise.poses} size={190} paused={paused} title={step.exercise.name} />
            {step.unit === "secs" ? (
              <div className="pf-player-big">{fmt(left ?? 0)}</div>
            ) : (
              <div className="pf-player-big">{step.amount}<span> reps</span></div>
            )}
            <ul className="pf-player-cues">
              {step.exercise.cues.slice(0, 2).map((c) => <li key={c}>{c}</li>)}
            </ul>
          </>
        ) : (
          <>
            <div className="pf-player-kicker">{step?.label}</div>
            <div className="pf-player-big">{fmt(left ?? 0)}</div>
            {next?.exercise ? (
              <div className="pf-player-next">
                <span>Siguiente</span>
                <StickFigure poses={next.exercise.poses} size={90} paused />
                <b>{next.exercise.name}{next.side ? ` · ${next.side}` : ""}</b>
              </div>
            ) : null}
          </>
        )}
      </div>

      <div className="pf-player-actions">
        <button type="button" className="pf-btn" onClick={() => go(Math.max(0, idx - 1))} disabled={idx === 0} aria-label="Paso anterior">◀</button>
        {left != null ? (
          <button type="button" className="pf-btn" onClick={() => setPaused((p) => !p)} style={{ flex: 1 }}>{paused ? "Seguir" : "Pausa"}</button>
        ) : null}
        <button type="button" className="pf-btn-primary" onClick={() => go(idx + 1)} style={{ flex: 2, minHeight: 52 }}>
          {isWork && step.unit !== "secs" ? "Listo ✓" : step?.kind === "rest" ? "Saltar descanso" : "Siguiente"}
        </button>
      </div>
    </div>
  );
}

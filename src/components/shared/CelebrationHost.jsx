import React, { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import { CELEBRATE_EVENT } from "../../lib/celebrate";

const COLORS = ["#ea580c", "#ff8a3d", "#fbbf24", "#5eead4", "#3b82f6", "#f8fafc"];

/** Confeti en canvas (~2.5 s). Respeta «reducir movimiento». */
function Confetti() {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return undefined;
    if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth;
    const H = window.innerHeight;
    c.width = W * dpr;
    c.height = H * dpr;
    const ctx = c.getContext("2d");
    ctx.scale(dpr, dpr);
    const parts = Array.from({ length: 140 }, () => ({
      x: W / 2 + (Math.random() - 0.5) * 80,
      y: H * 0.42,
      vx: (Math.random() - 0.5) * 13,
      vy: -Math.random() * 15 - 5,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      w: 6 + Math.random() * 6,
      h: 9 + Math.random() * 8,
      c: COLORS[Math.floor(Math.random() * COLORS.length)],
    }));
    let raf = 0;
    const t0 = performance.now();
    const tick = (t) => {
      const el = t - t0;
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = el > 1900 ? Math.max(0, 1 - (el - 1900) / 700) : 1;
      for (const p of parts) {
        p.vy += 0.42;
        p.vx *= 0.99;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (el < 2600) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} aria-hidden="true" style={{ position: "fixed", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} />;
}

/**
 * Escucha celebrate({ title, text, icon, badge }) y muestra la tarjeta con
 * confeti. Se cierra sola a los 5 s o al tocar.
 */
export default function CelebrationHost() {
  const [queue, setQueue] = useState([]);
  useEffect(() => {
    const on = (e) => setQueue((q) => [...q, { ...(e.detail || {}), id: Date.now() + Math.random() }]);
    window.addEventListener(CELEBRATE_EVENT, on);
    return () => window.removeEventListener(CELEBRATE_EVENT, on);
  }, []);
  const cur = queue[0];
  useEffect(() => {
    if (!cur) return undefined;
    const t = setTimeout(() => setQueue((q) => q.slice(1)), 5000);
    return () => clearTimeout(t);
  }, [cur]);
  if (!cur) return null;
  const close = () => setQueue((q) => q.slice(1));

  return (
    <div
      key={cur.id}
      role="status"
      aria-live="polite"
      onClick={close}
      style={{ position: "fixed", inset: 0, zIndex: 10070, background: "rgba(13,31,56,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, cursor: "pointer" }}
    >
      <Confetti />
      <div className="pf-pop" style={{ position: "relative", width: "min(100%, 340px)", background: "#fff", borderRadius: 22, padding: "26px 22px 20px", textAlign: "center", boxShadow: "0 24px 60px rgba(13,31,56,.4)" }}>
        <div style={{ width: 84, height: 84, margin: "0 auto 14px", borderRadius: 999, background: "#fff7ed", color: "#ea580c", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 44, border: "3px solid #fed7aa" }}>
          {cur.badge ? <span aria-hidden="true">{cur.badge}</span> : <Icon name={cur.icon || "trophy"} size={40} />}
        </div>
        <div style={{ fontSize: ".72em", fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase", color: "#ea580c", marginBottom: 4 }}>{cur.kicker || "¡Felicitaciones!"}</div>
        <div style={{ fontSize: "1.25em", fontWeight: 900, color: "#0f172a", marginBottom: 6 }}>{cur.title}</div>
        {cur.text ? <div style={{ fontSize: ".88em", color: "#475569", lineHeight: 1.45 }}>{cur.text}</div> : null}
        <div style={{ marginTop: 16, fontSize: ".72em", color: "#94a3b8" }}>Toca para continuar</div>
      </div>
    </div>
  );
}

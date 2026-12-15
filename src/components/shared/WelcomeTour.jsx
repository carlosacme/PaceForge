import React, { useState } from "react";
import Icon from "./Icon";
import { WELCOME_STEPS, markWelcomeDone, shouldShowWelcome } from "../../lib/welcomeTour";

/**
 * Recorrido de bienvenida (3–4 tarjetas). Se monta siempre; decide solo si
 * se muestra (cuenta nueva y no visto en este dispositivo).
 */
export default function WelcomeTour({ role, userId, createdAt, name }) {
  const [open, setOpen] = useState(() => shouldShowWelcome({ role, userId, createdAt }));
  const [i, setI] = useState(0);
  if (!open) return null;
  const steps = WELCOME_STEPS[role];
  const step = steps[i];
  const last = i === steps.length - 1;
  const close = () => {
    markWelcomeDone(role, userId);
    setOpen(false);
  };
  const first = String(name || "").trim().split(/\s+/)[0];

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 10020, background: "rgba(13,31,56,.55)", display: "flex", alignItems: "flex-end", justifyContent: "center", padding: 12 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Bienvenida"
        style={{ width: "min(100%, 440px)", marginBottom: "max(12px, env(safe-area-inset-bottom, 0px))", background: "#fff", borderRadius: 20, padding: "22px 22px 18px", boxShadow: "0 20px 50px rgba(13,31,56,.35)" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <span style={{ fontSize: ".7em", fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase", color: "#ea580c" }}>
            {i === 0 ? `Bienvenido${first ? `, ${first}` : ""}` : `Paso ${i + 1} de ${steps.length}`}
          </span>
          <button type="button" onClick={close} style={{ border: "none", background: "transparent", color: "#64748b", fontWeight: 700, fontFamily: "inherit", fontSize: ".8em", cursor: "pointer", padding: 6 }}>
            Saltar
          </button>
        </div>
        <div style={{ width: 56, height: 56, borderRadius: 16, background: "#fff7ed", color: "#ea580c", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 14 }}>
          <Icon name={step.icon} size={28} />
        </div>
        <div style={{ fontSize: "1.2em", fontWeight: 900, color: "#0f172a", marginBottom: 6 }}>{step.title}</div>
        <div style={{ fontSize: ".9em", color: "#475569", lineHeight: 1.5, minHeight: 66 }}>{step.text}</div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 18 }}>
          <div style={{ display: "flex", gap: 6 }} aria-hidden="true">
            {steps.map((_, k) => (
              <span key={k} style={{ width: k === i ? 18 : 7, height: 7, borderRadius: 999, background: k === i ? "#ea580c" : "#e2e8f0", transition: "width .2s" }} />
            ))}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {i > 0 ? (
              <button type="button" className="pf-btn" onClick={() => setI(i - 1)}>Atrás</button>
            ) : null}
            <button type="button" className="pf-btn-primary" onClick={() => (last ? close() : setI(i + 1))}>
              {last ? "Empezar" : "Siguiente"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

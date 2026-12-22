import React, { useState } from "react";
import { requestChatOpen } from "../lib/chatOpenRequest";

const DOT = { high: "#dc2626", medium: "#f59e0b", low: "#94a3b8" };
const COLLAPSED = 5;

/**
 * Panel del coach: "Requiere tu atención". Las alertas vienen de
 * lib/coachAlerts.js (buildCoachAlerts); aquí solo se pintan.
 * Cada acción abre al atleta (onOpenAthlete), donde el coach responde,
 * revisa o asigna con las herramientas que ya existen.
 */
export default function CoachAttentionInbox({ alerts = [], loading = false, onOpenAthlete, onPushToWatch, cardStyle }) {
  const [expanded, setExpanded] = useState(false);
  // Estado por alerta de las acciones "Reenviar/Enviar al reloj".
  const [pushState, setPushState] = useState({}); // key -> { busy, msg, ok }

  const runAction = async (a) => {
    if (a.action !== "push" || !onPushToWatch) {
      if (a.kind === "unread") requestChatOpen(a.athleteId);
      onOpenAthlete?.(a.athlete);
      return;
    }
    setPushState((p) => ({ ...p, [a.key]: { busy: true } }));
    const r = await onPushToWatch(a.athlete);
    setPushState((p) => ({
      ...p,
      [a.key]: r?.ok
        ? { ok: true, msg: `Enviado${r.pushed ? ` (${r.pushed})` : ""}` }
        : { ok: false, msg: r?.error || "No se pudo enviar" },
    }));
  };
  const shown = expanded ? alerts : alerts.slice(0, COLLAPSED);
  const highCount = alerts.filter((a) => a.severity === "high").length;

  return (
    <section aria-labelledby="coach-attention-title" style={{ ...cardStyle, marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, marginBottom: 6 }}>
        <h2 id="coach-attention-title" style={{ margin: 0, fontSize: "1em", fontWeight: 800, color: "#0f172a" }}>
          Requiere tu atención
        </h2>
        {!loading ? (
          <span style={{ fontSize: ".76em", fontWeight: 700, color: highCount ? "#b91c1c" : "#475569" }}>
            {alerts.length === 0 ? "Todo al día" : `${alerts.length} pendiente${alerts.length === 1 ? "" : "s"}`}
          </span>
        ) : null}
      </div>

      {loading ? (
        <div style={{ fontSize: ".82em", color: "#64748b", padding: "8px 0" }}>Revisando la semana…</div>
      ) : alerts.length === 0 ? (
        <div style={{ fontSize: ".82em", color: "#475569", padding: "6px 0", lineHeight: 1.45 }}>
          Sin chats pendientes, avisos, entrenos sin registrar ni alertas de reloj o carga. Todos tienen plan para los próximos 7 días.
        </div>
      ) : (
        <div>
          {shown.map((a) => (
            <div key={a.key} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: "1px solid #f1f5f9" }}>
              <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 999, background: DOT[a.severity], flexShrink: 0 }} />
              <div style={{ flex: "1 1 auto", minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: ".86em", color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {a.athlete?.name || "Atleta"} · {a.title}
                </div>
                {a.detail ? (
                  <div style={{ fontSize: ".76em", color: "#475569", lineHeight: 1.4, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{a.detail}</div>
                ) : null}
              </div>
              {pushState[a.key]?.msg ? (
                <span role="status" style={{ fontSize: ".74em", fontWeight: 700, color: pushState[a.key].ok ? "#047857" : "#b91c1c", maxWidth: 160, textAlign: "right" }}>
                  {pushState[a.key].msg}
                </span>
              ) : null}
              <button
                type="button"
                disabled={pushState[a.key]?.busy || pushState[a.key]?.ok}
                onClick={() => runAction(a)}
                aria-label={`${a.cta}: ${a.athlete?.name || "atleta"}`}
                style={{ minHeight: 40, padding: "0 12px", borderRadius: 10, border: "1px solid #e2e8f0", background: "#fff", fontFamily: "inherit", fontWeight: 700, fontSize: ".78em", color: "#0f172a", cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0 }}
              >
                {pushState[a.key]?.busy ? "Enviando…" : a.cta}
              </button>
            </div>
          ))}
          {alerts.length > COLLAPSED ? (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              style={{ marginTop: 4, minHeight: 40, border: "none", background: "none", color: "#c2410c", fontWeight: 800, fontSize: ".8em", cursor: "pointer", fontFamily: "inherit", padding: 0 }}
            >
              {expanded ? "Ver menos" : `Ver todas (${alerts.length})`}
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}

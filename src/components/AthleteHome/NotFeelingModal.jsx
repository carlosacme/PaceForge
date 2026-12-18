import React, { useState } from "react";
import Icon from "../shared/Icon";
import { supabase } from "../../lib/supabase";
import { REASONS, requestSummary } from "../../lib/adjustPlan";
import { sendChatPushNotification } from "../../lib/fcmClient";

/** El atleta avisa que no está al 100 %; el coach recibe el pedido para ajustar. */
export default function NotFeelingModal({ athleteId, coachId, athleteName, onClose, notify }) {
  const [reason, setReason] = useState("");
  const [days, setDays] = useState(3);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (!reason || sending) return;
    setSending(true);
    const req = { athlete_id: athleteId, reason, days, note: note.trim() || null };
    const { error } = await supabase.from("athlete_adjust_requests").insert(req);
    if (error) {
      setSending(false);
      notify?.(`No se pudo enviar: ${error.message}`);
      return;
    }
    const body = `Pedí ajustar mi plan: ${requestSummary(req)}`;
    if (coachId) {
      await supabase.from("messages").insert({ athlete_id: athleteId, coach_id: coachId, sender_role: "athlete", body });
      sendChatPushNotification({
        toUserId: coachId,
        title: `${athleteName || "Tu atleta"} no se siente al 100 %`,
        body: requestSummary(req),
        data: { type: "coach_chat", athlete_id: athleteId },
        logLabel: "ajuste atleta→coach",
      }).catch(() => {});
    }
    setSending(false);
    notify?.("Listo. Tu coach recibió el aviso y ajustará tu plan.");
    onClose?.();
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 10060, display: "flex", alignItems: "flex-end", justifyContent: "center", padding: 12 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div role="dialog" aria-modal="true" aria-label="No me siento al 100 %" style={{ width: "min(96vw, 460px)", background: "#fff", borderRadius: 18, padding: 16, display: "grid", gap: 12, maxHeight: "92vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <div>
            <div style={{ fontWeight: 900, color: "#0f172a" }}>No me siento al 100 %</div>
            <div style={{ fontSize: ".78em", color: "#64748b" }}>Tu coach recibe el aviso y ajusta tu plan. No pierdes tu lugar.</div>
          </div>
          <button type="button" className="pf-btn" aria-label="Cerrar" onClick={onClose} style={{ width: 40, padding: 0 }}><Icon name="x" size={16} /></button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {Object.entries(REASONS).map(([key, r]) => (
            <button
              key={key}
              type="button"
              aria-pressed={reason === key}
              onClick={() => setReason(key)}
              style={{
                textAlign: "left", padding: "10px 12px", borderRadius: 12, cursor: "pointer", fontFamily: "inherit",
                border: reason === key ? "2px solid #ea580c" : "1px solid #e2e8f0",
                background: reason === key ? "#fff7ed" : "#fff",
              }}
            >
              <div style={{ fontWeight: 800, color: "#0f172a", fontSize: ".9em" }}>{r.emoji} {r.label}</div>
              <div style={{ fontSize: ".72em", color: "#64748b" }}>{r.hint}</div>
            </button>
          ))}
        </div>
        <div>
          <div style={{ fontSize: ".76em", fontWeight: 800, color: "#475569", marginBottom: 6 }}>¿Por cuántos días?</div>
          <div className="pf-seg" role="group" aria-label="Días">
            {[3, 7, 14].map((d) => (
              <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{d} días</button>
            ))}
          </div>
        </div>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, 280))}
          placeholder="Cuéntale a tu coach (opcional): qué sientes, desde cuándo…"
          rows={3}
          style={{ width: "100%", boxSizing: "border-box", borderRadius: 10, border: "1px solid #cbd5e1", padding: 10, fontFamily: "inherit", fontSize: ".88em" }}
        />
        {reason === "pain" ? (
          <div style={{ fontSize: ".76em", color: "#9a3412", background: "#fff7ed", borderRadius: 10, padding: "8px 10px" }}>
            Si el dolor es fuerte, aumenta al correr o te hace cojear, no corras y consulta a un médico o fisioterapeuta.
          </div>
        ) : null}
        <button type="button" className="pf-btn-primary" disabled={!reason || sending} onClick={send} style={{ minHeight: 46 }}>
          {sending ? "Enviando…" : "Avisar a mi coach"}
        </button>
      </div>
    </div>
  );
}

import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { billingStatus, fmtMoney, periodLabel } from "../../lib/billing";
import { formatLocalYMD } from "../shared/appShared";

const STATE_UI = {
  paid: { t: "Pagado", c: "#166534", bg: "#dcfce7" },
  upcoming: { t: "Al día", c: "#475569", bg: "#f1f5f9" },
  due_soon: { t: "Por vencer", c: "#92400e", bg: "#fef3c7" },
  overdue: { t: "Vencida", c: "#991b1b", bg: "#fee2e2" },
};

/**
 * Cuota mensual del atleta (lo que el coach le cobra por fuera de la app):
 * configurarla y ver si está al día según los pagos registrados. El atleta
 * recibe un aviso antes del vencimiento.
 */
export default function BillingCard({ athleteId, notify, payments = [], onRegisterPayment = null }) {
  const [st, setSt] = useState({ id: null, billing: null, loaded: false, missing: false });
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ amount: "", due_day: 5, remind_days: 3, currency: "COP" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!athleteId) return;
    const { data: b, error: bErr } = await supabase.from("athlete_billing").select("*").eq("athlete_id", athleteId).maybeSingle();
    setSt({ id: athleteId, billing: bErr ? null : (b || null), loaded: true, missing: Boolean(bErr) });
  }, [athleteId]);

  useEffect(() => {
    let alive = true;
    // La carga es asíncrona: el setState ocurre al resolver, no en el efecto.
    Promise.resolve().then(() => { if (alive) void load(); });
    return () => { alive = false; };
  }, [load]);

  if (!st.loaded || st.id !== athleteId || st.missing) return null;
  const today = formatLocalYMD(new Date());
  const status = billingStatus(st.billing, payments, today);

  const startEdit = () => {
    const b = st.billing;
    setForm({ amount: b ? String(b.amount) : "", due_day: b?.due_day ?? 5, remind_days: b?.remind_days ?? 3, currency: b?.currency || "COP" });
    setEditing(true);
  };
  const save = async () => {
    const amount = Math.round(Number(String(form.amount).replace(/[^\d]/g, "")));
    if (!(amount > 0)) { notify?.("Escribe el valor de la cuota."); return; }
    setBusy(true);
    const row = { athlete_id: athleteId, amount, currency: form.currency, due_day: Number(form.due_day), remind_days: Number(form.remind_days), active: true, updated_at: new Date().toISOString() };
    const { error } = await supabase.from("athlete_billing").upsert(row, { onConflict: "athlete_id" });
    setBusy(false);
    if (error) { notify?.(`No se pudo guardar: ${error.message}`); return; }
    setEditing(false);
    void load();
  };
  const toggleActive = async () => {
    setBusy(true);
    await supabase.from("athlete_billing").update({ active: !st.billing.active, updated_at: new Date().toISOString() }).eq("athlete_id", athleteId);
    setBusy(false);
    void load();
  };

  const summaryText = !st.billing
    ? "sin configurar"
    : st.billing.active === false
      ? "pausada"
      : `${fmtMoney(st.billing.amount, st.billing.currency)} · vence el día ${st.billing.due_day}`;

  return (
    <details className="pf-intake pf-billing" open={status?.state === "overdue" || status?.state === "due_soon"}>
      <summary>
        Cuota mensual <span>· {summaryText}</span>
        {status ? <b className="chip" style={{ color: STATE_UI[status.state].c, background: STATE_UI[status.state].bg }}>{STATE_UI[status.state].t}</b> : null}
      </summary>
      <div className="pf-billing-body">
        {editing || !st.billing ? (
          <div className="pf-billing-form">
            <label><span>Valor</span><input inputMode="numeric" placeholder="120000" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
            <label><span>Moneda</span>
              <select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                {["COP", "USD", "EUR", "MXN", "PEN", "CLP"].map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label><span>Vence el día</span>
              <select value={form.due_day} onChange={(e) => setForm({ ...form, due_day: e.target.value })}>
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <label><span>Avisarle</span>
              <select value={form.remind_days} onChange={(e) => setForm({ ...form, remind_days: e.target.value })}>
                {[0, 1, 2, 3, 5, 7].map((d) => <option key={d} value={d}>{d === 0 ? "El mismo día" : `${d} días antes`}</option>)}
              </select>
            </label>
            <div className="row">
              {st.billing ? <button type="button" className="pf-btn" onClick={() => setEditing(false)}>Cancelar</button> : null}
              <button type="button" className="pf-btn-primary" disabled={busy} onClick={save}>{busy ? "Guardando…" : "Guardar cuota"}</button>
            </div>
            <div className="hint">Se cobra desde este mes. Los pagos se registran en «Pagos», como siempre; la app los cruza con la cuota y le recuerda al atleta antes del vencimiento.</div>
          </div>
        ) : (
          <>
            {status && status.state !== "paid" && status.state !== "upcoming" ? (
              <div className="pf-billing-now">
                <span>
                  {status.state === "overdue"
                    ? `${periodLabel(status.period)}: venció hace ${status.daysLate} ${status.daysLate === 1 ? "día" : "días"}`
                    : `${periodLabel(status.period)}: vence en ${status.daysLeft} ${status.daysLeft === 1 ? "día" : "días"}`}
                </span>
                {onRegisterPayment ? <button type="button" className="pf-btn-primary" onClick={onRegisterPayment}>Registrar pago</button> : null}
              </div>
            ) : null}
            {status?.state === "paid" ? <div className="hint">✓ {periodLabel(status.period)} pagado.</div> : null}
            {status?.state === "upcoming" ? <div className="hint">Próximo vencimiento: {periodLabel(status.period)} {status.due.slice(8)} (en {status.daysLeft} días).</div> : null}
            <div className="row">
              <button type="button" className="pf-btn" onClick={startEdit}>Editar</button>
              <button type="button" className="pf-btn" disabled={busy} onClick={toggleActive}>{st.billing.active === false ? "Reactivar" : "Pausar cobro"}</button>
            </div>
          </>
        )}
      </div>
    </details>
  );
}

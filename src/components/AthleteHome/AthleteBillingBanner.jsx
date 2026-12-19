import React, { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { billingStatus, fmtMoney } from "../../lib/billing";
import { formatLocalYMD } from "../shared/appShared";

/** Aviso en el inicio del atleta cuando su cuota está por vencer o vencida. */
export default function AthleteBillingBanner({ athleteId }) {
  const [st, setSt] = useState({ id: null, billing: null, payments: [] });
  useEffect(() => {
    let alive = true;
    if (!athleteId) return undefined;
    Promise.all([
      supabase.from("athlete_billing").select("amount,currency,due_day,remind_days,active,since_period").eq("athlete_id", athleteId).maybeSingle(),
      // athlete_payments no es legible por el atleta: solo sus fechas, vía RPC.
      supabase.rpc("my_payment_dates", { p_athlete_id: athleteId }),
    ]).then(([b, p]) => {
      // Sin RPC no se puede saber si pagó: mejor no mostrar nada que avisar mal.
      if (alive) setSt({ id: athleteId, billing: b.error || p.error ? null : b.data, payments: p.data || [] });
    }, () => {});
    return () => { alive = false; };
  }, [athleteId]);
  if (st.id !== athleteId || !st.billing) return null;
  const status = billingStatus(st.billing, st.payments, formatLocalYMD(new Date()));
  if (!status || (status.state !== "due_soon" && status.state !== "overdue")) return null;
  const money = fmtMoney(st.billing.amount, st.billing.currency);
  const late = status.state === "overdue";
  return (
    <div className={`pf-billing-banner${late ? " is-late" : ""}`} role="status">
      <span aria-hidden>💳</span>
      <div>
        <b>Cuota de {status.label}: {money}</b>
        <span>
          {late
            ? `Venció hace ${status.daysLate} ${status.daysLate === 1 ? "día" : "días"}.`
            : status.daysLeft === 0 ? "Vence hoy." : `Vence en ${status.daysLeft} ${status.daysLeft === 1 ? "día" : "días"}.`}
          {" "}Si ya pagaste, avísale a tu coach.
        </span>
      </div>
    </div>
  );
}

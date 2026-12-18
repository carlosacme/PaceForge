import React, { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";

const C = { low: "#22c55e", mid: "#eab308", high: "#ef4444" };
const memo = new Map();

async function loadZones(athleteId) {
  const day = new Date().toLocaleDateString("en-CA");
  const k = `${athleteId}:${day}`;
  if (memo.has(k)) return memo.get(k);
  const p = (async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) return null;
    const resp = await fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ action: "zones", athlete_id: athleteId }),
    });
    if (!resp.ok) return null;
    const d = await resp.json();
    return d?.connected ? d : null;
  })().catch(() => null);
  memo.set(k, p);
  return p;
}

/** Reparto suave / media / fuerte (zonas de FC) por semana, últimas 8. */
export default function IntensityDistribution({ athleteId, enabled = true, title = "Reparto de intensidad (80/20)" }) {
  const [loaded, setLoaded] = useState({ id: null, data: null });
  useEffect(() => {
    let cancelled = false;
    if (!athleteId || !enabled) return undefined;
    loadZones(athleteId).then((d) => { if (!cancelled) setLoaded({ id: athleteId, data: d }); });
    return () => { cancelled = true; };
  }, [athleteId, enabled]);
  const data = enabled && loaded.id === athleteId ? loaded.data : null;
  if (!data?.last4) return null;
  const max = Math.max(1, ...data.weeks.map((w) => w.total));
  const l4 = data.last4;
  return (
    <div className="pf-zones">
      <div className="pf-zones-head">
        <b>{title}</b>
        <span>últimas 4 semanas</span>
      </div>
      <div className="pf-zones-bar" aria-label={`Suave ${l4.lowPct} %, media ${l4.midPct} %, fuerte ${l4.highPct} %`}>
        <i style={{ width: `${l4.lowPct}%`, background: C.low }} />
        <i style={{ width: `${l4.midPct}%`, background: C.mid }} />
        <i style={{ width: `${l4.highPct}%`, background: C.high }} />
      </div>
      <div className="pf-zones-legend">
        <span><i style={{ background: C.low }} />Suave Z1–Z2 <b>{l4.lowPct} %</b></span>
        <span><i style={{ background: C.mid }} />Media Z3 <b>{l4.midPct} %</b></span>
        <span><i style={{ background: C.high }} />Fuerte Z4+ <b>{l4.highPct} %</b></span>
      </div>
      {data.verdict ? <div className="pf-zones-verdict">{data.verdict}</div> : null}
      <div className="pf-zones-weeks">
        {data.weeks.map((w) => {
          const h = (w.total / max) * 100;
          const [, m, d] = w.weekStart.split("-").map(Number);
          return (
            <div key={w.weekStart} title={`${Math.round(w.total / 60)} min`}>
              <div className="stack" style={{ height: `${Math.max(2, h)}%` }}>
                {w.total ? (
                  <>
                    <i style={{ flex: w.high, background: C.high }} />
                    <i style={{ flex: w.mid, background: C.mid }} />
                    <i style={{ flex: w.low, background: C.low }} />
                  </>
                ) : null}
              </div>
              <span>{d}/{m}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

import React, { useMemo, useRef } from "react";
import { idxAtDistance, smoothByDistance } from "../lib/routeMap";

const W = 600;
const H = 120;
const PAD_T = 8;
const PAD_B = 18;

/**
 * Perfil del recorrido bajo el mapa: altitud (área) y pulso (línea).
 * Al tocarlo o arrastrar el dedo se mueve un cursor que el mapa sigue.
 */
export default function RouteProfile({ dist, alt, hr, paceS = null, cursorIdx = null, onCursor, focus = null }) {
  const ref = useRef(null);
  const n = dist?.length || 0;
  const total = n ? dist[n - 1] : 0;

  const geo = useMemo(() => {
    if (n < 2 || !total) return null;
    const x = (i) => (dist[i] / total) * W;
    const pathFor = (vals, padFrac = 0.1) => {
      const v = vals.filter((a) => a != null);
      if (v.length < 2) return null;
      let lo = Math.min(...v); let hi = Math.max(...v);
      const span = Math.max(hi - lo, 1);
      lo -= span * padFrac; hi += span * padFrac;
      const y = (val) => PAD_T + (1 - (val - lo) / (hi - lo)) * (H - PAD_T - PAD_B);
      const step = Math.max(1, Math.floor(n / 300));
      const pts = [];
      for (let i = 0; i < n; i += step) if (vals[i] != null) pts.push([x(i), y(vals[i])]);
      if (vals[n - 1] != null) pts.push([x(n - 1), y(vals[n - 1])]);
      return { pts, y, lo, hi };
    };
    const altS = alt ? smoothByDistance(alt, dist, 40) : null;
    const hrS = hr ? smoothByDistance(hr, dist, 60) : null;
    const a = altS ? pathFor(altS, 0.25) : null;
    const h = hrS ? pathFor(hrS, 0.15) : null;
    const kms = [];
    for (let k = 1000; k < total; k += 1000) kms.push({ k: k / 1000, x: (k / total) * W });
    return { x, a, h, kms, altS, hrS };
  }, [n, total, dist, alt, hr]);

  if (!geo || (!geo.a && !geo.h)) return null;

  const pick = (clientX) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !r.width) return;
    const frac = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    onCursor?.(idxAtDistance(dist, frac * total));
  };

  const cx = cursorIdx != null ? geo.x(cursorIdx) : null;
  const line = (pts) => pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  const fx = focus ? [geo.x(focus.from), geo.x(focus.to)] : null;

  return (
    <div className="pf-route-profile">
      <div className="pf-route-profile-head">
        <span>{geo.a ? <><i className="alt" />Altitud</> : null}{geo.h ? <><i className="hr" />Pulso</> : null}</span>
        {cursorIdx != null ? (
          <span className="read">
            <b>{(dist[cursorIdx] / 1000).toFixed(2).replace(".", ",")} km</b>
            {geo.altS ? <> · {Math.round(geo.altS[cursorIdx])} m</> : null}
            {paceS ? <> · {paceS}/km</> : null}
            {geo.hrS ? <> · {Math.round(geo.hrS[cursorIdx])} lpm</> : null}
          </span>
        ) : <span className="hint">Toca o desliza para ver cada punto</span>}
      </div>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label="Perfil de altitud y pulso del recorrido"
        style={{ touchAction: "pan-y" }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); pick(e.clientX); }}
        onPointerMove={(e) => { if (e.buttons || e.pointerType === "mouse") pick(e.clientX); }}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") onCursor?.(null); }}
      >
        {fx ? <rect x={fx[0]} y={0} width={Math.max(2, fx[1] - fx[0])} height={H - PAD_B} className="focus" /> : null}
        {geo.kms.map((k) => (
          <g key={k.k}>
            <line x1={k.x} x2={k.x} y1={PAD_T} y2={H - PAD_B} className="grid" />
            {geo.kms.length <= 25 || k.k % 5 === 0 ? <text x={k.x} y={H - 4} className="lbl">{k.k}</text> : null}
          </g>
        ))}
        {geo.a ? (
          <>
            <path d={`${line(geo.a.pts)}L${W},${H - PAD_B}L0,${H - PAD_B}Z`} className="alt-area" />
            <path d={line(geo.a.pts)} className="alt-line" />
          </>
        ) : null}
        {geo.h ? <path d={line(geo.h.pts)} className="hr-line" /> : null}
        {cx != null ? <line x1={cx} x2={cx} y1={0} y2={H - PAD_B} className="cursor" /> : null}
      </svg>
    </div>
  );
}

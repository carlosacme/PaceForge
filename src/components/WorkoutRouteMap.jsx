import React, { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Polyline, CircleMarker, Marker, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { supabase } from "../lib/supabase";
import { ZONE_COLORS, kmMarks, kmSplits, paceSegments } from "../lib/routeMap";
import Icon from "./shared/Icon";
import "./WorkoutRouteMap.css";

/** Cache en memoria de sesión: workoutId → { coords, dist, time, reason?, message? } */
const routeCache = new Map();

function FitBounds({ coords, fullscreen }) {
  const map = useMap();
  useEffect(() => {
    if (!coords?.length) return undefined;
    // El contenedor cambia de tamaño al entrar/salir de pantalla completa.
    const t = setTimeout(() => {
      map.invalidateSize();
      const bounds = L.latLngBounds(coords.map(([lat, lng]) => [lat, lng]));
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 17 });
    }, 60);
    return () => clearTimeout(t);
  }, [map, coords, fullscreen]);
  return null;
}

const kmIcon = (km) => L.divIcon({
  className: "pf-km-icon",
  html: `<span>${km}</span>`,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

function fmtPaceS(s) {
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return "—";
  const m = Math.floor(n / 60);
  const sec = Math.round(n % 60);
  return sec === 60 ? `${m + 1}:00` : `${m}:${String(sec).padStart(2, "0")}`;
}

const isDark = () => typeof document !== "undefined" && document.documentElement.classList.contains("pf-dark");

/**
 * Mapa del recorrido de un workout ejecutado: tramos coloreados por zona de
 * ritmo (según el VDOT), inicio/fin, marcas de km, pantalla completa y
 * parciales por km. Pide los datos bajo demanda (action activity-map).
 */
export default function WorkoutRouteMap({ workout, vdot = null, autoLoad = true }) {
  const w = workout;
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [payload, setPayload] = useState(null);
  const [fullscreen, setFullscreen] = useState(false);
  const abortRef = useRef(0);

  const canRequest = Boolean(w?.id && w?.athlete_id && w?.intervals_activity_id);
  const coords = useMemo(() => payload?.coords || [], [payload]);
  const dist = payload?.dist || null;
  const time = payload?.time || null;

  const segments = useMemo(() => paceSegments(coords, dist, time, { vdot }), [coords, dist, time, vdot]);
  const marks = useMemo(() => (dist ? kmMarks(coords, dist) : []), [coords, dist]);
  const splits = useMemo(() => (dist && time ? kmSplits(dist, time) : []), [dist, time]);
  const usedZones = useMemo(() => [...new Set(segments.map((s) => s.zone))].sort(), [segments]);
  const hasPace = Boolean(dist && time);

  const fastest = useMemo(() => {
    const full = splits.filter((s) => !s.partial && s.paceS);
    return full.length ? Math.min(...full.map((s) => s.paceS)) : null;
  }, [splits]);
  const slowest = useMemo(() => {
    const full = splits.filter((s) => s.paceS);
    return full.length ? Math.max(...full.map((s) => s.paceS)) : null;
  }, [splits]);

  const extraStats = [
    { label: "FC máx", value: w?.actual_max_hr != null ? `${w.actual_max_hr} lpm` : null },
    { label: "Desnivel", value: w?.actual_elevation_m != null ? `${w.actual_elevation_m} m` : null },
    { label: "Km más rápido", value: fastest ? `${fmtPaceS(fastest)}/km` : null },
  ].filter((s) => s.value);

  const loadMap = async () => {
    if (!canRequest) {
      setOpen(true);
      setPayload({ coords: [], reason: "no_activity", message: "Esta actividad no tiene datos de ruta" });
      return;
    }
    const cacheKey = String(w.id);
    if (routeCache.has(cacheKey)) {
      setPayload(routeCache.get(cacheKey));
      setOpen(true);
      setError("");
      return;
    }
    const ticket = ++abortRef.current;
    setLoading(true);
    setError("");
    setOpen(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const resp = await fetch("/api/integrations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({ action: "activity-map", athlete_id: w.athlete_id, workout_id: w.id }),
      });
      const data = await resp.json().catch(() => ({}));
      if (ticket !== abortRef.current) return;
      if (!resp.ok || data?.ok === false) {
        setError(data?.error || "No se pudo cargar el mapa");
        setPayload(null);
        return;
      }
      const next = {
        coords: Array.isArray(data.coords) ? data.coords : [],
        dist: Array.isArray(data.dist) ? data.dist : null,
        time: Array.isArray(data.time) ? data.time : null,
        reason: data.reason || null,
        message: data.message || null,
      };
      routeCache.set(cacheKey, next);
      setPayload(next);
    } catch (e) {
      if (ticket !== abortRef.current) return;
      console.error("activity-map:", e);
      setError("No se pudo conectar. Revisa tu internet.");
      setPayload(null);
    } finally {
      if (ticket === abortRef.current) setLoading(false);
    }
  };

  // En la pestaña "Mapa y datos" se carga solo: no hace falta otro toque.
  useEffect(() => {
    if (autoLoad && !open && (w?.actual_synced_at || w?.intervals_activity_id)) void loadMap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoLoad, w?.id]);

  // Esc cierra la pantalla completa.
  useEffect(() => {
    if (!fullscreen) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setFullscreen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  if (!w?.actual_synced_at && !w?.intervals_activity_id) return null;

  const dark = isDark();

  return (
    <div className="pf-route">
      {!autoLoad ? (
        <button
          type="button"
          className="pf-btn"
          onClick={() => (open ? setOpen(false) : void loadMap())}
          disabled={loading}
          style={{ marginBottom: 10 }}
        >
          {loading ? "Cargando mapa…" : open ? "Ocultar mapa" : "Ver mapa del recorrido"}
        </button>
      ) : null}

      {open ? (
        <>
          {loading ? <div className="pf-route-map pf-route-loading pf-skel" aria-label="Cargando mapa" /> : null}

          {error ? (
            <div className="pf-route-msg pf-route-error">
              {error}{" "}
              <button type="button" className="pf-route-link" onClick={() => { routeCache.delete(String(w.id)); setOpen(false); void loadMap(); }}>
                Reintentar
              </button>
            </div>
          ) : null}

          {!error && !loading && payload && coords.length === 0 ? (
            <div className="pf-route-msg">
              Esta actividad no tiene datos de ruta (cinta, piscina o GPS apagado).
            </div>
          ) : null}

          {!error && !loading && coords.length > 0 ? (
            <>
              <div className={`pf-route-map${fullscreen ? " is-full" : ""}${dark ? " is-dark" : ""}`}>
                <MapContainer
                  center={coords[0]}
                  zoom={15}
                  style={{ height: "100%", width: "100%" }}
                  scrollWheelZoom={fullscreen}
                  attributionControl
                >
                  <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    className="pf-route-tiles"
                  />
                  {/* Borde oscuro bajo el trazo para que se lea sobre cualquier fondo */}
                  <Polyline positions={coords} pathOptions={{ color: "#0f172a", weight: 8, opacity: 0.35, lineCap: "round", lineJoin: "round" }} interactive={false} />
                  {segments.map((s, i) => (
                    <Polyline
                      key={i}
                      positions={s.positions}
                      pathOptions={{ color: s.color, weight: 5, opacity: 1, lineCap: "round", lineJoin: "round" }}
                      interactive={false}
                    />
                  ))}
                  {marks.map((m) => (
                    <Marker key={m.km} position={m.position} icon={kmIcon(m.km)} interactive={false} keyboard={false} />
                  ))}
                  <CircleMarker center={coords[0]} radius={7} pathOptions={{ color: "#fff", weight: 3, fillColor: "#16a34a", fillOpacity: 1 }} />
                  <CircleMarker center={coords[coords.length - 1]} radius={7} pathOptions={{ color: "#fff", weight: 3, fillColor: "#0f172a", fillOpacity: 1 }} />
                  <FitBounds coords={coords} fullscreen={fullscreen} />
                </MapContainer>
                <button
                  type="button"
                  className="pf-route-fs"
                  onClick={() => setFullscreen((v) => !v)}
                  aria-label={fullscreen ? "Salir de pantalla completa" : "Pantalla completa"}
                >
                  <Icon name={fullscreen ? "x" : "expand"} size={16} />
                  <span>{fullscreen ? "Cerrar" : "Ampliar"}</span>
                </button>
              </div>

              <div className="pf-route-legend" aria-label="Leyenda de ritmo">
                {hasPace ? (
                  <>
                    {usedZones.map((z) => (
                      <span key={z} className="pf-route-chip">
                        <i style={{ background: ZONE_COLORS[z].color }} />
                        {vdot ? ZONE_COLORS[z].zone : ["Más lento", "Lento", "Medio", "Rápido", "Más rápido"][z] || ""}
                      </span>
                    ))}
                    <span className="pf-route-chip"><i className="dot start" />Inicio</span>
                    <span className="pf-route-chip"><i className="dot end" />Fin</span>
                  </>
                ) : (
                  <span className="pf-route-chip">Sin datos de ritmo por tramo para esta actividad</span>
                )}
              </div>

              {extraStats.length ? (
                <div className="pf-route-stats">
                  {extraStats.map((s) => (
                    <div key={s.label}>
                      <div className="k">{s.label}</div>
                      <div className="v">{s.value}</div>
                    </div>
                  ))}
                </div>
              ) : null}

              {splits.length > 1 ? (
                <div className="pf-route-splits">
                  <div className="pf-route-splits-title">Parciales por km</div>
                  {splits.map((s) => {
                    const span = slowest && fastest && slowest > fastest ? slowest - fastest : 1;
                    const pct = s.paceS ? 35 + (65 * (slowest - s.paceS)) / span : 0;
                    const best = !s.partial && s.paceS === fastest;
                    return (
                      <div key={s.km} className={`pf-split${best ? " is-best" : ""}`}>
                        <span className="km">{s.partial ? `${String(s.km).replace(".", ",")}` : s.km}</span>
                        <span className="bar"><i style={{ width: `${Math.max(8, Math.min(100, pct))}%` }} /></span>
                        <span className="pace">{fmtPaceS(s.paceS)}</span>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

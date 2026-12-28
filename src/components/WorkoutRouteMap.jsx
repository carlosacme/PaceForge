import React, { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Polyline, CircleMarker, Marker, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { supabase } from "../lib/supabase";
import {
  ZONE_COLORS, kmMarks, kmSplits, paceSegments, replayAt, segmentsUpTo, fmtClock,
  MAP_STYLES, GRADE_BANDS, HR_BANDS, gradeSegments, hrSegments, elevationGain, kmRange, paceAround,
} from "../lib/routeMap";
import RouteProfile from "./RouteProfile";
import { canRecordVideo, recordRouteVideo } from "../lib/routeVideo";
import { shareBlobOrDownload } from "../lib/shareCard";
import { Capacitor } from "@capacitor/core";
import Icon from "./shared/Icon";
import "./WorkoutRouteMap.css";

/** Cache en memoria de sesión: workoutId → { coords, dist, time, reason?, message? } */
const routeCache = new Map();

function FitBounds({ coords, fullscreen, enabled = true }) {
  const map = useMap();
  useEffect(() => {
    if (!coords?.length || !enabled) return undefined;
    // El contenedor cambia de tamaño al entrar/salir de pantalla completa.
    const t = setTimeout(() => {
      map.invalidateSize();
      const bounds = L.latLngBounds(coords.map(([lat, lng]) => [lat, lng]));
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 17 });
    }, 60);
    return () => clearTimeout(t);
  }, [map, coords, fullscreen, enabled]);
  return null;
}

/** Encuadra un tramo (km elegido en los parciales). */
function FocusBounds({ positions }) {
  const map = useMap();
  useEffect(() => {
    if (!positions?.length) return;
    const b = L.latLngBounds(positions);
    if (b.isValid()) map.fitBounds(b, { padding: [40, 40], maxZoom: 17 });
  }, [map, positions]);
  return null;
}

const STYLE_KEY = "raf_map_style";
const readStyle = () => {
  try { return localStorage.getItem(STYLE_KEY) || "streets"; } catch { return "streets"; }
};

const HIDE_ENDS_KEY = "raf_video_hide_ends";
/** Activado salvo que la persona lo haya quitado. */
const readHideEnds = () => {
  try { return localStorage.getItem(HIDE_ENDS_KEY) !== "0"; } catch { return true; }
};

/** Durante la repetición, la cámara sigue al punto. */
function FollowPoint({ point, active }) {
  const map = useMap();
  const zoomed = useRef(false);
  useEffect(() => {
    if (!active || !point) {
      zoomed.current = false;
      return;
    }
    if (!zoomed.current) {
      map.setView(point, Math.max(map.getZoom(), 16), { animate: false });
      zoomed.current = true;
    } else {
      map.panTo(point, { animate: false });
    }
  }, [map, point, active]);
  return null;
}

/** Duración de la repetición completa a velocidad 1×. */
const REPLAY_BASE_S = 40;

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
export default function WorkoutRouteMap({ workout, vdot = null, autoLoad = true, athleteName = "" }) {
  const w = workout;
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [payload, setPayload] = useState(null);
  const [fullscreen, setFullscreen] = useState(false);
  const abortRef = useRef(0);
  const [replay, setReplay] = useState({ active: false, playing: false, progress: 0 });
  const [speed, setSpeed] = useState(2);
  const [video, setVideo] = useState({ busy: false, pct: 0, msg: "" });
  // Video listo: se guarda para compartirlo con un toque nuevo (el navegador
  // exige un gesto reciente para abrir la hoja de compartir).
  const [videoFile, setVideoFile] = useState(null);
  const [video3d, setVideo3d] = useState(true);
  const [hideEnds, setHideEnds] = useState(readHideEnds);
  const toggleHideEnds = (on) => {
    setHideEnds(on);
    setVideoFile(null); // el video ya creado no refleja el cambio
    try { localStorage.setItem(HIDE_ENDS_KEY, on ? "1" : "0"); } catch { /* sin almacenamiento */ }
  };
  useEffect(() => () => { if (videoFile?.url) URL.revokeObjectURL(videoFile.url); }, [videoFile]);
  const [styleId, setStyleId] = useState(readStyle);
  const [colorBy, setColorBy] = useState("pace");
  const [cursorIdx, setCursorIdx] = useState(null);
  const [focusKm, setFocusKm] = useState(null);
  const rafRef = useRef(0);

  const canRequest = Boolean(w?.id && w?.athlete_id && w?.intervals_activity_id);
  const coords = useMemo(() => payload?.coords || [], [payload]);
  const dist = payload?.dist || null;
  const time = payload?.time || null;
  const alt = payload?.alt || null;
  const hr = payload?.hr || null;
  const mapStyle = MAP_STYLES.find((m) => m.id === styleId) || MAP_STYLES[0];
  const chooseStyle = (id) => {
    setStyleId(id);
    try { localStorage.setItem(STYLE_KEY, id); } catch { /* sin almacenamiento */ }
  };

  const paceSegs = useMemo(() => paceSegments(coords, dist, time, { vdot }), [coords, dist, time, vdot]);
  const colorOptions = useMemo(() => [
    { id: "pace", label: "Ritmo", ok: true },
    { id: "hr", label: "Pulso", ok: Boolean(hr && dist) },
    { id: "grade", label: "Pendiente", ok: Boolean(alt && dist) },
  ].filter((o) => o.ok), [hr, alt, dist]);
  const colorMode = colorOptions.some((o) => o.id === colorBy) ? colorBy : "pace";
  const segments = useMemo(() => {
    if (colorMode === "hr") return hrSegments(coords, dist, hr, payload?.maxHr);
    if (colorMode === "grade") return gradeSegments(coords, dist, alt);
    return paceSegs;
  }, [colorMode, coords, dist, hr, alt, paceSegs, payload?.maxHr]);
  const elev = useMemo(() => elevationGain(alt), [alt]);
  const focus = useMemo(() => {
    if (focusKm == null || !dist) return null;
    const r = kmRange(dist, focusKm);
    return r ? { ...r, positions: coords.slice(r.from, r.to + 1) } : null;
  }, [focusKm, dist, coords]);
  const cursorPoint = cursorIdx != null && coords[cursorIdx] ? coords[cursorIdx] : null;
  const marks = useMemo(() => (dist ? kmMarks(coords, dist) : []), [coords, dist]);
  const splits = useMemo(() => (dist && time ? kmSplits(dist, time) : []), [dist, time]);
  const usedZones = useMemo(() => [...new Set(segments.map((s) => s.zone))].sort((a, b) => a - b), [segments]);
  const hasPace = Boolean(dist && time);

  const fastest = useMemo(() => {
    const full = splits.filter((s) => !s.partial && s.paceS);
    return full.length ? Math.min(...full.map((s) => s.paceS)) : null;
  }, [splits]);
  const slowest = useMemo(() => {
    const full = splits.filter((s) => s.paceS);
    return full.length ? Math.max(...full.map((s) => s.paceS)) : null;
  }, [splits]);

  const at = useMemo(
    () => (replay.active && coords.length ? replayAt({ coords, dist, time }, replay.progress) : null),
    [replay.active, replay.progress, coords, dist, time],
  );
  const visibleSegments = useMemo(
    () => (at ? segmentsUpTo(segments, at.idx, at.point) : segments),
    [at, segments],
  );

  // Bucle de animación: avanza el progreso según la velocidad elegida.
  useEffect(() => {
    if (!replay.playing) return undefined;
    let last = performance.now();
    const step = (now) => {
      const dt = (now - last) / 1000;
      last = now;
      setReplay((r) => {
        if (!r.playing) return r;
        const progress = Math.min(1, r.progress + (dt * speed) / REPLAY_BASE_S);
        return progress >= 1 ? { ...r, progress: 1, playing: false } : { ...r, progress };
      });
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [replay.playing, speed]);

  const togglePlay = () => setReplay((r) => {
    if (r.playing) return { ...r, playing: false };
    return { active: true, playing: true, progress: r.progress >= 1 ? 0 : r.progress };
  });
  const stopReplay = () => setReplay({ active: false, playing: false, progress: 0 });

  const shareVideo = async () => {
    if (!videoFile) return;
    const how = await shareBlobOrDownload(videoFile.blob, videoFile.name, w?.title || "Mi entreno");
    setVideo((v) => ({
      ...v,
      msg: how === "downloaded" ? "Video guardado en Descargas. Súbelo desde ahí a tus redes."
        : how === "needs_update" ? "Para compartir desde la app, actualízala desde la tienda. Mientras tanto, ábrela en el navegador del celular (runningapexflow.com)."
          : how === "shared" || how === "cancelled" ? "" : "No se pudo compartir el video.",
    }));
  };

  const makeVideo = async () => {
    if (video.busy || !coords.length) return;
    setVideoFile(null);
    setVideo({ busy: true, pct: 0, msg: "" });
    try {
      const date = String(w?.scheduled_date || "").slice(0, 10);
      const [y, m, d] = date.split("-").map(Number);
      const dateText = y ? new Date(y, m - 1, d).toLocaleDateString("es", { day: "numeric", month: "long" }) : "";
      const scene = {
        coords, dist, time, alt, segments,
          title: w?.title,
          subtitle: [athleteName, dateText].filter(Boolean).join(" · "),
          summary: {
            km: w?.actual_distance_km != null ? Math.round(Number(w.actual_distance_km) * 10) / 10 : null,
            time: w?.actual_duration_min != null ? fmtClock(Number(w.actual_duration_min) * 60) : null,
            pace: w?.actual_avg_pace_s ? fmtPaceS(w.actual_avg_pace_s).replace("/km", "") : null,
            hr: w?.actual_avg_hr || null,
            up: w?.actual_elevation_m ?? elev?.up ?? null,
          },
      };
      const opts = { onProgress: (p) => setVideo((v) => ({ ...v, pct: Math.round(p * 100) })) };
      let made = null;
      let msg = "";
      if (video3d) {
        try {
          const { recordRouteVideo3d, hideEnds: trim } = await import("../lib/routeVideo3d");
          const shown = hideEnds ? trim(scene) : scene;
          made = await recordRouteVideo3d(shown, opts);
          if (shown.short) msg = "Circuito muy corto: no se puede ocultar bien dónde empezaste. Revisa el video o usa «Sin mapa».";
        } catch (e) {
          console.error("video 3D:", e);
          msg = "No se pudo cargar el mapa 3D; te dejamos el video sin mapa.";
        }
      }
      const { blob, ext } = made || await recordRouteVideo(scene, opts);
      setVideoFile({ blob, name: `entreno-${date || "recorrido"}.${ext}`, url: URL.createObjectURL(blob), ext });
      setVideo({ busy: false, pct: 100, msg });
    } catch (e) {
      setVideo({ busy: false, pct: 0, msg: e?.message || "No se pudo crear el video." });
    }
  };

  const extraStats = [
    { label: "FC máx", value: w?.actual_max_hr != null ? `${w.actual_max_hr} lpm` : null },
    { label: "Desnivel +", value: w?.actual_elevation_m != null ? `${w.actual_elevation_m} m` : (elev ? `${elev.up} m` : null) },
    { label: "Altitud", value: elev ? `${elev.min}–${elev.max} m` : null },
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
        body: JSON.stringify(w.unplanned_id
          ? { action: "activity-map", athlete_id: w.athlete_id, unplanned_id: w.unplanned_id }
          : { action: "activity-map", athlete_id: w.athlete_id, workout_id: w.id }),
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
        alt: Array.isArray(data.alt) ? data.alt : null,
        hr: Array.isArray(data.hr) ? data.hr : null,
        maxHr: Number(data.max_hr) > 100 ? Number(data.max_hr) : null,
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
                    key={mapStyle.id}
                    attribution={mapStyle.attribution}
                    url={mapStyle.url}
                    maxZoom={mapStyle.maxZoom}
                    className={mapStyle.id === "streets" ? "pf-route-tiles" : "pf-route-tiles-raw"}
                  />
                  {/* Borde oscuro bajo el trazo para que se lea sobre cualquier fondo */}
                  <Polyline positions={coords} pathOptions={{ color: "#0f172a", weight: 8, opacity: at ? 0.15 : 0.35, lineCap: "round", lineJoin: "round" }} interactive={false} />
                  {visibleSegments.map((s, i) => (
                    <Polyline
                      key={i}
                      positions={s.positions}
                      pathOptions={{ color: s.color, weight: 5, opacity: 1, lineCap: "round", lineJoin: "round" }}
                      interactive={false}
                    />
                  ))}
                  {marks.filter((m) => !at || (at.km != null && m.km <= at.km)).map((m) => (
                    <Marker key={m.km} position={m.position} icon={kmIcon(m.km)} interactive={false} keyboard={false} />
                  ))}
                  <CircleMarker center={coords[0]} radius={7} pathOptions={{ color: "#fff", weight: 3, fillColor: "#16a34a", fillOpacity: 1 }} />
                  {!at || replay.progress >= 1 ? (
                    <CircleMarker center={coords[coords.length - 1]} radius={7} pathOptions={{ color: "#fff", weight: 3, fillColor: "#0f172a", fillOpacity: 1 }} />
                  ) : null}
                  {at ? (
                    <>
                      <CircleMarker center={at.point} radius={16} pathOptions={{ stroke: false, fillColor: "#f97316", fillOpacity: 0.3 }} interactive={false} />
                      <CircleMarker center={at.point} radius={8} pathOptions={{ color: "#fff", weight: 3, fillColor: "#f97316", fillOpacity: 1 }} interactive={false} />
                    </>
                  ) : null}
                  {focus && !at ? (
                    <>
                      <Polyline positions={focus.positions} pathOptions={{ color: "#fff", weight: 12, opacity: 0.95, lineCap: "round", lineJoin: "round" }} interactive={false} />
                      <Polyline positions={focus.positions} pathOptions={{ color: "#0f172a", weight: 6, opacity: 1, lineCap: "round", lineJoin: "round" }} interactive={false} />
                      <FocusBounds positions={focus.positions} />
                    </>
                  ) : null}
                  {cursorPoint && !at ? (
                    <CircleMarker center={cursorPoint} radius={8} pathOptions={{ color: "#fff", weight: 3, fillColor: "#0ea5e9", fillOpacity: 1 }} interactive={false} />
                  ) : null}
                  <FitBounds coords={coords} fullscreen={fullscreen} enabled={!replay.active && !focus} />
                  <FollowPoint point={at?.point} active={Boolean(at && replay.playing)} />
                </MapContainer>
                {at ? (
                  <div className="pf-route-hud" aria-live="off">
                    <div><span>KM</span><b>{at.km != null ? at.km.toFixed(2).replace(".", ",") : "—"}</b></div>
                    <div><span>TIEMPO</span><b>{fmtClock(at.elapsedS)}</b></div>
                    <div><span>RITMO</span><b>{fmtPaceS(at.paceS).replace("/km", "")}</b></div>
                  </div>
                ) : null}
                <div className="pf-route-styles" role="group" aria-label="Tipo de mapa">
                  {MAP_STYLES.map((m) => (
                    <button key={m.id} type="button" aria-pressed={mapStyle.id === m.id} onClick={() => chooseStyle(m.id)}>{m.label}</button>
                  ))}
                </div>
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

              <div className="pf-route-player">
                <button type="button" className="pf-route-play" onClick={togglePlay} aria-label={replay.playing ? "Pausar" : "Reproducir recorrido"}>
                  {replay.playing ? "❚❚" : "▶"}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1000}
                  value={Math.round(replay.progress * 1000)}
                  aria-label="Avance del recorrido"
                  onChange={(e) => setReplay((r) => ({ ...r, active: true, progress: Number(e.target.value) / 1000 }))}
                />
                <div className="pf-seg pf-route-speed" role="group" aria-label="Velocidad">
                  {[1, 2, 4].map((v) => (
                    <button key={v} type="button" aria-pressed={speed === v} onClick={() => setSpeed(v)}>{v}×</button>
                  ))}
                </div>
                {replay.active ? (
                  <button type="button" className="pf-route-link" onClick={stopReplay}>Ver todo</button>
                ) : null}
              </div>

              {dist && (alt || hr) ? (
                <RouteProfile
                  dist={dist}
                  alt={alt}
                  hr={hr}
                  cursorIdx={at ? at.idx : cursorIdx}
                  paceS={(() => {
                    const i = at ? at.idx : cursorIdx;
                    return i != null && time ? fmtPaceS(paceAround(dist, time, i)) : null;
                  })()}
                  focus={focus}
                  onCursor={setCursorIdx}
                />
              ) : null}

              {canRecordVideo() ? (
                <div className="pf-route-video">
                  <div className="pf-seg" role="group" aria-label="Tipo de video">
                    <button type="button" aria-pressed={video3d} disabled={video.busy} onClick={() => setVideo3d(true)}>Mapa 3D</button>
                    <button type="button" aria-pressed={!video3d} disabled={video.busy} onClick={() => setVideo3d(false)}>Sin mapa</button>
                  </div>
                  {video3d ? (
                    <label className="pf-route-video-privacy">
                      <input type="checkbox" checked={hideEnds} disabled={video.busy} onChange={(e) => toggleHideEnds(e.target.checked)} />
                      <span>Ocultar dónde empieza y termina (200 m)</span>
                    </label>
                  ) : null}
                  <button type="button" className="pf-btn" onClick={makeVideo} disabled={video.busy}>
                    <Icon name="camera" size={16} />
                    {video.busy ? ` Creando video… ${video.pct} %` : videoFile ? " Crear de nuevo" : " Crear video para compartir"}
                  </button>
                  {video.busy ? <span className="hint">{video3d ? "Tarda cerca de un minuto y medio" : "Tarda unos 45 segundos"}; no cierres esta pantalla.</span> : null}
                  {videoFile && !video.busy ? (
                    <div className="pf-route-video-ready">
                      <video src={videoFile.url} playsInline muted loop autoPlay aria-label="Vista previa del video" />
                      <div className="acts">
                        <button type="button" className="pf-btn-primary" onClick={shareVideo}>
                          Compartir en redes
                        </button>
                        {/* En la app nativa no hay descargas: «Guardar en galería» sale en la hoja de compartir. */}
                        {Capacitor.isNativePlatform() ? null : <a className="pf-btn" href={videoFile.url} download={videoFile.name}>Guardar</a>}
                      </div>
                      <span className="hint">
                        Formato vertical 9:16, listo para historias y reels de Instagram, TikTok o WhatsApp.
                        {videoFile.ext !== "mp4" ? " Este navegador lo creó en WebM: si tu red no lo acepta, créalo desde Chrome o la app." : ""}
                      </span>
                    </div>
                  ) : null}
                  {!video.busy && video.msg ? <span className="hint">{video.msg}</span> : null}
                </div>
              ) : null}

              {colorOptions.length > 1 ? (
                <div className="pf-seg pf-route-colorby" role="group" aria-label="Colorear el trazo por">
                  {colorOptions.map((o) => (
                    <button key={o.id} type="button" aria-pressed={colorMode === o.id} onClick={() => setColorBy(o.id)}>{o.label}</button>
                  ))}
                </div>
              ) : null}
              <div className="pf-route-legend" aria-label="Leyenda del trazo">
                {colorMode !== "pace" ? (
                  <>
                    {usedZones.map((z) => {
                      const b = (colorMode === "hr" ? HR_BANDS : GRADE_BANDS)[z];
                      return <span key={z} className="pf-route-chip"><i style={{ background: b.color }} />{b.label}</span>;
                    })}
                    {colorMode === "hr" ? (
                      <span className="pf-route-chip">{payload?.maxHr ? `Según FC máx ${payload.maxHr}` : "Zonas aprox. (sin FC máx)"}</span>
                    ) : null}
                    <span className="pf-route-chip"><i className="dot start" />Inicio</span>
                    <span className="pf-route-chip"><i className="dot end" />Fin</span>
                  </>
                ) : hasPace ? (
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
                  <div className="pf-route-splits-title">Parciales por km <span>· toca uno para verlo en el mapa</span></div>
                  {splits.map((s) => {
                    const span = slowest && fastest && slowest > fastest ? slowest - fastest : 1;
                    const pct = s.paceS ? 35 + (65 * (slowest - s.paceS)) / span : 0;
                    const best = !s.partial && s.paceS === fastest;
                    return (
                      <button
                        key={s.km}
                        type="button"
                        className={`pf-split${best ? " is-best" : ""}${focusKm === Math.ceil(s.km) ? " is-focus" : ""}`}
                        aria-pressed={focusKm === Math.ceil(s.km)}
                        onClick={() => setFocusKm((k) => (k === Math.ceil(s.km) ? null : Math.ceil(s.km)))}
                      >
                        <span className="km">{s.partial ? `${String(s.km).replace(".", ",")}` : s.km}</span>
                        <span className="bar"><i style={{ width: `${Math.max(8, Math.min(100, pct))}%` }} /></span>
                        <span className="pace">{fmtPaceS(s.paceS)}</span>
                      </button>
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

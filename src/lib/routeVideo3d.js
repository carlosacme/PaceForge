/**
 * Video vertical del recorrido sobre un mapa 3D (relieve real y cámara que
 * sigue al corredor). Mapa: OpenFreeMap (sin clave, uso comercial y en video
 * permitido con créditos). Relieve: Terrain Tiles en AWS Open Data.
 * Los créditos van dibujados dentro del video: son obligatorios.
 *
 * MapLibre se carga solo al crear el video (no pesa en el arranque).
 */
import { replayAt, fmtClock, smoothByDistance } from "./routeMap.js";
import { VIDEO_W, VIDEO_H, pickVideoMime } from "./routeVideo.js";

// ~41,5 s en total (antes ~18,5 s): más tiempo siguiendo el recorrido.
export const INTRO_S = 3;
export const FOLLOW_S = 32;
export const OUTRO_S = 2.5;
export const SUMMARY_S = 4;
export const VIDEO_3D_SECONDS = INTRO_S + FOLLOW_S + OUTRO_S + SUMMARY_S;

/** El mapa se dibuja a la mitad en CSS y con densidad 2: rótulos legibles en el celular. */
const DENSITY = 2;
const CSS_W = VIDEO_W / DENSITY;
const CSS_H = VIDEO_H / DENSITY;
const PITCH = 54;
const ORANGE = "#f97316";
const CREDITS = ["OpenFreeMap © OpenMapTiles · Datos © OpenStreetMap", "Relieve: Mapzen Terrain Tiles · USGS · NOAA"];

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const ease = (v) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
const lerp = (a, b, k) => a + (b - a) * k;

/** Avance 0..1 de cada punto a lo largo de la línea (en Mercator, como lo mide el mapa). */
export function lineFractions(coords) {
  const merc = coords.map(([lat, lng]) => [
    lng / 360,
    -Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI),
  ]);
  const cum = [0];
  for (let i = 1; i < merc.length; i += 1) {
    cum.push(cum[i - 1] + Math.hypot(merc[i][0] - merc[i - 1][0], merc[i][1] - merc[i - 1][1]));
  }
  const total = cum[cum.length - 1] || 1;
  return cum.map((c) => c / total);
}

/** Expresión de color de la línea: colores de zona hasta `cut` y transparente después. */
export function gradientUpTo(segments, fracs, cut) {
  const clear = "rgba(0,0,0,0)";
  if (!segments.length || cut <= 0) return ["step", ["line-progress"], clear, 1, clear];
  const expr = ["step", ["line-progress"], segments[0].color];
  let last = 0;
  for (const s of segments.slice(1)) {
    const f = fracs[s.fromIdx];
    if (f >= cut) break;
    if (f <= last + 1e-6) continue;
    expr.push(f, s.color);
    last = f;
  }
  if (cut < 1) expr.push(Math.max(cut, last + 1e-6), clear);
  if (expr.length === 3) expr.push(1, segments[0].color);
  return expr;
}

export const PRIVACY_M = 200;
const metersBetween = ([a, b], [c, d]) => Math.hypot((a - c) * 111320, (b - d) * 111320 * Math.cos((a * Math.PI) / 180));

/**
 * Quita del mapa la salida y la llegada (suelen ser la casa del atleta): todo
 * lo que queda a menos de `radiusM` en línea recta. La distancia y el tiempo
 * siguen contando desde el inicio real.
 * `short: true` = circuito tan corto que nunca se aleja: solo se recorta por
 * distancia corrida y el lugar se reconoce igual.
 */
export function hideEnds(input, radiusM = PRIVACY_M) {
  const { coords } = input;
  const n = coords?.length || 0;
  if (n < 4) return { ...input, short: true };
  let from = 0;
  while (from < n && metersBetween(coords[0], coords[from]) < radiusM) from += 1;
  let to = n - 1;
  while (to >= 0 && metersBetween(coords[n - 1], coords[to]) < radiusM) to -= 1;
  const short = to - from < 2;
  if (short) {
    let run = 0;
    from = 0;
    while (from < n - 1 && run < radiusM) { run += metersBetween(coords[from], coords[from + 1]); from += 1; }
    run = 0;
    to = n - 1;
    while (to > 0 && run < radiusM) { run += metersBetween(coords[to], coords[to - 1]); to -= 1; }
    if (to - from < 2) { from = 0; to = n - 1; }
  }
  const cut = (a) => (Array.isArray(a) && a.length === n ? a.slice(from, to + 1) : a);
  return {
    ...input,
    coords: cut(coords), dist: cut(input.dist), time: cut(input.time), alt: cut(input.alt),
    timeOffsetS: Array.isArray(input.time) && input.time.length === n ? input.time[from] - input.time[0] : 0,
    segments: (input.segments || [])
      .filter((s) => s.toIdx > from && s.fromIdx < to)
      .map((s) => ({ ...s, fromIdx: Math.max(0, s.fromIdx - from), toIdx: Math.min(to, s.toIdx) - from })),
    short,
  };
}

/** Relieve suave: se exagera más cuanto más plano es el recorrido. */
export function terrainExaggeration(alt) {
  const vals = (alt || []).filter((v) => v != null);
  if (!vals.length) return 1.6;
  const range = Math.max(...vals) - Math.min(...vals);
  if (range < 60) return 2;
  if (range < 200) return 1.5;
  return 1.2;
}

/** Vista general (centro y zoom) de la ruta en un cuadro vertical inclinado. */
export function overviewFor(coords) {
  let minLat = Infinity; let maxLat = -Infinity; let minLng = Infinity; let maxLng = -Infinity;
  for (const [lat, lng] of coords) {
    minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
    minLng = Math.min(minLng, lng); maxLng = Math.max(maxLng, lng);
  }
  const lat = (minLat + maxLat) / 2;
  const k = Math.cos((lat * Math.PI) / 180);
  const span = Math.max(Math.hypot((maxLng - minLng) * k, maxLat - minLat), 0.002);
  // La diagonal cabe en el ancho útil: así entra con cualquier giro de cámara.
  const zoom = Math.log2((CSS_W * 0.86 * 360 * k) / (512 * span));
  return { center: [(minLng + maxLng) / 2, lat], zoom: Math.max(9, Math.min(15.5, zoom)) };
}

/** Avance del recorrido (0..1) en el segundo t del video. */
export const progressAt = (t) => clamp01((t - INTRO_S) / FOLLOW_S);

/** Cámara en el segundo t: entra desde la vista general, sigue al punto y se aleja. */
export function cameraAt(scene, t) {
  const p = progressAt(t);
  // Centro promediado: la cámara no tiembla con las curvas ni con el GPS.
  let lat = 0; let lng = 0; let n = 0;
  for (let i = -4; i <= 4; i += 1) {
    const at = replayAt(scene, clamp01(p + i * 0.009));
    lat += at.point[0]; lng += at.point[1]; n += 1;
  }
  const near = { center: [lng / n, lat / n], zoom: Math.min(16, scene.overview.zoom + 1.7) };
  const far = scene.overview;
  const k = t < INTRO_S ? ease(t / INTRO_S) : 1 - ease((t - INTRO_S - FOLLOW_S) / OUTRO_S);
  return {
    center: [lerp(far.center[0], near.center[0], k), lerp(far.center[1], near.center[1], k)],
    zoom: lerp(far.zoom, near.zoom, k),
    pitch: lerp(46, PITCH, k),
    bearing: scene.bearing0 + 95 * (t / VIDEO_3D_SECONDS),
  };
}

function mapStyle(exaggeration) {
  const omt = (id, type, layer, paint, extra = {}) => ({ id, type, source: "omt", "source-layer": layer, paint, ...extra });
  const road = (id, classes, color, w14) => omt(id, "line", "transportation", {
    "line-color": color,
    "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 10, w14 / 6, 14, w14, 17, w14 * 4],
  }, { filter: ["match", ["get", "class"], classes, true, false], layout: { "line-cap": "round", "line-join": "round" } });
  const label = (id, layer, size, color, filter, extra = {}) => ({
    id, type: "symbol", source: "omt", "source-layer": layer, ...(filter ? { filter } : {}),
    layout: {
      "text-field": ["coalesce", ["get", "name:es"], ["get", "name:latin"], ["get", "name"]],
      "text-font": ["Noto Sans Bold"], "text-size": size, "text-max-width": 8, ...extra,
    },
    paint: { "text-color": color, "text-halo-color": "#0b1a30", "text-halo-width": 1.6 },
  });
  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      omt: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
      // Dos fuentes iguales: MapLibre pide no compartir la del relieve con el sombreado.
      dem: { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, maxzoom: 14 },
      shade: { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, maxzoom: 14 },
    },
    terrain: { source: "dem", exaggeration },
    sky: { "sky-color": "#0d1f38", "horizon-color": "#3b5f8f", "fog-color": "#16305a", "fog-ground-blend": 0.6, "horizon-fog-blend": 0.7, "sky-horizon-blend": 0.8 },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": "#1b3654" } },
      omt("cover", "fill", "landcover", {
        "fill-color": ["match", ["get", "class"], "wood", "#1d4a46", "grass", "#28534a", "sand", "#5a5a4c", "wetland", "#1f4a50", "#1f4450"],
        "fill-opacity": 0.85,
      }),
      omt("park", "fill", "park", { "fill-color": "#1f5146", "fill-opacity": 0.5 }),
      omt("use", "fill", "landuse", { "fill-color": "#2a4566", "fill-opacity": 0.6 }),
      { id: "hills", type: "hillshade", source: "shade", paint: { "hillshade-exaggeration": 0.55, "hillshade-shadow-color": "#071426", "hillshade-highlight-color": "#8fb3d9", "hillshade-accent-color": "#0d1f38" } },
      omt("water", "fill", "water", { "fill-color": "#0c2a55" }),
      omt("river", "line", "waterway", { "line-color": "#1c4c8a", "line-width": 1.4 }),
      road("road-path", ["path", "track"], "#6f8bab", 0.9),
      road("road-minor", ["minor", "service"], "#7f9aba", 1.6),
      road("road-mid", ["secondary", "tertiary"], "#a3b8d1", 2.6),
      road("road-main", ["motorway", "trunk", "primary"], "#d3c19a", 3.4),
      omt("houses", "fill-extrusion", "building", {
        "fill-extrusion-color": "#4b6b92",
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 5],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0.75,
      }, { minzoom: 14 }),
      label("lbl-road", "transportation_name", 11, "#c5d3e6", null, { "symbol-placement": "line" }),
      label("lbl-water", "water_name", 13, "#8fb8ea"),
      label("lbl-place", "place", ["match", ["get", "class"], ["city", "town"], 17, 13], "#ffffff"),
    ],
  };
}

const lineLook = { "line-cap": "round", "line-join": "round" };
function addRoute(map, coords) {
  map.addSource("route", {
    type: "geojson", lineMetrics: true, tolerance: 0,
    data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords.map(([lat, lng]) => [lng, lat]) } },
  });
  const before = "houses";
  map.addLayer({ id: "route-all", type: "line", source: "route", layout: lineLook, paint: { "line-color": "#ffffff", "line-opacity": 0.28, "line-width": 5 } }, before);
  map.addLayer({ id: "route-edge", type: "line", source: "route", layout: lineLook, paint: { "line-width": 10, "line-gradient": gradientUpTo([], [], 0) } }, before);
  map.addLayer({ id: "route-done", type: "line", source: "route", layout: lineLook, paint: { "line-width": 6, "line-gradient": gradientUpTo([], [], 0) } }, before);
}

const waitFor = (map, event, ms) => new Promise((resolve) => {
  const done = (ok) => { clearTimeout(timer); map.off(event, yes); resolve(ok); };
  const yes = () => done(true);
  const timer = setTimeout(() => done(false), ms);
  map.on(event, yes);
});

/** Prepara el mapa fuera de pantalla y precarga lo que verá la cámara. */
export async function createRouteScene(input, { onProgress } = {}) {
  const maplibregl = (await import("maplibre-gl")).default;
  const fracs = lineFractions(input.coords);
  const [aLat, aLng] = input.coords[0];
  const overview = overviewFor(input.coords);
  const scene = {
    ...input, fracs, overview,
    // Arranca mirando desde la salida hacia el centro del recorrido.
    bearing0: (Math.atan2((overview.center[0] - aLng) * Math.cos((aLat * Math.PI) / 180), overview.center[1] - aLat) * 180) / Math.PI - 45,
    altS: input.alt && input.dist ? smoothByDistance(input.alt, input.dist, 80) : null,
  };
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  box.style.cssText = `position:fixed;left:-9999px;top:0;width:${CSS_W}px;height:${CSS_H}px;pointer-events:none`;
  document.body.appendChild(box);
  let map = null;
  const destroy = () => { try { map?.remove(); } finally { box.remove(); } };
  try {
    map = new maplibregl.Map({
      container: box, style: mapStyle(terrainExaggeration(input.alt)), ...cameraAt(scene, 0),
      pixelRatio: DENSITY, interactive: false, attributionControl: false, fadeDuration: 0, maxPitch: 75,
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    });
    let failed = 0;
    map.on("error", (e) => { failed += 1; if (failed <= 3) console.warn("video 3D:", e?.error?.message || e); });
    if (!(await waitFor(map, "load", 20000))) throw new Error("El mapa 3D no cargó");
    addRoute(map, input.coords);
    const steps = 14;
    for (let i = 0; i <= steps; i += 1) {
      map.jumpTo(cameraAt(scene, (i / steps) * (INTRO_S + FOLLOW_S + OUTRO_S)));
      map.triggerRepaint();
      await waitFor(map, "idle", 5000);
      onProgress?.(i / steps);
    }
  } catch (e) {
    destroy();
    throw e;
  }
  return { scene, map, destroy };
}

const font = (weight, size) => `${weight} ${size}px system-ui, sans-serif`;
const fmtKm = (km) => (km == null ? "—" : km.toFixed(2).replace(".", ","));
const fmtPace = (s) => (s > 0 ? fmtClock(s) : "—");

function fitText(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

function drawProfile(ctx, scene, at, x, y, w, h) {
  const { altS, dist } = scene;
  if (!altS || !dist) return;
  const lo = Math.min(...altS);
  const hi = Math.max(lo + 15, ...altS);
  const d0 = dist[0];
  const total = (dist[dist.length - 1] - d0) || 1;
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    for (let i = 0; i < dist.length; i += 4) ctx.lineTo(x + ((dist[i] - d0) / total) * w, y + h - ((altS[i] - lo) / (hi - lo)) * h);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
  };
  ctx.fillStyle = "rgba(255,255,255,.2)";
  path();
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y - 2, w * clamp01(((at.km || 0) * 1000 - d0) / total), h + 4);
  ctx.clip();
  ctx.fillStyle = ORANGE;
  path();
  ctx.fill();
  ctx.restore();
}

/** Dibuja el cuadro del segundo t: mapa, punto, datos y créditos. */
export function drawFrame3d(ctx, { scene, map }, t) {
  const W = VIDEO_W;
  const H = VIDEO_H;
  const p = progressAt(t);
  const at = replayAt(scene, p);
  const next = Math.min(scene.fracs.length - 1, at.idx + 1);
  const [a, b] = [scene.coords[at.idx], scene.coords[next]];
  const step = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const part = step > 0 ? clamp01(Math.hypot(at.point[0] - a[0], at.point[1] - a[1]) / step) : 0;
  const cut = p >= 1 ? 1 : lerp(scene.fracs[at.idx], scene.fracs[next], part);
  map.jumpTo(cameraAt(scene, t));
  map.setPaintProperty("route-done", "line-gradient", gradientUpTo(scene.segments, scene.fracs, cut));
  map.setPaintProperty("route-edge", "line-gradient", gradientUpTo([{ color: "#071426", fromIdx: 0 }], scene.fracs, cut));
  map.redraw();
  ctx.fillStyle = "#0d1f38";
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(map.getCanvas(), 0, 0, W, H);

  // Punto que avanza
  const px = map.project([at.point[1], at.point[0]]);
  const [x, y] = [px.x * DENSITY, px.y * DENSITY];
  const halo = ctx.createRadialGradient(x, y, 0, x, y, 54);
  halo.addColorStop(0, "rgba(249,115,22,.7)");
  halo.addColorStop(1, "rgba(249,115,22,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(x - 54, y - 54, 108, 108);
  for (const [r, c] of [[17, "#fff"], [11, ORANGE]]) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sombras arriba y abajo para leer los textos
  const shade = (y0, y1, from, to) => {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, from);
    g.addColorStop(1, to);
    ctx.fillStyle = g;
    ctx.fillRect(0, y0, W, y1 - y0);
  };
  // Franja casi sólida tras el título: los nombres del mapa no lo cruzan.
  shade(0, 205, "rgba(9,21,40,1)", "rgba(9,21,40,.94)");
  shade(205, 300, "rgba(9,21,40,.94)", "rgba(9,21,40,0)");
  shade(880, H, "rgba(9,21,40,0)", "rgba(9,21,40,.96)");

  ctx.textAlign = "left";
  ctx.fillStyle = ORANGE;
  ctx.font = font(900, 24);
  ctx.fillText("RUNNING APEX FLOW", 48, 84);
  ctx.fillStyle = "#fff";
  // Baja el tamaño antes de cortar el título.
  for (let size = 48; size >= 34; size -= 2) {
    ctx.font = font(900, size);
    if (ctx.measureText(String(scene.title || "")).width <= W - 96) break;
  }
  ctx.fillText(fitText(ctx, String(scene.title || "Mi entreno"), W - 96), 48, 144);
  ctx.fillStyle = "rgba(255,255,255,.8)";
  ctx.font = font(600, 27);
  ctx.fillText(fitText(ctx, scene.subtitle || "", W - 96), 48, 186);

  const endK = ease((t - INTRO_S - FOLLOW_S - OUTRO_S * 0.7) / 0.7);
  ctx.globalAlpha = 1 - endK;
  const stats = [["DISTANCIA", fmtKm(at.km), "km"], ["TIEMPO", fmtClock(at.elapsedS == null ? null : at.elapsedS + (scene.timeOffsetS || 0)), ""], ["RITMO", fmtPace(at.paceS), "/km"]];
  stats.forEach(([label, value, unit], i) => {
    const sx = [48, 256, 480][i];
    ctx.fillStyle = "rgba(255,255,255,.75)";
    ctx.font = font(800, 22);
    ctx.fillText(label, sx, 1040);
    ctx.fillStyle = "#fff";
    ctx.font = font(900, 50);
    ctx.fillText(value, sx, 1096);
    const w = ctx.measureText(value).width;
    ctx.fillStyle = ORANGE;
    ctx.font = font(800, 24);
    ctx.fillText(unit, sx + w + 6, 1096);
  });
  drawProfile(ctx, scene, at, 48, 1126, W - 96, 56);
  ctx.globalAlpha = 1;

  if (endK > 0) {
    ctx.globalAlpha = endK;
    shade(560, H, "rgba(9,21,40,0)", "rgba(9,21,40,.97)");
    const s = scene.summary || {};
    ctx.textAlign = "center";
    ctx.fillStyle = ORANGE;
    ctx.font = font(900, 28);
    ctx.fillText("ENTRENO COMPLETADO", W / 2, 850);
    ctx.fillStyle = "#fff";
    ctx.font = font(900, 140);
    const km = s.km != null ? String(s.km).replace(".", ",") : "—";
    ctx.fillText(km, W / 2 - 34, 985);
    const kw = ctx.measureText(km).width;
    ctx.textAlign = "left";
    ctx.font = font(800, 44);
    ctx.fillText("km", W / 2 - 34 + kw / 2 + 14, 985);
    ctx.textAlign = "center";
    const rows = [["TIEMPO", s.time], ["RITMO", s.pace ? `${s.pace}/km` : null], ["PULSO", s.hr ? `${s.hr} lpm` : null], ["DESNIVEL", s.up ? `+${s.up} m` : null]].filter((r) => r[1]);
    rows.forEach(([k, v], i) => {
      const cx = 48 + ((W - 96) / rows.length) * (i + 0.5);
      ctx.fillStyle = "rgba(255,255,255,.75)";
      ctx.font = font(800, 20);
      ctx.fillText(k, cx, 1072);
      ctx.fillStyle = "#fff";
      ctx.font = font(900, 32);
      ctx.fillText(v, cx, 1114);
    });
    ctx.globalAlpha = 1;
  }

  // Créditos obligatorios, siempre visibles
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,.78)";
  ctx.font = font(600, 17);
  CREDITS.forEach((c, i) => ctx.fillText(c, W / 2, 1220 + i * 24));
  ctx.textAlign = "left";
}

/** Prepara el mapa (≈40 % de la barra) y graba en tiempo real. */
export async function recordRouteVideo3d(input, { onProgress, fps = 30 } = {}) {
  const mime = pickVideoMime();
  if (!mime) throw new Error("Este equipo no puede grabar video");
  const view = await createRouteScene(input, { onProgress: (p) => onProgress?.(p * 0.4) });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = VIDEO_W;
    canvas.height = VIDEO_H;
    const ctx = canvas.getContext("2d");
    drawFrame3d(ctx, view, 0);
    return await new Promise((resolve, reject) => {
      const rec = new MediaRecorder(canvas.captureStream(fps), { mimeType: mime, videoBitsPerSecond: 5_000_000 });
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
      rec.onerror = (e) => reject(e?.error || new Error("Error al grabar"));
      rec.onstop = () => {
        const type = mime.split(";")[0];
        resolve({ blob: new Blob(chunks, { type }), mime: type, ext: type === "video/mp4" ? "mp4" : "webm" });
      };
      rec.start(250);
      const t0 = performance.now();
      const tick = () => {
        try {
          const t = (performance.now() - t0) / 1000;
          drawFrame3d(ctx, view, Math.min(t, VIDEO_3D_SECONDS));
          onProgress?.(0.4 + 0.6 * clamp01(t / VIDEO_3D_SECONDS));
          if (t < VIDEO_3D_SECONDS) requestAnimationFrame(tick);
          else setTimeout(() => rec.stop(), 150);
        } catch (e) {
          reject(e);
        }
      };
      requestAnimationFrame(tick);
    });
  } finally {
    view.destroy();
  }
}

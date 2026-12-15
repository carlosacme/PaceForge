/**
 * src/lib/intervals.js
 * -----------------------------------------------------------
 * Traduce workouts de RunningApexFlow -> texto de intervals.icu
 * (que a su vez lo empuja a Garmin/COROS como workout guiado).
 *
 * REGLAS VALIDADAS EN PRUEBAS REALES CON GARMIN:
 *  1. El texto va en 'description' EN LA RAIZ del evento.
 *     Dentro de workout_doc NO se parsea (workout_doc es de solo lectura).
 *  2. RANGOS de ritmo siempre ("4:26-4:20/km Pace"). Un valor unico
 *     no se traduce a objetivo en el reloj.
 *  3. Ritmos ABSOLUTOS, nunca porcentajes ni zonas.
 *  4. "m" = MINUTOS. Para 400 metros se escribe 0.4km.
 *  5. Linea en blanco antes y despues de cada seccion.
 *  6. El atleta necesita ritmo umbral configurado en intervals.icu
 *     (Settings > Sport Settings) o no se calcula carga.
 *
 * Los ritmos salen SIEMPRE de vdot.js (fuente unica de verdad).
 * -----------------------------------------------------------
 */

import { pacesForVdot, fmtPace } from "./vdot.js";
import { readStructure } from "./workoutStructure.js";
import {
  classifyPlanKind,
  mergeAdjacentNormalizedSteps,
  resolveDanielsZone,
} from "./blockComparison.js";

/**
 * Mapeo de esfuerzos cualitativos -> zona Daniels.
 * Necesario porque la IA genera textos como "5K race effort"
 * en lugar de ritmos numericos (formato B de la columna structure).
 */
export const EFFORT_TO_ZONE = {
  // Facil
  "conversational pace": "E", "easy jog": "E", "relaxed easy pace": "E",
  "easy": "E", "easy pace": "E", "recovery": "E", "recovery jog": "E",
  "trote suave": "E", "suave": "E", "rodaje": "E",
  // Maraton
  "marathon pace": "M", "marathon effort": "M", "moderate": "M",
  "ritmo maraton": "M", "moderada": "M",
  // Medio maraton (entre M y T)
  "half marathon effort": "HM", "half marathon pace": "HM",
  "ritmo medio maraton": "HM",
  // Umbral
  "comfortably hard effort": "T", "comfortably hard": "T",
  "threshold": "T", "tempo": "T", "moderate hard": "T",
  "umbral": "T", "fuerte": "T",
  // 10K (entre T e I)
  "10k race effort": "T10", "10k pace": "T10", "ritmo 10k": "T10",
  // Intervalo / VO2max
  "5k race effort": "I", "5k pace": "I", "3k race effort": "I",
  "hard": "I", "vo2max": "I", "intervalos": "I", "muy fuerte": "I",
  // Repeticion / velocidad
  "mile race effort": "R", "800m race effort": "R", "400m race effort": "R",
  "very hard": "R", "sprint": "R", "repetition": "R", "repeticiones": "R",
};

// Parsea UN extremo de duracion: "1:30" (reloj mm:ss) o "2" / "8.5" (numero
// plano, interpretado con la unidad del rango: min por defecto, o sec).
// El reloj (mm:ss) SIEMPRE gana: no se le aplica unidad, ya trae segundos.
function parseDurationToken(tok, unit) {
  const clock = tok.match(/^(\d+):(\d{2})$/);
  if (clock) return parseInt(clock[1], 10) * 60 + parseInt(clock[2], 10);
  const num = tok.match(/^(\d+(?:\.\d+)?)$/);
  if (num) {
    const val = parseFloat(num[1]);
    return Math.round(unit === "sec" ? val : val * 60); // por defecto minutos
  }
  return null;
}

/** Detecta unidad en un string de duracion. "seg"/"s" -> sec; "min" -> min. */
function detectDurationUnit(s) {
  // Segundos EN: sec/secs; ES: seg/segs/segundos; abreviado: s (no "skip").
  if (/(?:segundos|segs|seg|secs|sec)(?![a-z])/.test(s)) return "sec";
  if (/\d\s*s(?![a-z])/.test(s)) return "sec";
  if (/(?:minutos?|mins?)(?![a-z])/.test(s)) return "min";
  return "";
}

/**
 * "10 min" | "8 min 30 sec" | "26 sec" | "60 seg caminar" | "1:30" -> segundos.
 * Tambien RANGOS ("1:30-2:00 min", "90-120 sec", "18-20 seg"): punto medio.
 * Acepta ES (seg/segundos) e EN (sec), e ignora texto tras la unidad
 * ("60 seg caminar" -> 60). El reloj "M:SS min" va ANTES del regex laxo de
 * min para no interpretar "1:30 min" como 30 minutos.
 */
export function durationToSecs(str) {
  if (str == null) return null;
  if (typeof str === "number") return str > 300 ? str : str * 60;
  const s = String(str).toLowerCase().trim();

  // Rango primero: "1:30-2:00 min" | "90-120 sec" | "18-20 seg" -> punto medio.
  // No exige unidad al final ($): "18-20 seg" y "90-120 sec algo" valen.
  const range = s.match(/^([\d.:]+)\s*[-–]\s*([\d.:]+)/);
  if (range) {
    const unit = detectDurationUnit(s);
    const a = parseDurationToken(range[1], unit);
    const b = parseDurationToken(range[2], unit);
    if (a != null && b != null) return Math.round((a + b) / 2);
  }

  // Reloj mm:ss con sufijo OPCIONAL ("1:30", "1:30 min", "2:00 min"). DEBE ir
  // antes del regex laxo de "min": sin esto, /(\d+)\s*min/ engancha el "30" de
  // "1:30 min" y devuelve 30 min (1800s) -> el reloj mostraba "30m".
  // Sufijo opcional; no exige fin de string (permite basura tras la unidad).
  const clockSuffixed = s.match(/^(\d+):(\d{2})(?:\s*(?:minutos?|mins?|segundos|segs|seg|secs|sec))?/);
  if (clockSuffixed) {
    return parseInt(clockSuffixed[1], 10) * 60 + parseInt(clockSuffixed[2], 10);
  }

  // Unidades laxas: "60 seg caminar", "90 seg trote suave", "2 min", "26 sec".
  // NO anclar al final: el texto tras la unidad se ignora.
  // "s" bare: (?![a-z]) evita enganchar la "s" de "seg" a medias (ya cubierto
  // arriba) y evita "60 skip".
  const min = s.match(/(\d+)\s*(?:minutos?|mins?)(?![a-z])/);
  const sec = s.match(/(\d+)\s*(?:segundos|segs|seg|secs|sec|s)(?![a-z])/);
  if (min || sec) {
    return (min ? parseInt(min[1], 10) : 0) * 60 + (sec ? parseInt(sec[1], 10) : 0);
  }
  const clock = s.match(/^(\d+):(\d{2})$/);
  if (clock) return parseInt(clock[1], 10) * 60 + parseInt(clock[2], 10);
  const plain = s.match(/^(\d+(?:\.\d+)?)$/);
  if (plain) return Math.round(parseFloat(plain[1]) * 60);
  return null;
}

/** segundos -> "8m30s" | "10m" | "26s"   (m = minutos en intervals.icu) */
function secsToIcuDuration(secs) {
  const total = Math.round(secs);
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m && s) return `${m}m${s}s`;
  if (m) return `${m}m`;
  return `${s}s`;
}

/** "5:30-6:00 min/km" -> "5:30-6:00" | "4:23 min/km" -> rango +-3s */
function parseNumericPace(str, tolerance = 3) {
  if (!str) return null;
  const s = String(str).trim();
  const range = s.match(/(\d+):(\d{2})\s*[-–]\s*(\d+):(\d{2})/);
  if (range) {
    const a = +range[1] * 60 + +range[2];
    const b = +range[3] * 60 + +range[4];
    return `${fmtPace(a)}-${fmtPace(b)}`;
  }
  const single = s.match(/(\d+):(\d{2})/);
  if (single) {
    const t = +single[1] * 60 + +single[2];
    return `${fmtPace(t + tolerance)}-${fmtPace(t - tolerance)}`;
  }
  return null;
}

/** Esfuerzo cualitativo -> rango de ritmo usando el VDOT del atleta */
function qualitativeToPace(effort, vdot) {
  const key = String(effort || "").toLowerCase().trim();
  const zone = EFFORT_TO_ZONE[key];
  if (!zone) return null;
  const p = pacesForVdot(vdot);
  if (!p) return null;
  const v = p[zone];
  if (v === undefined) return null;
  if (Array.isArray(v)) return `${fmtPace(v[0])}-${fmtPace(v[1])}`;
  return `${fmtPace(v + 3)}-${fmtPace(v - 3)}`;
}

/**
 * Extrae la distancia del NOMBRE del bloque: "400m fuerte" -> 0.4 km,
 * "800m" -> 0.8, "1km"/"1.5 km" -> n. Devuelve null si no hay distancia.
 * Clave: NO confundir "min" con metros. La unidad debe ser exactamente
 * "m" o "km"; el lookahead (?![a-z]) descarta "min" (la "i" tras la "m").
 */
export function distKmFromLabel(label) {
  const s = String(label || "").toLowerCase();
  const m = s.match(/(\d+(?:\.\d+)?)\s*(km|m)(?![a-z])/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  return m[2] === "km" ? n : n / 1000;
}

// Distancia (km) desde el campo distance_km del bloque. Acepta "0.4", "0.4km",
// "400m" o numero. Devuelve null si vacio/invalido.
function parseDistKm(val) {
  if (val == null) return null;
  const s = String(val).trim();
  if (s === "") return null;
  const fromLabel = distKmFromLabel(s);        // "400m" | "0.4km"
  if (fromLabel != null) return fromLabel;
  const num = parseFloat(s);                    // "0.4" | 0.4
  return Number.isFinite(num) && num > 0 ? num : null;
}

/** Normaliza un bloque de cualquier formato a {label, secs, pace, distKm} */
function normalizeBlock(b, vdot) {
  // Formato B (generado por IA): block_type / target_pace / duration_min
  const isB = "block_type" in b || "target_pace" in b || "duration_min" in b;
  if (isB) {
    const label = b.block_type || "";
    const secs = durationToSecs(b.duration_min);
    // Las recuperaciones van SIEMPRE por tiempo, aunque el nombre mencione
    // metros ("Recuperacion (400m trote)"): no son un intervalo de distancia.
    // El dato distance_km manda; el nombre ("400m") queda como red de seguridad.
    // El calentamiento y la activacion van por TIEMPO si lo traen: su
    // distance_km es la de UNA repeticion ("0.1" en un 4x100m), no la del
    // bloque, y exportarlo por distancia convierte 5 min en 100 metros.
    // Excepcion: una recuperacion SIN duracion ("6x(1km + 0.4km)") solo
    // existe por distancia; descartarla borraba el descanso y fundia las
    // series en un bloque continuo ("6 km" en vez de 6x1km + 0.4km).
    const distKm = (isRecovery(label) && secs) || (secs && isWarmupish(label))
      ? null
      : (parseDistKm(b.distance_km) ?? (isRecovery(label) ? null : distKmFromLabel(label)));
    // Un bloque por distancia sobrevive aunque no tenga duracion parseable.
    if (!secs && distKm == null) return null;
    // OJO: no usar target_hr como fallback. Es un descriptor de pulso
    // ("moderada", "baja"), no de ritmo. Usarlo hace que sesiones de
    // gimnasio ("Sentadillas...") obtengan ritmos inventados.
    const pace = parseNumericPace(b.target_pace)
              || qualitativeToPace(b.target_pace, vdot);
    return { label, secs, pace, distKm };
  }
  // Formato A (builder manual): phase / pace / duration
  const label = b.phase || "";
  const secs = durationToSecs(b.duration);
  const distKm = (isRecovery(label) && secs) || (secs && isWarmupish(label))
    ? null
    : (parseDistKm(b.distance_km) ?? (isRecovery(label) ? null : distKmFromLabel(label)));
  if (!secs && distKm == null) return null;
  const pace = parseNumericPace(b.pace) || qualitativeToPace(b.intensity, vdot);
  return { label, secs, pace, distKm };
}

const sectionOf = (label) => {
  const l = String(label).toLowerCase();
  if (/calent|warm/.test(l)) return "Warmup";
  if (/enfri|cool|vuelta a la calma/.test(l)) return "Cooldown";
  return null;
};

/**
 * Filtro del Registro (Garmin: Todos / Calentamiento / Carrera / Enfriamiento).
 * Reusa sectionOf; aliases extra (WU, CD) no se meten en sectionOf para no
 * cambiar el agrupado del texto hacia el reloj.
 * "Carrera" = todo lo que no es warmup ni cooldown (incl. recuperaciones).
 */
export function classifyStepSection(label) {
  const section = sectionOf(label);
  if (section === "Warmup") return "warmup";
  if (section === "Cooldown") return "cooldown";
  const l = String(label || "").toLowerCase();
  if (/\bwu\b|warm[\s-]?up/.test(l)) return "warmup";
  if (/\bcd\b|cool[\s-]?down/.test(l)) return "cooldown";
  return "race";
}

function isRecovery(label) {
  return /recovery|recuperaci|descanso|rest|trote|jog/.test(String(label).toLowerCase());
}

/**
 * Calentamiento y progresivos de activacion.
 *
 * Un "4x100m progresivos" NO es una serie de intervalos: es un bloque continuo
 * cuyo nombre describe lo que se hace dentro. Tratarlo como intervalos lo parte
 * en trozos por distancia y le borra los minutos que si traia.
 */
function isWarmupish(label) {
  return /activaci[oó]n|progresiv|calentamiento|warm/.test(String(label).toLowerCase());
}

export const WATCH_FAST_LABEL = "RÁPIDO";
export const WATCH_RECOVERY_LABEL = "RECUPERACIÓN";
export const WATCH_EASY_LABEL = "RODAJE";
export const WATCH_TEMPO_LABEL = "RITMO";

function watchWorkLabel(step) {
  const zone = step?.zone || step?.target_zone;
  if (zone === "E") return WATCH_EASY_LABEL;
  if (zone === "M" || zone === "T") return WATCH_TEMPO_LABEL;
  return WATCH_FAST_LABEL;
}

/**
 * Sesion con series / recuperaciones / intervalo por distancia.
 * Un rodaje continuo NO entra: el texto ICU debe quedar igual que hoy.
 */
function sessionHasIntervals(norm) {
  if (!Array.isArray(norm) || !norm.length) return false;
  if (norm.some((s) => isRecovery(s.label))) return true;
  if (norm.some((s) => /intervalo|repetici/i.test(String(s.label || "")))) return true;
  const body = norm.filter((s) => {
    const sec = sectionOf(s.label);
    return sec !== "Warmup" && sec !== "Cooldown";
  });
  return body.some((s) => s.distKm != null && s.distKm > 0 && s.distKm < 8);
}

// Un bloque con distancia en el nombre ("400m") se exporta POR DISTANCIA
// ("0.4km"): el reloj marca la vuelta al cumplir los metros, como se corren
// los intervalos de verdad. Si no hay distancia, va por tiempo (comportamiento
// previo). Formato ICU de distancia: 400 m -> "0.4km" (ver encabezado, regla 4).
const stepLine = (s) => {
  const amount = s.distKm != null ? `${s.distKm}km` : secsToIcuDuration(s.secs);
  return s.pace ? `- ${amount} ${s.pace}/km Pace` : `- ${amount}`;
};

/**
 * Linea ICU. Con watchStepLabels:
 *  - texto ANTES de la duracion = cue que Garmin/COROS anuncia (RÁPIDO / RECUPERACIÓN)
 *  - intensity=rest = paso FIT rest (ICU no usa recovery:true en description)
 *  - intensity=warmup|cooldown|active para WU / CD / trabajo
 *  - sin Pace si el bloque no trae ritmo (TEST all-out): el reloj no alerta
 */
function formatIcuStep(s, labeled, role) {
  if (!labeled) return stepLine(s);
  const pace = s.pace;
  let cue = "";
  let intensity = "";
  if (role === "warmup") {
    intensity = "warmup";
  } else if (role === "cooldown") {
    intensity = "cooldown";
  } else if (isRecovery(s.label) || s.kind === "recovery" || s.kind === "rest") {
    cue = WATCH_RECOVERY_LABEL;
    intensity = "rest";
  } else {
    cue = watchWorkLabel(s);
    intensity = "active";
  }
  const amount = s.distKm != null ? `${s.distKm}km` : secsToIcuDuration(s.secs);
  const cueBit = cue ? `${cue} ` : "";
  const paceBit = pace ? ` ${pace}/km Pace` : "";
  const intBit = intensity ? ` intensity=${intensity}` : "";
  return `- ${cueBit}${amount}${paceBit}${intBit}`;
}

/**
 * Agrupa pares (trabajo + recuperacion) repetidos en "Main Set Nx".
 * Mejora la lectura y hace que el reloj muestre "Main Set 3/5".
 * Tambien se usa en la vista "Ver detalle" del calendario del atleta.
 */
export function groupRepeats(steps) {
  const out = [];
  const sigOf = (x) => `${x.secs}|${x.distKm}|${x.pace}`;
  const pairSig = (x, y) => `${sigOf(x)}|${sigOf(y)}`;
  let i = 0;
  while (i < steps.length) {
    const a = steps[i], b = steps[i + 1];
    if (b && isRecovery(b.label) && !isRecovery(a.label)) {
      const base = pairSig(a, b);
      let reps = 1, j = i + 2;
      while (j + 1 < steps.length && pairSig(steps[j], steps[j + 1]) === base) {
        reps++; j += 2;
      }
      // La ultima serie no lleva recuperacion detras (la sigue el enfriamiento),
      // pero es la misma serie: entra en el grupo en vez de quedarse suelta como
      // un paso huerfano que el reloj no relaciona con las anteriores. Solo si
      // es identica en distancia y ritmo, y solo al final: mas adelante, la
      // recuperacion que ICU añade a esa repeticion si alteraria la sesion.
      const trailing = steps[j];
      if (trailing && j === steps.length - 1 && !isRecovery(trailing.label) && sigOf(trailing) === sigOf(a)) {
        reps++; j++;
      }
      if (reps > 1) {
        out.push({ type: "repeat", reps, steps: [a, b] });
        i = j;
        continue;
      }
    }
    out.push({ type: "single", step: steps[i] });
    i++;
  }
  return out;
}

/**
 * Expande bloques colapsados "Nx<dist>" ("8x400m", "4x100m", "6 x 800m") en N
 * bloques de trabajo individuales, cada uno por distancia. Si el bloque
 * SIGUIENTE es una recuperacion, la intercala entre repeticiones (N-1 copias) y
 * consume el bloque original, de modo que "8x400m + recuperacion" salga como los
 * intervalos separados que la IA deberia haber generado.
 *
 * Solo actua ante el patron "Nx" explicito (N>=2). Un bloque ya individual
 * ("Repeticion 1 - 400m", sin "Nx") NO se toca -> no duplica lo que ya funciona.
 */
function expandRepeatBlocks(structure) {
  const arr = Array.isArray(structure) ? structure : [];
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const b = arr[i] || {};
    const name = String(b.phase ?? b.block_type ?? "");
    const m = name.match(/(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(km|m)(?![a-z])/i);
    const reps = m ? parseInt(m[1], 10) : 0;
    // Un calentamiento o una activacion con "Nx" en el nombre describen lo que
    // pasa DENTRO de un bloque continuo, no una serie de intervalos.
    if (!m || reps < 2 || isWarmupish(name)) { out.push(b); continue; }

    const unit = m[3].toLowerCase();
    const distKmVal = unit === "km" ? parseFloat(m[2]) : parseFloat(m[2]) / 1000;
    const distLabel = `${m[2]}${unit}`; // "400m"
    const isB = "block_type" in b || "target_pace" in b || "duration_min" in b;

    // ¿Recuperacion inmediatamente despues? Se intercala y se consume.
    const next = arr[i + 1];
    const recovery =
      next && isRecovery(String(next.phase ?? next.block_type ?? "")) ? next : null;

    for (let r = 1; r <= reps; r++) {
      const rep = { ...b };
      const repName = `Repetición ${r} - ${distLabel}`;
      if (isB) { rep.block_type = repName; delete rep.duration_min; }
      else { rep.phase = repName; delete rep.duration; }
      rep.distance_km = String(distKmVal); // dato explicito (nombre = respaldo)
      out.push(rep);
      if (recovery && r < reps) out.push({ ...recovery });
    }
    if (recovery) i++; // consumir el bloque de recuperacion original colapsado
  }
  return out;
}

/**
 * Convierte una fila de la tabla workouts al texto de intervals.icu.
 *
 * @param {object} workout - fila de workouts (usa structure o workout_structure)
 * @param {number} vdot    - VDOT del atleta (de athlete_evaluations.vdot)
 * @param {object} [options]
 * @param {boolean} [options.watchStepLabels] - etiquetas RÁPIDO/RECUPERACIÓN
 *   e intensity= para el reloj. OFF por defecto; no cambia lo ya enviado.
 * @returns {string} texto para el campo 'description' del evento
 */
export function toIntervalsText(workout, vdot = 42.5, options = {}) {
  const watchStepLabels = options === true || options?.watchStepLabels === true;
  const structure = expandRepeatBlocks(readStructure(workout));

  // Sin estructura: sesion simple desde duration_min
  if (!Array.isArray(structure) || structure.length === 0) {
    const mins = workout?.duration_min || 30;
    const p = pacesForVdot(vdot);
    const pace = p ? ` ${fmtPace(p.E[0])}-${fmtPace(p.E[1])}/km Pace` : "";
    return `Sesion\n- ${mins}m${pace}`;
  }

  const rawNorm = structure.map((b) => {
    const n = normalizeBlock(b, vdot);
    if (!n) return null;
    const zone = resolveDanielsZone({
      target_zone: b.target_zone,
      text: [b.description, b.block_type, b.phase, b.target_pace, n.label].filter(Boolean).join(" "),
      pace: n.pace || b.target_pace,
      vdot,
    });
    return {
      ...n,
      description: String(b?.description ?? "").trim(),
      zone,
      target_zone: zone,
      kind: classifyPlanKind(b),
    };
  }).filter(Boolean);
  if (rawNorm.length === 0) return `Sesion\n- ${workout?.duration_min || 30}m`;

  const labeled = watchStepLabels && sessionHasIntervals(rawNorm);
  // Fusion de pasos adyacentes del mismo objetivo: solo con el flag ON.
  const norm = watchStepLabels
    ? mergeAdjacentNormalizedSteps(rawNorm, vdot)
    : rawNorm;

  // Separar warmup y cooldown del cuerpo principal
  let start = 0, end = norm.length;
  const head = [], tail = [];
  if (sectionOf(norm[0].label) === "Warmup") { head.push(norm[0]); start = 1; }
  if (end > start && sectionOf(norm[end - 1].label) === "Cooldown") {
    tail.push(norm[end - 1]); end--;
  }
  const body = norm.slice(start, end);

  const lines = [];
  if (head.length) {
    lines.push("", "Warmup", formatIcuStep(head[0], labeled, "warmup"));
  }

  for (const g of groupRepeats(body)) {
    if (g.type === "repeat") {
      lines.push("", `Main Set ${g.reps}x`);
      for (const s of g.steps) lines.push(formatIcuStep(s, labeled, null));
    } else {
      const title = labeled
        ? (isRecovery(g.step.label) || g.step.kind === "recovery" || g.step.kind === "rest"
          ? WATCH_RECOVERY_LABEL
          : watchWorkLabel(g.step))
        : (g.step.label || "Step");
      lines.push("", title, formatIcuStep(g.step, labeled, null));
    }
  }

  if (tail.length) {
    lines.push("", "Cooldown", formatIcuStep(tail[0], labeled, "cooldown"));
  }

  return lines.join("\n").trim();
}

/**
 * La marca con la que cada evento de intervals.icu queda atado a su fila de
 * `workouts`. Es la UNICA correspondencia entre las dos bases: el id que
 * devuelve intervals.icu al crear el evento no se guarda en ningun sitio, asi
 * que todo (reenviar, actualizar, borrar) se resuelve por esta convencion.
 */
export function intervalsExternalId(workoutId) {
  return `raf-${workoutId}`;
}

/**
 * Cuerpo para PUT /api/v1/athlete/{id}/events/bulk-delete, que acepta borrar
 * por `external_id` sin conocer el id del evento. De ahi que no haga falta
 * haberlo guardado nunca.
 *
 * @param {Array<number|string>} workoutIds - ids de la tabla workouts
 * @returns {Array<{external_id: string}>} lista sin repetidos ni vacios
 */
export function buildIntervalsDeletePayload(workoutIds) {
  const ids = [...new Set((workoutIds || []).map((v) => String(v ?? "").trim()).filter(Boolean))];
  return ids.map((id) => ({ external_id: intervalsExternalId(id) }));
}

/**
 * Construye el payload completo del evento para POST a
 * /api/v1/athlete/{id}/events/bulk?upsert=true
 *
 * external_id es lo que empareja el upsert: al reenviar el mismo workout se
 * actualiza su evento en vez de duplicarlo.
 */
export function buildIntervalsEvent(workout, vdot = 42.5, options = {}) {
  // uid = clave del calendario; external_id = id de sync externo (el que usa
  // el upsert del bulk). Ambos con el mismo valor evita duplicados al reenviar.
  const uid = intervalsExternalId(workout.id);
  return {
    category: "WORKOUT",
    start_date_local: `${workout.scheduled_date}T06:00:00`,
    type: "Run",
    name: workout.title || "Entrenamiento",
    uid,
    external_id: uid,
    description: toIntervalsText(workout, vdot, options),
  };
}

/**
 * ¿Es un entrenamiento de CARRERA?
 *
 * No se puede confiar en workout.type: las sesiones de gimnasio se
 * catalogan como 'recovery', igual que los trotes suaves. Y no existe
 * un tipo 'strength' en la base.
 *
 * Regla: si ningun bloque produce un ritmo valido, no es carrera.
 * Una sesion de pesas tiene target_pace descriptivo ("Sentadillas,
 * peso muerto, 3 series x 12") que no mapea a ninguna zona.
 *
 * Estructura vacia -> se asume carrera simple (solo hay duracion).
 */
export function isRunWorkout(workout, vdot = 42.5) {
  const structure = readStructure(workout);
  if (!Array.isArray(structure) || structure.length === 0) return true;

  const withPace = structure
    .map((b) => normalizeBlock(b, vdot))
    .filter((s) => s && s.pace);

  return withPace.length > 0;
}

/**
 * Cantidad legible de un paso normalizado (distancia o tiempo).
 */
export function formatDetailStepAmount(step) {
  if (!step) return "";
  if (step.distKm != null && Number.isFinite(Number(step.distKm))) {
    const km = Number(step.distKm);
    if (km > 0 && km < 1) return `${Math.round(km * 1000)} m`;
    if (km > 0) {
      const rounded = Math.round(km * 100) / 100;
      return `${rounded} km`;
    }
  }
  const secs = Number(step.secs);
  if (!Number.isFinite(secs) || secs <= 0) return "";
  if (secs < 60) return `${Math.round(secs)} s`;
  const wholeMin = Math.round(secs / 60);
  if (Math.abs(secs - wholeMin * 60) < 1) return `${wholeMin} min`;
  const mm = Math.floor(secs / 60);
  const ss = Math.round(secs % 60);
  return `${mm}:${String(ss).padStart(2, "0")}`;
}

/**
 * Desglose del workout para la UI del calendario (atleta).
 * Misma pipeline que toIntervalsText: expandRepeatBlocks → normalize → groupRepeats.
 *
 * @returns {{ hasStructure: boolean, groups: Array }}
 */
export function getWorkoutDetailGroups(workout, vdot = 42.5) {
  const structure = expandRepeatBlocks(readStructure(workout));
  if (!Array.isArray(structure) || structure.length === 0) {
    return { hasStructure: false, groups: [] };
  }

  const steps = [];
  for (const b of structure) {
    const n = normalizeBlock(b, vdot);
    if (!n) continue;
    const description = String(b?.description ?? "").trim();
    const zone = resolveDanielsZone({
      target_zone: b.target_zone,
      text: [description, b.block_type, b.phase, b.target_pace, n.label].filter(Boolean).join(" "),
      pace: n.pace || b.target_pace,
      vdot,
    });
    steps.push({
      ...n,
      targetHr: String(b?.target_hr ?? "").trim(),
      description,
      zone,
      target_zone: zone,
      kind: classifyPlanKind(b),
    });
  }
  if (!steps.length) return { hasStructure: false, groups: [] };
  return { hasStructure: true, groups: groupRepeats(mergeAdjacentNormalizedSteps(steps, vdot)) };
}

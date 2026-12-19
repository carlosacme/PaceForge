/**
 * Rutinas armadas de ejercicios en casa y su conversión a fila de workouts.
 *
 * Se guardan como las sesiones de fortalecimiento que ya existen en la app:
 * type "recovery" y bloques SIN ritmo (así isRunWorkout = false: no se envían
 * al reloj como carrera ni cuentan km). Cada bloque de ejercicio lleva
 * exercise_id, sets, reps/secs y rest_s para el modo guiado.
 */
import { EXERCISE_BY_ID } from "./catalog.js";

const it = (id, sets, amount, rest = 45) => ({ id, sets, amount, rest });

export const ROUTINES = [
  {
    id: "fuerza_corredores", name: "Fuerza para corredores", level: 2, warmup: 5, cooldown: 5,
    blurb: "Piernas y cadera para correr más eficiente y prevenir lesiones.",
    items: [it("squat", 3, 12), it("reverse_lunge", 3, 10), it("bulgarian", 3, 8, 60), it("single_bridge", 3, 10), it("single_calf", 3, 15), it("sl_deadlift", 2, 10), it("plank", 3, 40)],
  },
  {
    id: "fuerza_principiante", name: "Fuerza para empezar", level: 1, warmup: 5, cooldown: 3,
    blurb: "Lo básico, 20 minutos, sin equipo.",
    items: [it("squat", 2, 10), it("glute_bridge", 2, 12), it("reverse_lunge", 2, 8), it("plank", 2, 20), it("single_calf", 2, 12), it("bird_dog", 2, 8)],
  },
  {
    id: "core_15", name: "Core 15'", level: 1, warmup: 2, cooldown: 1,
    blurb: "Abdomen y zona media para mantener la postura al final de la carrera.",
    items: [it("plank", 3, 30, 30), it("side_plank", 2, 25, 30), it("dead_bug", 3, 10, 30), it("bird_dog", 3, 10, 30), it("mountain_climber", 3, 30, 30)],
  },
  {
    id: "pliometria_basica", name: "Pliometría básica", level: 2, warmup: 8, cooldown: 3,
    blurb: "Saltos para ganar reactividad y economía. Siempre después de calentar y con piernas frescas.",
    items: [it("high_knees", 2, 20, 40), it("pogo", 3, 20, 60), it("squat_jump", 3, 8, 75), it("split_jump", 3, 6, 90), it("high_knees", 2, 20, 60)],
  },
  {
    id: "gluteo_cadera", name: "Glúteo y cadera (prevención)", level: 1, warmup: 3, cooldown: 2,
    blurb: "Glúteo medio y estabilidad: rodilla y cintilla iliotibial contentas.",
    items: [it("clamshell", 3, 15, 30), it("glute_bridge", 3, 15, 30), it("single_bridge", 2, 10, 30), it("wall_sit", 3, 30, 45), it("step_up", 3, 10, 45)],
  },
  {
    id: "movilidad_10", name: "Movilidad post-rodaje 10'", level: 1, warmup: 0, cooldown: 0,
    blurb: "Para después de correr: cadera, tobillos y espalda.",
    items: [it("leg_swing", 2, 15, 10), it("hip_flexor", 2, 30, 10), it("ankle_wall", 2, 10, 10), it("cat_cow", 2, 10, 10), it("pigeon", 2, 30, 10)],
  },
];

export const ROUTINE_BY_ID = Object.fromEntries(ROUTINES.map((r) => [r.id, r]));

/** Segundos de trabajo por serie (reps a ~3 s cada una). */
export function workSeconds(exercise, amount) {
  const base = exercise.unit === "secs" ? amount : amount * 3;
  return exercise.perSide ? base * 2 : base;
}

export function routineMinutes(routine) {
  let s = (routine.warmup + routine.cooldown) * 60;
  for (const i of routine.items) {
    const e = EXERCISE_BY_ID[i.id];
    if (!e) continue;
    s += i.sets * workSeconds(e, i.amount) + (i.sets - 1) * i.rest + 20;
  }
  return Math.max(5, Math.round(s / 60));
}

export function amountText(exercise, amount) {
  const side = exercise.perSide ? (exercise.category === "core" ? " por lado" : " por pierna") : "";
  return exercise.unit === "secs" ? `${amount} s${side}` : `${amount} reps${side}`;
}

/** Bloques de estructura (sin ritmo) para la fila de workouts. */
export function routineStructure(routine) {
  const blocks = [];
  if (routine.warmup) {
    blocks.push({ phase: "Calentamiento", block_type: "Calentamiento", description: "Movilidad articular y activación (trote en el sitio, balanceos)", duration_min: String(routine.warmup), duration: String(routine.warmup), routine_id: routine.id });
  }
  for (const i of routine.items) {
    const e = EXERCISE_BY_ID[i.id];
    if (!e) continue;
    const mins = Math.max(1, Math.round((i.sets * workSeconds(e, i.amount) + (i.sets - 1) * i.rest) / 60));
    blocks.push({
      phase: "Intervalo",
      block_type: "Intervalo",
      description: `${e.name} — ${i.sets} series de ${amountText(e, i.amount)} (descanso ${i.rest} s)`,
      duration_min: String(mins),
      duration: String(mins),
      exercise_id: e.id,
      sets: i.sets,
      amount: i.amount,
      unit: e.unit,
      rest_s: i.rest,
      routine_id: routine.id,
    });
  }
  if (routine.cooldown) {
    blocks.push({ phase: "Enfriamiento", block_type: "Enfriamiento", description: "Estiramiento suave", duration_min: String(routine.cooldown), duration: String(routine.cooldown), routine_id: routine.id });
  }
  return blocks;
}

export function routineWorkoutRow({ routine, athleteId, coachId, date }) {
  return {
    athlete_id: athleteId,
    coach_id: coachId,
    scheduled_date: date,
    type: "recovery",
    title: routine.name,
    description: `${routine.blurb} Ábrela en la app para hacerla en modo guiado.`,
    duration_min: routineMinutes(routine),
    total_km: 0,
    structure: routineStructure(routine),
    done: false,
  };
}

/** ¿Esta fila es una rutina guiada? Devuelve los pasos para el reproductor o null. */
export function guidedStepsFromWorkout(workout) {
  const st = Array.isArray(workout?.structure) ? workout.structure : (() => {
    try { return JSON.parse(workout?.structure || "[]"); } catch { return []; }
  })();
  const exBlocks = st.filter((b) => b && b.exercise_id && EXERCISE_BY_ID[b.exercise_id]);
  if (!exBlocks.length) return null;
  const warm = st.find((b) => b && /calentamiento/i.test(b.block_type || ""));
  return {
    warmupMin: warm ? Number(warm.duration_min) || 0 : 0,
    items: exBlocks.map((b) => ({ id: b.exercise_id, sets: Number(b.sets) || 1, amount: Number(b.amount) || 10, rest: Number(b.rest_s) || 30 })),
  };
}

/**
 * Secuencia de pasos del modo guiado: trabajo y descanso intercalados.
 * Los ejercicios por pierna/lado se dividen en dos pasos.
 */
export function playerSteps({ items, warmupMin = 0 }) {
  const steps = [];
  if (warmupMin > 0) steps.push({ kind: "warmup", seconds: warmupMin * 60, label: "Calentamiento" });
  items.forEach((i, idx) => {
    const e = EXERCISE_BY_ID[i.id];
    if (!e) return;
    const sides = e.perSide ? [e.category === "core" ? "lado derecho" : "pierna derecha", e.category === "core" ? "lado izquierdo" : "pierna izquierda"] : [null];
    for (let s = 1; s <= i.sets; s += 1) {
      for (const side of sides) {
        steps.push({
          kind: "work",
          exercise: e,
          set: s,
          sets: i.sets,
          side,
          unit: e.unit,
          amount: i.amount,
          seconds: e.unit === "secs" ? i.amount : null,
        });
      }
      const lastOfAll = idx === items.length - 1 && s === i.sets;
      if (!lastOfAll) steps.push({ kind: "rest", seconds: s === i.sets ? Math.max(i.rest, 30) : i.rest, label: "Descanso" });
    }
  });
  return steps;
}

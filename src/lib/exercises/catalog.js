/**
 * Ejercicios en casa para corredores (sin equipo o con un escalón/pared).
 * unit: "reps" (repeticiones) o "secs" (segundos). perSide: por pierna/lado.
 * poses: [A, B] de poses.js (si A === B el ejercicio es estático).
 */
export const CATEGORIES = [
  { id: "plyo", label: "Pliometría", emoji: "⚡" },
  { id: "legs", label: "Fuerza de piernas", emoji: "🦵" },
  { id: "core", label: "Core y abdomen", emoji: "🧱" },
  { id: "hips", label: "Glúteo y cadera", emoji: "🍑" },
  { id: "mobility", label: "Movilidad", emoji: "🧘" },
];

const ex = (id, name, category, level, unit, poses, cues, mistakes, extra = {}) => ({ id, name, category, level, unit, poses, cues, mistakes, ...extra });

export const EXERCISES = [
  // Pliometría
  ex("pogo", "Saltos de tobillo (pogo)", "plyo", 1, "reps", ["stand", "pogoAir"],
    ["Rodillas casi rectas: el rebote sale del tobillo", "Contacto corto y elástico, sobre la parte delantera del pie", "Brazos relajados"],
    ["Doblar mucho las rodillas", "Caer con el talón"]),
  ex("squat_jump", "Sentadilla con salto", "plyo", 2, "reps", ["squat", "jump"],
    ["Baja controlado y salta explosivo", "Aterriza suave con rodillas alineadas con los pies", "Pausa de 1 s entre saltos si pierdes la técnica"],
    ["Rodillas hacia adentro al caer", "Aterrizar rígido y ruidoso"]),
  ex("split_jump", "Zancada con salto", "plyo", 3, "reps", ["lunge", "splitAir"],
    ["Cambia de pierna en el aire", "Tronco recto, mirada al frente", "Aterriza con la rodilla de adelante sobre el pie"],
    ["Rodilla de atrás golpeando el piso", "Pasos muy cortos"], { perSide: true }),
  ex("high_knees", "Skipping alto", "plyo", 1, "secs", ["kneeHigh", "kneeHigh2"],
    ["Rodilla a la altura de la cadera", "Brazos activos como al correr", "Apoyos rápidos y cortos"],
    ["Echarse hacia atrás", "Apoyar todo el pie con fuerza"]),

  // Fuerza de piernas
  ex("squat", "Sentadilla", "legs", 1, "reps", ["stand", "squat"],
    ["Cadera atrás como para sentarte", "Peso en todo el pie, talones apoyados", "Pecho arriba"],
    ["Rodillas hacia adentro", "Levantar los talones"]),
  ex("reverse_lunge", "Zancada hacia atrás", "legs", 1, "reps", ["stand", "lunge"],
    ["Paso largo hacia atrás", "Baja hasta que la rodilla de atrás casi toque el piso", "Empuja con el talón de adelante para subir"],
    ["Rodilla de adelante pasando mucho la punta del pie", "Inclinarse hacia adelante"], { perSide: true }),
  ex("bulgarian", "Sentadilla búlgara", "legs", 2, "reps", ["stand", "lunge"],
    ["Pie de atrás apoyado en una silla o escalón", "Baja vertical, tronco un poco inclinado", "Sube empujando con la pierna de adelante"],
    ["Pie de adelante muy cerca de la silla", "Rebotar abajo"], { perSide: true }),
  ex("single_calf", "Elevación de talones a una pierna", "legs", 1, "reps", ["stand", "calfUp"],
    ["Sube lo más alto posible y baja lento (3 s)", "Apóyate en una pared solo para el equilibrio", "Ideal en el borde de un escalón"],
    ["Hacerlo rápido y corto", "Doblar la rodilla"], { perSide: true }),
  ex("sl_deadlift", "Peso muerto a una pierna", "legs", 2, "reps", ["sldlA", "sldlB"],
    ["Bisagra de cadera: el tronco baja y la pierna libre sube atrás", "Espalda recta, rodilla de apoyo un poco flexionada", "Cadera paralela al piso"],
    ["Girar la cadera hacia afuera", "Redondear la espalda"], { perSide: true }),
  ex("step_up", "Subida al escalón", "legs", 1, "reps", ["stepA", "stepB"],
    ["Pie completo sobre el escalón", "Sube empujando con la pierna de arriba, no impulses con la de abajo", "Baja controlado"],
    ["Rodilla hacia adentro", "Escalón demasiado alto"], { perSide: true }),
  ex("wall_sit", "Sentadilla isométrica en pared", "legs", 1, "secs", ["wallSit", "wallSit"],
    ["Espalda pegada a la pared", "Rodillas a 90°, sobre los tobillos", "Respira normal"],
    ["Rodillas más adelante que los pies", "Apoyar las manos en los muslos"]),

  // Glúteo y cadera
  ex("glute_bridge", "Puente de glúteo", "hips", 1, "reps", ["bridgeDown", "bridgeUp"],
    ["Aprieta glúteos al subir", "Rodillas, cadera y hombros en línea arriba", "Pausa de 1 s arriba"],
    ["Arquear la zona lumbar", "Empujar con la espalda"]),
  ex("single_bridge", "Puente a una pierna", "hips", 2, "reps", ["bridgeDown", "bridge1Up"],
    ["La cadera no se inclina hacia el lado libre", "Empuja con el talón", "Baja lento"],
    ["Cadera caída hacia un lado"], { perSide: true }),
  ex("clamshell", "Almeja", "hips", 1, "reps", ["clamA", "clamB"],
    ["De lado, rodillas dobladas y pies juntos", "Abre la rodilla de arriba sin mover la cadera", "Con banda elástica es más difícil"],
    ["Rotar el tronco hacia atrás"], { perSide: true }),

  // Core
  ex("plank", "Plancha frontal", "core", 1, "secs", ["plank", "plank"],
    ["Codos bajo los hombros", "Cuerpo en línea recta de cabeza a talones", "Aprieta abdomen y glúteos"],
    ["Cadera caída o muy alta", "Aguantar la respiración"]),
  ex("side_plank", "Plancha lateral", "core", 2, "secs", ["sidePlankA", "sidePlankB"],
    ["Codo bajo el hombro", "Cadera arriba, cuerpo en línea", "Versión fácil: rodillas apoyadas"],
    ["Cadera hundida", "Rotar el pecho hacia el piso"], { perSide: true }),
  ex("dead_bug", "Dead bug", "core", 1, "reps", ["deadBugA", "deadBugB"],
    ["Zona lumbar pegada al piso todo el tiempo", "Extiende brazo y pierna contrarios lento", "Exhala al extender"],
    ["Despegar la espalda baja", "Hacerlo rápido"]),
  ex("bird_dog", "Bird dog", "core", 1, "reps", ["quad", "birdDog"],
    ["A cuatro apoyos, extiende brazo y pierna contrarios", "Cadera quieta, sin rotar", "Pausa de 2 s extendido"],
    ["Arquear la espalda", "Levantar la pierna demasiado"]),
  ex("mountain_climber", "Escaladores", "core", 2, "secs", ["climberA", "climberB"],
    ["Manos bajo los hombros", "Lleva la rodilla al pecho alternando", "Cadera baja y estable"],
    ["Cadera muy alta", "Rebotar los hombros"]),

  // Movilidad
  ex("leg_swing", "Balanceo de pierna", "mobility", 1, "reps", ["swingF", "swingB"],
    ["Apóyate en una pared", "Balanceo amplio y relajado adelante-atrás", "Tronco quieto"],
    ["Forzar el rango"], { perSide: true }),
  ex("hip_flexor", "Estiramiento de flexor de cadera", "mobility", 1, "secs", ["hipFlexor", "hipFlexor"],
    ["Rodilla de atrás en el piso", "Mete la pelvis y empuja la cadera adelante", "Siente el estiramiento al frente del muslo de atrás"],
    ["Arquear la espalda baja"], { perSide: true }),
  ex("ankle_wall", "Tobillo a la pared", "mobility", 1, "reps", ["ankleWall", "lunge"],
    ["Pie a un palmo de la pared", "Lleva la rodilla a tocar la pared sin levantar el talón", "Ve alejando el pie poco a poco"],
    ["Levantar el talón", "Rodilla hacia adentro"], { perSide: true }),
  ex("cat_cow", "Gato-vaca", "mobility", 1, "reps", ["cat", "cow"],
    ["A cuatro apoyos", "Redondea la espalda (gato) y luego arquéala suave (vaca)", "Movimiento lento con la respiración"],
    ["Hacerlo rápido"]),
  ex("pigeon", "Paloma (glúteo)", "mobility", 2, "secs", ["pigeon", "pigeon"],
    ["Pierna de adelante doblada, la de atrás extendida", "Cadera cuadrada al frente", "Inclina el tronco para más estiramiento"],
    ["Cargar la rodilla si molesta: hazlo en el piso boca arriba (figura 4)"], { perSide: true }),
];

export const EXERCISE_BY_ID = Object.fromEntries(EXERCISES.map((e) => [e.id, e]));
export const LEVELS = { 1: "Principiante", 2: "Intermedio", 3: "Avanzado" };

/**
 * Recorrido de bienvenida: solo para cuentas nuevas (creadas hace ≤ 14 días)
 * y una sola vez por usuario y rol en este dispositivo.
 */
export const WELCOME_MAX_AGE_DAYS = 14;

export const WELCOME_STEPS = {
  coach: [
    { icon: "users", title: "Invita a tus atletas", text: "Comparte tu código o enlace de invitación. Cuando se unan, aparecen en Atletas con su calendario, chat y progreso." },
    { icon: "target", title: "Arma el plan en minutos", text: "En el perfil de cada atleta usa «Generar plan» para una carrera objetivo, o asigna entrenos de tu Biblioteca. Los ritmos se ajustan a su VDOT." },
    { icon: "watch", title: "Directo a su reloj", text: "Con intervals.icu conectado, los entrenos llegan a Garmin o COROS. En cada entreno ves si ya está en el reloj o hay que reenviarlo." },
    { icon: "dashboard", title: "Tu panel te avisa", text: "«Requiere tu atención» junta chats sin leer, entrenos sin registrar, atletas cansados y lo que falta enviar al reloj." },
  ],
  athlete: [
    { icon: "calendar", title: "Tu plan, día a día", text: "En Inicio ves el entreno de hoy con sus pasos y ritmos. La noche anterior te avisamos de las sesiones clave." },
    { icon: "watch", title: "Conecta tu reloj", text: "Vincula intervals.icu en tu perfil: los entrenos llegan a tu Garmin o COROS y lo que corres se registra solo." },
    { icon: "chat", title: "Habla con tu coach", text: "Después de entrenar cuéntale cómo te sentiste (RPE) o escríbele por el chat. Él ve tu cumplimiento serie por serie." },
    { icon: "trophy", title: "Suma logros", text: "Constancia, kilómetros y madrugadas te dan insignias. Cada domingo recibes el resumen de tu semana." },
  ],
};

export function welcomeKey(role, userId) {
  return `raf_welcome_done_${role}_${userId}`;
}

export function shouldShowWelcome({ role, userId, createdAt, now = Date.now(), storage = globalThis.localStorage }) {
  if (!WELCOME_STEPS[role] || !userId) return false;
  const t = Date.parse(createdAt);
  if (!Number.isFinite(t) || now - t > WELCOME_MAX_AGE_DAYS * 86400000) return false;
  try {
    return storage?.getItem(welcomeKey(role, userId)) !== "1";
  } catch {
    return false;
  }
}

export function markWelcomeDone(role, userId, storage = globalThis.localStorage) {
  try {
    storage?.setItem(welcomeKey(role, userId), "1");
  } catch {
    /* ignore */
  }
}

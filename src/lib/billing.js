/**
 * Cuota mensual del atleta (cobro del coach, fuera de la app). Puro.
 *
 * Cada mes tiene un período "YYYY-MM" que vence el día due_day. Estados:
 *   paid      pagado el período del mes
 *   upcoming  falta más de remind_days para el vencimiento
 *   due_soon  dentro de la ventana de aviso (hasta el día del vencimiento)
 *   overdue   vencido y sin pago (también si quedó debiendo el mes anterior)
 */

const pad = (n) => String(n).padStart(2, "0");
export const periodOf = (ymd) => String(ymd).slice(0, 7);
export function prevPeriod(period) {
  const [y, m] = period.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
}
export const dueYmd = (period, dueDay) => `${period}-${pad(Math.min(28, Math.max(1, Number(dueDay) || 1)))}`;
const daysBetween = (a, b) => Math.round((Date.UTC(...b.split("-").map((v, i) => (i === 1 ? v - 1 : +v))) - Date.UTC(...a.split("-").map((v, i) => (i === 1 ? v - 1 : +v)))) / 86400000);

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const periodLabel = (period) => MONTHS[Number(period.slice(5, 7)) - 1] || period;

export function fmtMoney(amount, currency = "COP") {
  const n = Number(amount) || 0;
  try {
    return new Intl.NumberFormat("es-CO", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  } catch {
    return `${currency} ${n}`;
  }
}

/**
 * @param {{amount, currency, due_day, remind_days, active}} billing
 * @param {Array<{period}>} payments
 * @param {string} todayYmd
 */
export function billingStatus(billing, payments, todayYmd) {
  if (!billing || billing.active === false) return null;
  const paidSet = new Set((payments || []).map((p) => p.period));
  const period = periodOf(todayYmd);
  const due = dueYmd(period, billing.due_day);
  const remind = Number(billing.remind_days ?? 3);
  const prev = prevPeriod(period);
  const prevDue = dueYmd(prev, billing.due_day);
  // Debe el mes anterior (y ya había empezado a cobrarse): manda.
  const owesPrev = !paidSet.has(prev) && billing.since_period && prev >= billing.since_period;
  if (owesPrev) {
    return { state: "overdue", period: prev, due: prevDue, daysLate: daysBetween(prevDue, todayYmd), label: periodLabel(prev) };
  }
  if (paidSet.has(period)) return { state: "paid", period, due, label: periodLabel(period) };
  if (billing.since_period && period < billing.since_period) return { state: "upcoming", period, due, label: periodLabel(period), daysLeft: daysBetween(todayYmd, due) };
  const left = daysBetween(todayYmd, due);
  if (left < 0) return { state: "overdue", period, due, daysLate: -left, label: periodLabel(period) };
  if (left <= remind) return { state: "due_soon", period, due, daysLeft: left, label: periodLabel(period) };
  return { state: "upcoming", period, due, daysLeft: left, label: periodLabel(period) };
}

/** Texto del recordatorio al atleta (push). null si hoy no toca avisar. */
export function athleteReminder(status, billing) {
  if (!status) return null;
  const money = fmtMoney(billing.amount, billing.currency);
  if (status.state === "due_soon") {
    return status.daysLeft === 0
      ? { title: "Hoy vence tu cuota", body: `La cuota de ${status.label} (${money}) vence hoy. Si ya pagaste, avísale a tu coach.` }
      : { title: "Se acerca tu cuota", body: `La cuota de ${status.label} (${money}) vence en ${status.daysLeft} ${status.daysLeft === 1 ? "día" : "días"}.` };
  }
  // Vencida: un aviso a los 3 y a los 7 días, no todos los días.
  if (status.state === "overdue" && (status.daysLate === 3 || status.daysLate === 7)) {
    return { title: "Cuota pendiente", body: `La cuota de ${status.label} (${money}) venció hace ${status.daysLate} días. Si ya pagaste, avísale a tu coach.` };
  }
  return null;
}

/** ¿Toca push hoy? due_soon solo el primer día de la ventana y el día del vencimiento. */
export function shouldPushToday(status, billing) {
  if (!status) return false;
  if (status.state === "due_soon") return status.daysLeft === Number(billing.remind_days ?? 3) || status.daysLeft === 0;
  return athleteReminder(status, billing) != null;
}

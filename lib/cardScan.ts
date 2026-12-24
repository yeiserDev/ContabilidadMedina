// Capturas de la app del banco → deuda y movimientos de la tarjeta.
// Scotiabank no envía correos por los consumos: la captura es la forma de traerlos.
// Aquí solo se valida lo que leyó el modelo, sin red (se prueba en tests/card-scan.test.cjs).
import { isValidDate } from "./cardEmails";

export interface ScanMoney { PEN: number; USD: number }
export interface ScanMovement {
  kind: "consumo" | "pago" | "abono";
  date: string;
  merchant: string;
  amount: number;
  currency: "PEN" | "USD";
  pending: boolean;
}
export interface CardScan {
  /** false: la captura es de otro producto (cuenta, débito). */
  isCard: boolean;
  last4: string | null;
  debt: ScanMoney | null;
  month: ScanMoney | null;
  available: { amount: number; currency: "PEN" | "USD" } | null;
  movements: ScanMovement[];
  /** Filas que se ven pero no se pudieron leer completas. */
  unread: number;
}

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DAY = 86_400_000;
const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const shift = (day: string, n: number) => new Date(Date.parse(day + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);

/**
 * La fecha tal como se ve en la app: "Hoy", "Ayer", "23 dic.", "Mié 23 de diciembre",
 * "23/12/2026", "23/12" o "2026-12-23". Sin año es la más reciente que ya pasó.
 */
export function screenDate(text: unknown, today: string): string | null {
  if (typeof text !== "string") return null;
  const t = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  if (/\bhoy\b/.test(t)) return today;
  if (/\b(ayer)\b/.test(t)) return shift(today, -1);
  let y = 0, m = 0, d = 0;
  let r = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/.exec(t);
  if (r) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = /\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?\b/.exec(t))) {
    [d, m, y] = [Number(r[1]), Number(r[2]), r[3] ? Number(r[3]) : 0];
  } else if ((r = /\b(\d{1,2})[\s-]*(?:de\s+)?([a-z]{3})[a-z]*\.?,?[\s-]*(?:del?\s+)?(20\d{2}|\d{2}(?![:\d]))?/.exec(t))) {
    [d, m, y] = [Number(r[1]), MONTHS.indexOf(r[2] === "set" ? "sep" : r[2]) + 1, r[3] ? Number(r[3]) : 0];
  } else return null;
  if (y && y < 100) y += 2000;
  const withYear = !!y;
  if (!withYear) {
    y = Number(today.slice(0, 4));
    if (iso(y, m, d) > today) y -= 1;
  }
  const date = iso(y, m, d);
  return isValidDate(date) && date <= today ? date : null;
}

const amountOf = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e7 ? Math.round(Math.abs(v) * 100) / 100 : null;

function pair(pen: unknown, usd: unknown): ScanMoney | null {
  const PEN = amountOf(pen), USD = amountOf(usd);
  return PEN === null && USD === null ? null : { PEN: PEN ?? 0, USD: USD ?? 0 };
}

export function normalizeCardScan(raw: unknown, today: string): CardScan {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rows = Array.isArray(r.movements) ? r.movements.slice(0, 80) : [];
  const movements: ScanMovement[] = [];
  let unread = 0;
  for (const item of rows) {
    const m = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const amount = amountOf(m.amount);
    const date = screenDate(m.date, today);
    const kind = m.kind === "pago" || m.kind === "abono" || m.kind === "consumo" ? m.kind : null;
    const currency = m.currency === "USD" || m.currency === "PEN" ? m.currency : null;
    // Sin monto, fecha, moneda o tipo no se inventa nada: se avisa que quedó sin leer.
    if (!amount || !date || !kind || !currency) { unread++; continue; }
    const merchant = typeof m.merchant === "string" ? m.merchant.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    movements.push({
      kind, date, amount, currency,
      merchant: kind === "pago" ? "Pago a la tarjeta" : merchant || "Movimiento con tarjeta",
      pending: m.pending === true,
    });
  }
  const available = amountOf(r.available);
  return {
    isCard: r.product !== "other",
    last4: typeof r.last4 === "string" && /^\d{4}$/.test(r.last4) ? r.last4 : null,
    debt: pair(r.debtPen, r.debtUsd),
    month: pair(r.monthPen, r.monthUsd),
    available: available !== null && (r.availableCurrency === "USD" || r.availableCurrency === "PEN")
      ? { amount: available, currency: r.availableCurrency } : null,
    movements, unread,
  };
}

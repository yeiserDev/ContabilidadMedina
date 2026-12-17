import { createHash, timingSafeEqual } from "node:crypto";

const UNCLASSIFIED = "Por clasificar";
const DEFAULT_CATEGORIES = ["Devolución Dinero Prestado", "Gastos Diarios", "Petróleo Eduardo", "Viático Eduardo"];
const limaDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", dateStyle: "short" });

export const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export function readApplePayKey(authorization: string | null) {
  const match = authorization?.match(/^Bearer (cm_ap1\.([a-f0-9]{64})\.[\w-]{43})$/);
  return match ? { account: match[2], hash: digest(match[1]) } : null;
}

export function matchesApplePayKey(stored: unknown, expected: string) {
  return typeof stored === "string" && /^[a-f0-9]{64}$/.test(stored)
    && timingSafeEqual(Buffer.from(stored, "hex"), Buffer.from(expected, "hex"));
}

export function applePayReply(body: { error?: string; message?: string; [key: string]: unknown }, status = 200) {
  // El atajo muestra "message" en una notificación: en los errores es el mismo texto.
  const reply = body.error && !body.message ? { ...body, message: body.error } : body;
  return Response.json(reply, { status, headers: { "Cache-Control": "no-store" } });
}

/** Texto corto para la notificación del iPhone. */
export function applePaySavedMessage(amount: number, description: string, duplicate = false) {
  const what = `S/ ${amount.toFixed(2)}${description ? ` · ${description.slice(0, 40)}` : ""}`;
  return duplicate ? `Ya estaba guardado: ${what}` : `Guardado en Conta Medina: ${what}`;
}

function readAmount(value: unknown) {
  if (typeof value === "number") {
    const cents = Math.round(value * 100);
    return Math.abs(cents / 100 - value) < 1e-7 ? cents / 100 : NaN;
  }
  if (typeof value !== "string") return NaN;
  // Wallet escribe el importe según el idioma y la región del iPhone:
  // "S/ 2.50", "S/2.50", "S/. 2.50", "PEN 2.50", "2.50 PEN", "2,50", con espacios especiales.
  const text = value.normalize("NFKC").replace(/[\u00a0\u202f]/g, " ").trim();
  if (/US\$|USD|\$|€|EUR/i.test(text) || /-/.test(text)) return NaN;
  const amount = text.replace(/^(?:PEN|S\/\.?)\s*/i, "").replace(/\s*(?:PEN|S\/\.?|soles?)$/i, "").trim();
  if (/^\d+(?:[.,]\d{1,2})?$/.test(amount)) return Number(amount.replace(",", "."));
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(amount)) return Number(amount.replaceAll(",", ""));
  if (/^\d{1,3}(?:[. ]\d{3})+,\d{1,2}$/.test(amount)) return Number(amount.replace(/[. ]/g, "").replace(",", "."));
  return NaN;
}

/**
 * Hora del pago. Acepta variantes de ISO 8601 que puede producir Atajos (sin
 * segundos, zona "-0500", espacio en vez de "T"). Si no llega o no se entiende,
 * usa la hora del servidor: la automatización se ejecuta justo al pagar.
 */
function readTimestamp(value: unknown, now: number) {
  if (typeof value !== "string" || !value.trim()) return now;
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(?:\.\d{1,3})?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(value.trim());
  if (!m) return now;
  const zone = !m[4] ? "-05:00" : m[4].toUpperCase() === "Z" ? "Z" : m[4].replace(/^([+-]\d{2}):?(\d{2})$/, "$1:$2");
  const time = Date.parse(`${m[1]}T${m[2]}:${m[3] ?? "00"}${zone}`);
  return Number.isFinite(time) ? time : now;
}

export type ApplePayRejection = { reason: string };

export function parseApplePayPayment(body: unknown, now = Date.now()) {
  return readApplePayPayment(body, now).payment;
}

export function readApplePayPayment(body: unknown, now = Date.now()):
  { payment: { amount: number; description: string; timestamp: number } | null; reason?: string } {
  if (!body || typeof body !== "object") return { payment: null, reason: "cuerpo vacío o no es JSON" };
  const { amount: rawAmount, currency, merchant, occurredAt } = body as Record<string, unknown>;
  const cur = typeof currency === "string" ? currency.trim().toUpperCase() : "";
  if (cur && !["PEN", "S/", "S/.", "SOLES", "SOL"].includes(cur)) return { payment: null, reason: "moneda distinta de soles" };
  const amount = readAmount(rawAmount);
  if (!(amount > 0 && amount < 1e9)) return { payment: null, reason: `importe no válido (${typeof rawAmount})` };
  const description = typeof merchant === "string"
    ? merchant.replace(/[<>\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160)
    : "";
  const timestamp = readTimestamp(occurredAt, now);
  if (timestamp < now - 7 * 86400000 || timestamp > now + 300000) return { payment: null, reason: "fecha fuera de rango" };
  return { payment: { amount, description, timestamp } };
}

type Expense = {
  id: string;
  date: string;
  amount: number;
  category: string;
  description?: string;
  applePayMerchant?: string;
};
type Ledger = {
  categories?: string[];
  expenses?: Expense[];
  applePayKeys?: Record<string, string>;
  applePayReceipts?: Record<string, number>;
};

const normalizeMerchant = (name: string) => name.normalize("NFKC").trim().toLocaleLowerCase("es-PE");

export function applyApplePayPayment(
  ledger: Ledger,
  key: NonNullable<ReturnType<typeof readApplePayKey>>,
  payment: NonNullable<ReturnType<typeof parseApplePayPayment>>,
) {
  if (!matchesApplePayKey(ledger.applePayKeys?.[key.account], key.hash)) return null;
  const { amount, description, timestamp } = payment;
  const merchant = normalizeMerchant(description);
  const id = `ap_${digest(JSON.stringify([key.account, timestamp, amount, merchant])).slice(0, 32)}`;
  const expenses = Array.isArray(ledger.expenses) ? ledger.expenses : [];
  if (ledger.applePayReceipts?.[id] || expenses.some(expense => expense.id === id)) {
    return { id, data: null };
  }
  const categories = Array.isArray(ledger.categories) ? ledger.categories : DEFAULT_CATEGORIES;
  const previous = expenses.reduce<Expense | undefined>((latest, expense) => {
    const name = expense.applePayMerchant || expense.description;
    if (!merchant || !name || normalizeMerchant(name) !== merchant || expense.category === UNCLASSIFIED
      || !categories.includes(expense.category) || (latest && latest.date > expense.date)) return latest;
    return expense;
  }, undefined);
  const category = previous?.category ?? UNCLASSIFIED;
  const expense = {
    id, date: limaDate.format(timestamp), category, description: description || "Apple Pay", amount,
    wallet: "applepay", source: "apple-pay", applePayMerchant: merchant,
  };
  const cutoff = Date.now() - 8 * 86400000;
  const receipts = Object.fromEntries(Object.entries(ledger.applePayReceipts ?? {}).filter(([, time]) => time >= cutoff));
  return {
    id,
    data: {
      ...ledger,
      expenses: [...expenses, expense],
      categories: categories.includes(category) ? categories : [...categories, category],
      applePayReceipts: { ...receipts, [id]: timestamp },
      lastUpdated: new Date().toISOString(),
    },
  };
}

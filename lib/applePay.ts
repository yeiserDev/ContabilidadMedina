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

export function applePayReply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function readAmount(value: unknown) {
  if (typeof value === "number") {
    const cents = Math.round(value * 100);
    return Math.abs(cents / 100 - value) < 1e-7 ? cents / 100 : NaN;
  }
  if (typeof value !== "string") return NaN;
  const amount = value.trim().replace(/^(?:PEN|S\/)\s*/i, "").replace(/\s+PEN$/i, "").trim();
  if (/^\d+(?:[.,]\d{1,2})?$/.test(amount)) return Number(amount.replace(",", "."));
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(amount)) return Number(amount.replaceAll(",", ""));
  if (/^\d{1,3}(?:[.\u00a0\u202f ]\d{3})+,\d{1,2}$/.test(amount)) return Number(amount.replace(/[.\s]/g, "").replace(",", "."));
  return NaN;
}

export function parseApplePayPayment(body: unknown) {
  if (!body || typeof body !== "object") return null;
  const { amount: rawAmount, currency, merchant, occurredAt } = body as Record<string, unknown>;
  if (currency !== "PEN" || typeof occurredAt !== "string") return null;
  const amount = readAmount(rawAmount);
  const description = typeof merchant === "string"
    ? merchant.replace(/[<>\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160)
    : "";
  const timestamp = Date.parse(occurredAt);
  if (!(amount > 0 && amount < 1e9) || !Number.isFinite(timestamp)
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(occurredAt)
    || timestamp < Date.now() - 7 * 86400000 || timestamp > Date.now() + 300000) return null;
  const day = occurredAt.slice(0, 10);
  const midnight = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(+midnight) || midnight.toISOString().slice(0, 10) !== day) return null;
  return { amount, description, timestamp };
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

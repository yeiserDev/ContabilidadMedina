import { digest } from "./applePay";
import { isValidDate } from "./cardEmails";
import type { SharedYapePayment } from "./yapeExpenses";

const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const outgoing = /\b(?:yapeaste|enviaste\s+(?:(?:un|tu)\s+)?yapeo|(?:yapeo|pago)\s+enviad[oa])\b/i;
const incoming = /\b(?:te\s+yapearon|recibiste\s+(?:(?:un|tu)\s+)?yapeo|(?:yapeo|pago)\s+recibid[oa])\b/i;
const amountPrefix = /^[s5]\s*\/\.?\s*(\d{1,3}(?:[ \t]*[.,][ \t]*\d{1,2})?)(?=\s|$)/i;

export function yapeShortcutReply(message: string, status = 200) {
  return Response.json({ message }, { status, headers: { "Cache-Control": "no-store" } });
}

export function readYapeShortcutKey(authorization: string | null) {
  const match = authorization?.match(/^Bearer (cm_yp1\.([a-f0-9]{64})\.[\w-]{43})$/);
  return match ? { account: match[2], hash: digest(match[1]) } : null;
}

function normalized(value: unknown) {
  return typeof value === "string" ? value.normalize("NFKC").trim() : "";
}

type ReceiptRead = { payment: SharedYapePayment } | { error: string };

export function parseYapeShortcutReceipt(value: unknown): ReceiptRead {
  if (!value || typeof value !== "object") return { error: "Comparte la constancia original desde Yape." };
  const fields = value as Record<string, unknown>;
  const header = normalized(fields.header);
  const fromUpdatedShortcut = Object.hasOwn(fields, "direction");
  const direction = fromUpdatedShortcut ? normalized(fields.direction) : header.split(/\r?\n/, 1)[0];
  if (!outgoing.test(direction) || incoming.test(direction)) {
    return { error: "No pude identificar un yapeo enviado. Abre su constancia en Yape y vuelve a compartirla." };
  }

  const details = fromUpdatedShortcut ? header : header.replace(/^[^\r\n]+\r?\n(?:\s*compartir\s*\r?\n)?/i, "").trim();
  const amountMatch = amountPrefix.exec(details);
  const amountText = (fromUpdatedShortcut ? amountPrefix.exec(normalized(fields.amount)) : amountMatch)?.[1] ?? "";
  const amount = Number(amountText.replace(/\s/g, "").replace(",", "."));
  if (!(amount > 0)) return { error: "No pude leer el importe en soles de la constancia." };
  if (!amountMatch || Number(amountMatch[1].replace(/\s/g, "").replace(",", ".")) !== amount) {
    return { error: "No pude leer el destinatario y la fecha. Abre la constancia completa y vuelve a compartirla." };
  }

  const afterAmount = details.slice(amountMatch[0].length).trim();
  const written = /(?<![\p{L}\d])(\d{1,2})\s+(?:de\s+)?([a-z]{3,10})\.?\s+(?:de\s+)?(\d{4})\b/iu.exec(afterAmount);
  const numeric = /(?<![\p{L}\d])(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/u.exec(afterAmount);
  const parts = written ?? numeric;
  const monthPrefix = written?.[2].slice(0, 3).toLowerCase();
  const month = monthPrefix === "set" ? 9 : written ? months.indexOf(monthPrefix ?? "") + 1 : Number(numeric?.[2]);
  const date = parts && month ? `${parts[3]}-${String(month).padStart(2, "0")}-${parts[1].padStart(2, "0")}` : "";
  if (!parts || !isValidDate(date)) return { error: "No pude leer una fecha válida en la constancia." };

  const recipient = afterAmount.slice(0, parts.index).replace(/[^\p{L}\p{N}*.)]+$/u, "")
    .replace(/[<>\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim();
  if (!/\p{L}/u.test(recipient) || recipient.length > 160) return { error: "No pude leer el destinatario de la constancia." };
  const operation = normalized(fields.operation);
  const operationText = fromUpdatedShortcut ? operation : /\boperaci[oó]n[\s:]*(\d{5,30})$/i.exec(operation)?.[1] ?? "";
  const operationId = operationText.replace(/[ \t]/g, "");
  if (!/^\d{5,30}$/.test(operationId)) return { error: "No pude leer el número de operación. Comparte la constancia completa desde Yape." };

  return { payment: { amount, recipient, date, operationId } };
}

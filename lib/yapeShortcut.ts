import { digest } from "./applePay";
import { isValidDate } from "./cardEmails";
import { cleanYapeNote, type SharedYapePayment } from "./yapeExpenses";
import { withoutOffers } from "./yapeOcr";

const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const outgoing = /\b(?:yapeaste|enviaste\s+(?:(?:un|tu)\s+)?yapeo|(?:yapeo|pago)\s+enviad[oa])\b/i;
const incoming = /\b(?:te\s+yapearon|recibiste\s+(?:(?:un|tu)\s+)?yapeo|(?:yapeo|pago)\s+recibid[oa])\b/i;
const amountPrefix = /^[s5]\s*\/\.?\s*(\d{1,3}(?:[ \t]*[.,][ \t]*\d{1,2})?)(?=\s|$)/i;
const writtenDate = /(?<![\p{L}\d])(\d{1,2})\s+(?:de\s+)?([a-z]{3,10})\.?\s+(?:de\s+)?(\d{4})\b/iu;
const numericDate = /(?<![\p{L}\d])(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/u;

// Monto de una constancia BCP o Plin. Admite «$/ 12.50» y «SI 12.50» (así lee el OCR a veces «S/»), no «US$».
const soles = /(?:^|[^\p{L}\d])(?:[s5$][ \t]*[/|／]|[s$][il](?=[ \t]))\.?\s*((?:\d{1,3}(?:,\d{3})+\.\d{1,2}|\d{1,9}(?:[.,]\d{1,2})?))(?=\s|$)/iu;

export function yapeShortcutReply(message: string, status = 200) {
  return Response.json({ message }, { status, headers: { "Cache-Control": "no-store" } });
}

function isYapeEmailInList(email: string | undefined, list: string | undefined) {
  const normalizedEmail = email?.trim().toLowerCase();
  return Boolean(normalizedEmail) && (list ?? "").split(",")
    .some(allowed => allowed.trim().toLowerCase() === normalizedEmail);
}

export function isAllowedYapeAccount(email: string | undefined) {
  return isYapeEmailInList(email, process.env.CARD_ALLOWED_EMAILS);
}

export function isAllowedYapeEvidenceAccount(email: string | undefined) {
  return isAllowedYapeAccount(email) || isYapeEmailInList(email, process.env.YAPE_EVIDENCE_ALLOWED_EMAILS);
}

export function readYapeShortcutKey(authorization: string | null) {
  const match = authorization?.match(/^Bearer (cm_yp1\.([a-f0-9]{64})\.[\w-]{43})$/);
  return match ? { account: match[2], hash: digest(match[1]) } : null;
}

function normalized(value: unknown) {
  return typeof value === "string" ? value.normalize("NFKC").trim() : "";
}

type ReceiptRead = { payment: SharedYapePayment } | { error: string };

function readDate(text: string) {
  const parts = writtenDate.exec(text) ?? numericDate.exec(text);
  if (!parts) return null;
  const monthPrefix = parts[2].slice(0, 3).toLowerCase();
  const month = /^\d/.test(monthPrefix) ? Number(monthPrefix) : monthPrefix === "set" ? 9 : months.indexOf(monthPrefix) + 1;
  const date = `${parts[3]}-${String(month).padStart(2, "0")}-${parts[1].padStart(2, "0")}`;
  return isValidDate(date) ? { date, match: parts[0], index: parts.index } : null;
}

function validReceipt(amount: number, rawRecipient: string, date: string, rawOperation: string, note = ""): ReceiptRead {
  const recipient = rawRecipient.replace(/[<>\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim();
  if (!/\p{L}/u.test(recipient) || recipient.length > 160) return { error: "No pude leer el destinatario de la constancia." };
  const operationId = rawOperation.replace(/[ \t]/g, "");
  if (!/^\d{5,30}$/.test(operationId)) return { error: "No pude leer el número de operación. Usa el número completo, incluidos los ceros iniciales." };
  return { payment: { amount, recipient, date, operationId, ...(note ? { note } : {}) } };
}

// El atajo lee la pantalla entera y junta todas las coincidencias, una por línea.
// Desde diciembre de 2026 Yape muestra debajo un anuncio («S/10 DSCTO.») que
// también parece un monto: «11↵10». Vale la primera, la de la constancia.
function firstLine(value: unknown) {
  return normalized(value).split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? "";
}

function parseSeparatedFields(fields: Record<string, unknown>): ReceiptRead {
  const amountText = firstLine(fields.amount).replace(/[ \t]/g, "");
  if (!amountText) return { error: "No pude leer el importe. Abre la constancia completa e inténtalo de nuevo." };
  if (!/^\d{1,9}(?:[.,]\d{1,2})?$/.test(amountText)) {
    return { error: "Escribe el importe en soles con un máximo de dos decimales." };
  }
  const amount = Number(amountText.replace(",", "."));
  if (!(amount > 0)) return { error: "El importe de la constancia debe ser mayor que cero." };
  const dateText = firstLine(fields.date);
  const parsedDate = readDate(dateText);
  if (!parsedDate || parsedDate.match !== dateText) return { error: "Escribe la fecha de la constancia en formato día/mes/año." };
  const note = fields.version === "3" ? "" : cleanYapeNote(normalized(fields.note));
  const receipt = validReceipt(amount, firstLine(fields.recipient), parsedDate.date, firstLine(fields.operation), note);
  if ((fields.version !== "5" && fields.version !== "6") || "error" in receipt) return receipt;
  if (typeof fields.category !== "string" || !fields.category.trim()) return { error: "Elige un rubro antes de guardar el yapeo." };
  return { payment: { ...receipt.payment, category: fields.category } };
}

export function parseYapeShortcutReceipt(value: unknown): ReceiptRead {
  if (!value || typeof value !== "object") return { error: "Comparte la constancia original desde Yape." };
  const fields = value as Record<string, unknown>;
  const header = normalized(fields.header);
  const fromUpdatedShortcut = Object.hasOwn(fields, "direction");
  const title = fromUpdatedShortcut ? normalized(fields.direction) : header.split(/\r?\n/, 1)[0];
  const direction = title.replace(/^[il|]\s*(?=(?:yapeaste|listo)\b)/i, "");
  if (!outgoing.test(direction) || incoming.test(direction)) {
    return { error: "No pude identificar un yapeo enviado. Abre su constancia en Yape y vuelve a compartirla." };
  }
  if (fields.version === "3" || fields.version === "4" || fields.version === "5" || fields.version === "6") return parseSeparatedFields(fields);

  const details = fromUpdatedShortcut ? header : header.replace(/^[^\r\n]+\r?\n(?:\s*compartir\s*\r?\n)?/i, "").trim();
  const amountMatch = amountPrefix.exec(details);
  const amountText = (fromUpdatedShortcut ? amountPrefix.exec(normalized(fields.amount)) : amountMatch)?.[1] ?? "";
  const amount = Number(amountText.replace(/\s/g, "").replace(",", "."));
  if (!(amount > 0)) return { error: "No pude leer el importe en soles de la constancia." };
  if (!amountMatch || Number(amountMatch[1].replace(/\s/g, "").replace(",", ".")) !== amount) {
    return { error: "No pude leer el destinatario y la fecha. Abre la constancia completa y vuelve a compartirla." };
  }

  const afterAmount = details.slice(amountMatch[0].length).trim();
  const parsedDate = readDate(afterAmount);
  if (!parsedDate) return { error: "No pude leer una fecha válida en la constancia." };
  const recipient = afterAmount.slice(0, parsedDate.index).replace(/[^\p{L}\p{N}*.)]+$/u, "");
  const operation = normalized(fields.operation);
  const operationText = fromUpdatedShortcut ? operation : /\boperaci[oó]n[\s:]*(\d{5,30})$/i.exec(operation)?.[1] ?? "";
  return validReceipt(amount, recipient, parsedDate.date, operationText);
}

export function parseBcpShortcutReceipt(fields: Record<string, unknown>): ReceiptRead {
  const text = normalized(fields.bcpText);
  const own = /transferencia\s+entre\s+mis\s+cuentas\s+bcp\b/i.exec(text);
  const success = /operaci[oóöå06]n\s+exitosa\b/i.exec(text);
  const bankFound = /\bbcp\b/i.test(text) || (/^\s*desde\b/im.test(text) && /\bcomisi[oóöå0]n\b/i.test(text));
  // The BCP confirmation screen can omit both the bank logo and the commission.
  const transfer = /\bdesde\b/i.test(text) ? /transferencia\s+exitosa\b/i.exec(text) : null;
  // BCP cambió "Enviado a" por "Enviar a" en la constancia: se aceptan los dos.
  const sent = /\benvia(?:do|r)\s+a\b/i.test(text) ? transfer ?? (bankFound ? success : null) : null;
  const charged = /\bmonto\s+enviado\b/i.exec(text);
  // The logo can be invisible to OCR. The charge format has a merchant immediately above this label.
  const merchant = charged && text.slice(0, charged.index).trimEnd().split(/\r?\n/).at(-1)
    ?.replace(/^bcp[ \t]+/i, "").trim();
  const merchantHeadline = merchant && /\p{L}/u.test(merchant) && merchant.length <= 160
    && !/^(?:bcp|banca m[oó]vil bcp|detalle de movimiento|transferencia.*|operaci[oó]n.*)$/i.test(merchant)
    ? charged : null;
  const headline = own ?? sent ?? merchantHeadline;
  if (text.length > 8000 || !headline || (!own && /\bmonto\s+recibido\b/i.test(text))) {
    return { error: "Abre una constancia BCP de un cargo, una transferencia completada o un traslado entre tus cuentas." };
  }
  if (typeof fields.category !== "string" || !fields.category.trim()) return { error: "Elige un rubro para registrar el movimiento BCP como gasto." };
  const details = text.slice(headline.index + headline[0].length);
  const date = readDate(details);
  if (!date) return { error: "No pude leer la fecha del movimiento BCP." };
  // El monto iba antes de la fecha; en la constancia nueva va después
  // ("¡Transferencia exitosa!", fecha, "S/ 1,200.00"), antes de "Desde".
  const afterDate = details.slice(date.index + date.match.length);
  const fromLabel = /\b(?:desde|envia(?:do|r)\s+a|n[uúüé]mero\s+de\s+operaci)/i.exec(afterDate);
  const amountText = soles.exec(withoutOffers(details.slice(0, date.index)))?.[1]
    ?? soles.exec(withoutOffers(fromLabel ? afterDate.slice(0, fromLabel.index) : afterDate))?.[1];
  if (!amountText) return { error: "No pude leer el monto en soles. Abre la constancia BCP completa y vuelve a intentarlo." };
  const amount = Number(amountText.includes(".") ? amountText.replaceAll(",", "") : amountText.replace(",", "."));
  if (!(amount > 0)) return { error: "El importe del movimiento debe ser mayor que cero." };
  const operationLabel = /(?:n[uúüé]mero|nro\.?|n\.?[°º])\s+de\s+operaci[oóöå06]n[ \t]*[:#]?[ \t]*/i.exec(details);
  const operationLines = operationLabel
    ? details.slice(operationLabel.index + operationLabel[0].length).split(/\r?\n/, 10) : [];
  const candidates = operationLines.map(line => line.replace(/[ \t]/g, "")).filter(line => /^\d{5,30}$/.test(line));
  const first = operationLines[0]?.replace(/[ \t]/g, "");
  const operation = first && /^\d{5,30}$/.test(first) ? first : candidates.length === 1 ? candidates[0] : "";
  const beneficiary = /\benvia(?:do|r)\s+a\s+([\p{L}][\p{L}\p{M} .'’*-]{1,140})(?=[ \t*\r\n]|$)/iu.exec(details)?.[1];
  const name = beneficiary?.replace(/[\s*]+$/, "").trim();
  const destination = name && !/^(?:n[uúüé]mero de operaci[oóöå06]n|desde|comisi[oóöå0]n)$/i.test(name) ? name : "Transferencia BCP";
  const recipient = own ? "Transferencia entre mis cuentas BCP"
    : sent ? destination : merchant || "Cargo BCP";
  const receipt = validReceipt(amount, recipient, date.date, operation);
  return "error" in receipt ? receipt : { payment: { ...receipt.payment, bank: "bcp", category: fields.category } };
}

// Constancia «Pagaste con Plin» de la app de Scotiabank. Llega por el mismo
// camino que BCP (versión 7), porque el texto menciona «N° de operación».
const plinHeadline = /pagaste\s+con\s+plin\b/i;

export function isPlinShortcutReceipt(fields: Record<string, unknown>) {
  return plinHeadline.test(normalized(fields.bcpText));
}

// La constancia trae «19 dic., 09:17 a. m.» sin año: se usa el año de Lima,
// o el anterior si esa fecha aún no llega (una constancia de diciembre leída en enero).
function readPlinDate(text: string, now: Date) {
  const full = readDate(text);
  if (full) return full;
  const parts = /(?<![\p{L}\d.,])(\d{1,2})\s+(?:de\s+)?(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]{0,7}\.?(?=[\s,]|$)/iu.exec(text);
  if (!parts) return null;
  const prefix = parts[2].toLowerCase();
  const month = prefix === "set" ? 9 : months.indexOf(prefix) + 1;
  const today = new Date(now.getTime() - 5 * 3600_000).toISOString().slice(0, 10);
  let year = Number(today.slice(0, 4));
  const build = (y: number) => `${y}-${String(month).padStart(2, "0")}-${parts[1].padStart(2, "0")}`;
  if (build(year) > today) year--;
  const date = build(year);
  return isValidDate(date) ? { date, match: parts[0], index: parts.index } : null;
}

export function parsePlinShortcutReceipt(fields: Record<string, unknown>, now = new Date()): ReceiptRead {
  const text = normalized(fields.bcpText);
  const headline = plinHeadline.exec(text);
  if (text.length > 8000 || !headline || /\b(?:recibiste|te\s+plinearon|te\s+pagaron)\b/i.test(text)) {
    return { error: "Abre la constancia «Pagaste con Plin» y vuelve a intentarlo." };
  }
  if (typeof fields.category !== "string" || !fields.category.trim()) return { error: "Elige un rubro para registrar el pago con Plin." };
  const details = text.slice(headline.index + headline[0].length);
  const body = withoutOffers(details);
  const paid = soles.exec(body);
  if (!paid) return { error: "No pude leer el monto en soles de la constancia Plin." };
  const amountText = paid[1];
  const amount = Number(amountText.includes(".") ? amountText.replaceAll(",", "") : amountText.replace(",", "."));
  if (!(amount > 0)) return { error: "El importe del pago debe ser mayor que cero." };
  const date = readPlinDate(details, now);
  if (!date) return { error: "No pude leer la fecha del pago con Plin." };
  // El nombre va entre «Pagaste con Plin» y el monto (Scotiabank lo recorta con ***).
  const name = body.slice(0, paid.index).split(/\r?\n/).map(line => line.replace(/[\s*]+$/, "").trim())
    .filter(line => /\p{L}/u.test(line)).at(-1);
  const label = /(?:n[uúüé]mero|nro\.?|n\.?\s*[°º])\s*de\s+operaci[oóöå06]n[ \t]*[:#]?[ \t]*/i.exec(details);
  const lines = label ? details.slice(label.index + label[0].length).split(/\r?\n/, 10) : [];
  // Scotiabank separa el número con puntos: 784.444.010.8270.
  const operation = lines.map(line => line.replace(/[ \t.]/g, "")).find(line => /^\d{5,30}$/.test(line)) ?? "";
  const receipt = validReceipt(amount, name || "Pago con Plin", date.date, operation);
  return "error" in receipt ? receipt : { payment: { ...receipt.payment, bank: "plin", category: fields.category } };
}

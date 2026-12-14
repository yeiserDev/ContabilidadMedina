import { digest } from "./applePay";
import { isValidDate } from "./cardEmails";
import type { SharedYapePayment } from "./yapeExpenses";

const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export function yapeShortcutReply(message: string, status = 200) {
  return Response.json({ message }, { status, headers: { "Cache-Control": "no-store" } });
}

export function readYapeShortcutKey(authorization: string | null) {
  const match = authorization?.match(/^Bearer (cm_yp1\.([a-f0-9]{64})\.[\w-]{43})$/);
  return match ? { account: match[2], hash: digest(match[1]) } : null;
}

export function parseYapeShortcutReceipt(value: unknown): SharedYapePayment | null {
  if (!value || typeof value !== "object") return null;
  const { header, operation } = value as Record<string, unknown>;
  if (typeof header !== "string" || typeof operation !== "string") return null;
  const lines = header.normalize("NFKC").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!/^¡?\s*yapeaste\b[!. ]*(?:compartir)?$/i.test(lines.shift() ?? "")) return null;
  if (/^compartir$/i.test(lines[0] ?? "")) lines.shift();
  const amountLine = lines.shift() ?? "";
  const amountText = /^s\s*\/$/i.test(amountLine) ? lines.shift() : /^s\s*\/\s*(.+)$/i.exec(amountLine)?.[1];
  if (!amountText || !/^\d{1,3}(?:[.,]\d{1,2})?$/.test(amountText)) return null;
  const amount = Number(amountText.replace(",", "."));
  const recipient = lines.shift()?.replace(/[<>\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim();
  const dateLine = lines.shift() ?? "";
  const written = /^[^\p{L}\d]*\s*(\d{1,2})\s+(?:de\s+)?([a-z]{3,10})\.?\s+(?:de\s+)?(\d{4})\b/iu.exec(dateLine);
  const numeric = /^[^\p{L}\d]*\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/u.exec(dateLine);
  const monthPrefix = written?.[2].slice(0, 3).toLowerCase();
  const month = monthPrefix === "set" ? 9 : written ? months.indexOf(monthPrefix ?? "") + 1 : Number(numeric?.[2]);
  const parts = written ?? numeric;
  const date = parts && month ? `${parts[3]}-${String(month).padStart(2, "0")}-${parts[1].padStart(2, "0")}` : "";
  const operationId = /^\s*(?:n(?:ro\.?|\.?[º°]|[o.]|[úu]mero)\s+de\s+)?operaci[oó]n[\s:]*(\d{5,30})\s*$/i.exec(operation)?.[1];
  if (!operationId || !recipient || !/\p{L}/u.test(recipient) || recipient.length > 160 || amount <= 0 || !isValidDate(date)) return null;
  return { amount, recipient, date, operationId };
}

import { isValidDate, type EmailForParsing } from "./cardEmails";
import type { ReceivedEmailMetadata } from "./gmail";
import type { SentYapePayment } from "./yapeExpenses";

export const YAPE_SENT_SUBJECTS = ["Acabas de yapear exitosamente", "Por tu seguridad, te notificaremos por cada yapeo que realices"];

const MONTHS: Record<string, string> = {
  enero: "01", febrero: "02", marzo: "03", abril: "04", mayo: "05", junio: "06",
  julio: "07", agosto: "08", septiembre: "09", setiembre: "09", octubre: "10", noviembre: "11", diciembre: "12",
};

type YapeEmail = EmailForParsing & ReceivedEmailMetadata;

function authenticatedSender(email: YapeEmail, sender: string) {
  const address = (/<([^<>]+)>\s*$/.exec(email.from)?.[1] ?? email.from).trim().toLowerCase();
  if (address !== sender) return false;
  const domain = sender.split("@")[1];
  const authentication = email.authenticationResults.toLowerCase().split(";");
  return authentication.some(result => {
    const match = /^\s*dmarc=pass\b[\s\S]*?\bheader\.from=([a-z0-9.-]+)/.exec(result);
    return match?.[1] === domain;
  });
}

function amountInSoles(value: string) {
  if (/^\d{1,9}(?:[.,]\d{1,2})?$/.test(value)) return Number(value.replace(",", "."));
  if (/^\d{1,3}(?:,\d{3})+\.\d{2}$/.test(value)) return Number(value.replaceAll(",", ""));
  if (/^\d{1,3}(?:\.\d{3})+,\d{2}$/.test(value)) return Number(value.replaceAll(".", "").replace(",", "."));
  return NaN;
}

export function parseSentYapeEmail(email: YapeEmail, sender: string): SentYapePayment | null {
  const subject = email.subject.trim().replace(/^[¡¿]|[!?]$/g, "").toLowerCase();
  if (!YAPE_SENT_SUBJECTS.some(value => value.toLowerCase() === subject) || !authenticatedSender(email, sender)) return null;
  const text = email.text;
  if (!/\bacabas\s+de\s+yapear\s+exitosamente\b/i.test(text)) return null;
  const amountField = /\bmonto\s+de\s+yapeo\s*\*?[\s|:]*S\s*\/\s*(\d[\d.,]*)/i.exec(text);
  const operation = /\bN[º°o.]\s+de\s+operaci[oó]n[\s|:]*(\d{5,30})\b/i.exec(text);
  const recipient = /\bnombre\s+del\s+beneficiario[\s|:]*([^\n|]{1,160})(?=[\n|]|$)/i.exec(text)?.[1]?.trim();
  const dateField = /\bfecha\s+y\s+hora\s+de\s+la\s+operaci[oó]n[\s|:]*(\d{1,2})\s+(?:de\s+)?([a-z]+)\s+(?:de\s+)?(\d{4})\b/i.exec(text);
  const month = dateField && MONTHS[dateField[2].toLowerCase()];
  const date = dateField && month ? `${dateField[3]}-${month}-${dateField[1].padStart(2, "0")}` : "";
  if (!amountField || !operation || !recipient || !isValidDate(date) || date > email.receivedDate) return null;
  const amount = amountInSoles(amountField[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const transactionFields = text.slice(amountField.index, operation.index);
  const note = /^[ \t]*(?:mensaje|nota|comentario)(?:[ \t]+(?:del|de tu)[ \t]+yapeo)?[ \t]*[|:][ \t]*([^|\n]{1,160})(?=[|\n]|$)/im.exec(transactionFields)?.[1]?.trim()
    ?? /^[ \t]*(?:mensaje|nota|comentario)[ \t]+(?:del|de tu)[ \t]+yapeo[ \t]*[|:][ \t]*([^|\n]{1,160})(?=[|\n]|$)/im.exec(text)?.[1]?.trim();
  return { emailId: email.id, date, amount, recipient, operationId: operation[1], ...(note ? { note } : {}) };
}

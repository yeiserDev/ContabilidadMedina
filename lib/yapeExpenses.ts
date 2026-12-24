import { createHash } from "node:crypto";
import { isValidDate } from "./cardEmails";

export const UNCLASSIFIED = "Por clasificar";
const DEFAULT_CATEGORIES = ["Devolución Dinero Prestado", "Gastos Diarios", "Petróleo Eduardo", "Viático Eduardo"];

type YapePaymentDetails = {
  date: string;
  amount: number;
  recipient: string;
  note?: string;
};
export type SentYapePayment = YapePaymentDetails & { emailId: string; operationId?: string };
// `restore`: el usuario confirmó volver a guardar un pago que ya no está en el historial.
export type SharedYapePayment = YapePaymentDetails & {
  operationId: string; category?: string; evidence?: { url?: string }; bank?: "bcp" | "plin"; restore?: boolean;
};

type Expense = {
  id: string;
  date: string;
  amount?: number;
  category: string;
  wallet?: string;
  description?: string;
  yapeRecipient?: string;
  bankRecipient?: string;
  yapeNote?: string;
  imageUrls?: string[];
  imageUrl?: string;
};

type Ledger = Record<string, unknown> & {
  expenses?: Expense[];
  categories?: string[];
  yapeEmailReceipts?: Record<string, true>;
  bcpShortcutReceipts?: Record<string, true>;
};

const reference = (kind: "email" | "operation", value: string) =>
  createHash("sha256").update(kind + ":" + value).digest("hex");

const normalizedRecipient = (value: string) => value.normalize("NFKC").trim().toLocaleLowerCase("es-PE");

const cleanText = (value: string) => value.replace(/[<>\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
const normalizedPhrase = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "")
  .toLocaleLowerCase("es-PE").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const genericNotes = new Set(["pago", "compra", "yapeo", "gasto", "transferencia", "gracias"]);
const containsPhrase = (text: string, phrase: string) => ` ${text} `.includes(` ${phrase} `);

// Opción que el atajo ofrece primero: el servidor elige el rubro por el historial.
export const AUTOMATIC_CATEGORY = "Automático";

// Nombres que pone el lector cuando la constancia no trae a quién se pagó, y los
// traslados propios: no identifican a nadie, así que no sirven para aprender el rubro.
const genericRecipients = new Set(["yapeo", "transferencia bcp", "cargo bcp", "pago con plin", "transferencia entre mis cuentas bcp"]);
// «Yapeo - Persona», igual que window.expenseName en la app (public/app.js).
export function paymentLabel(recipient: string, bank?: "bcp" | "plin") {
  const name = recipient.replace(/[\s*]+$/, "");
  if (genericRecipients.has(normalizedPhrase(name))) return name;
  return `${bank === "plin" ? "Plin" : bank === "bcp" ? "BCP" : "Yapeo"} - ${name}`;
}
const shortcutWallets = new Set(["yape", "bcp", "plin"]);

// Último rubro usado con la misma persona o comercio, sea por Yape, BCP o Plin.
// `mixed` avisa que en sus últimos pagos hubo rubros distintos: no es seguro repetirlo.
// Plin guarda «Persona Prue» y Yape «Persona Prue*»: se compara sin signos ni tildes.
function lastCategoryFor(name: string, categories: string[], expenses: Expense[]) {
  const person = normalizedPhrase(name);
  if (!person || genericRecipients.has(person)) return undefined;
  const history = expenses.filter(expense => {
    const known = expense.yapeRecipient ?? expense.bankRecipient ?? expense.description;
    return shortcutWallets.has(expense.wallet ?? "") && known && normalizedPhrase(known) === person
      && expense.category !== UNCLASSIFIED && categories.includes(expense.category);
  }).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0).slice(-4);
  const category = history.at(-1)?.category;
  return category ? { category, mixed: history.some(expense => expense.category !== category) } : undefined;
}

export function selectableYapeCategories(value: unknown) {
  const categories = Array.isArray(value) ? value : DEFAULT_CATEGORIES;
  return [...new Set(categories.filter((category): category is string =>
    typeof category === "string" && Boolean(category.trim()) && category !== UNCLASSIFIED))];
}

export function cleanYapeNote(value: string) {
  const note = cleanText(value);
  return /[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(note) ? note : "";
}

function suggestFromNote(note: string, categories: string[], expenses: Expense[]) {
  const phrase = normalizedPhrase(note);
  if (phrase.length < 3 || genericNotes.has(phrase)) return undefined;
  const named = categories.map(category => ({ category, name: normalizedPhrase(category) }))
    .filter(({ name }) => name.length >= 3 && containsPhrase(phrase, name));
  const specific = named.filter(({ name }) => !named.some(other => other.name.length > name.length && containsPhrase(other.name, name)));
  if (specific.length === 1) return specific[0].category;
  const matches = new Set<string>();
  const exact = new Set<string>();
  for (const expense of expenses) {
    if (!categories.includes(expense.category)) continue;
    for (const description of [expense.yapeNote, expense.description]) {
      const previous = normalizedPhrase(description ?? "");
      if (previous === phrase) exact.add(expense.category);
      else if (previous.length >= 3 && !genericNotes.has(previous)
        && (containsPhrase(phrase, previous) || containsPhrase(previous, phrase))) matches.add(expense.category);
    }
  }
  const relevant = exact.size ? exact : matches;
  return relevant.size === 1 ? relevant.values().next().value : undefined;
}

function operationReferences(date: string, operation: string | undefined) {
  if (!operation) return [];
  const plain = operation.replace(/^0+(?=\d)/, "");
  const forms = [operation, plain];
  // Gmail and the shared image can show different zero padding. Include IDs
  // written before normalization, including their duplicate-prevention markers.
  if (/^\d+$/.test(operation)) {
    for (let width = Math.max(5, plain.length + 1); width <= 30; width++) forms.push(plain.padStart(width, "0"));
  }
  return [...new Set(forms)].map(value => reference("operation", date + ":" + value));
}

export function appendYapeExpenses(ledger: Ledger, payments: (SentYapePayment | SharedYapePayment)[]) {
  const expenses = Array.isArray(ledger.expenses) ? [...ledger.expenses] : [];
  const categories = Array.isArray(ledger.categories) ? [...ledger.categories] : [...DEFAULT_CATEGORIES];
  const yapeReceipts = { ...ledger.yapeEmailReceipts };
  const bcpReceipts = { ...ledger.bcpShortcutReceipts };
  const ids = new Set(expenses.map(expense => expense.id));
  const importCategories = selectableYapeCategories(categories);
  let imported = 0;
  let updated = 0;
  let categorized = 0;
  let importedCategory: string | undefined;
  let needsCategory = false;
  let removed = false;
  let duplicate: Pick<Expense, "date" | "category" | "amount"> | undefined;
  let evidence: "needed" | "attached" | "present" | undefined;
  for (const payment of payments) {
    const name = cleanText(payment.recipient);
    const note = cleanYapeNote(payment.note ?? "");
    const cents = Math.round(payment.amount * 100);
    const fromEmail = "emailId" in payment;
    // BCP y Plin (Scotiabank) llegan por el atajo y comparten el registro de constancias bancarias.
    const bank = fromEmail ? undefined : payment.bank;
    const isBcp = bank === "bcp" || bank === "plin";
    const wallet = bank ?? "yape";
    const receipts = isBcp ? bcpReceipts : yapeReceipts;
    const idPrefix = bank === "plin" ? "pl_" : isBcp ? "bcp_" : "yp_";
    const receipt = fromEmail ? undefined : payment.evidence;
    const chosenCategory = !fromEmail && payment.category
      && (payment.category === UNCLASSIFIED || importCategories.includes(payment.category)) ? payment.category : undefined;
    if (!(fromEmail ? payment.emailId : payment.operationId) || !name || !isValidDate(payment.date) || !Number.isSafeInteger(cents)
      || cents <= 0 || cents >= 1e10 || Math.abs(payment.amount - cents / 100) > 1e-7) continue;

    const emailHash = fromEmail && payment.emailId ? reference("email", payment.emailId) : null;
    const [operationHash, ...aliases] = operationReferences(isBcp ? bank + ":" + payment.date : payment.date, payment.operationId);
    const hashes = [operationHash, ...aliases, emailHash].filter((hash): hash is string => Boolean(hash));
    const fingerprint = hashes[0];
    if (!fingerprint) continue;
    const id = idPrefix + fingerprint.slice(0, 32);
    const existingIds = hashes.map(hash => idPrefix + hash.slice(0, 32)).filter(candidate => ids.has(candidate));
    // Registrado antes pero ya no está en el historial: los correos nunca lo reviven;
    // el atajo sí puede, si el usuario lo confirma.
    const gone = !existingIds.length && hashes.some(hash => receipts[hash]);
    if (gone && !fromEmail) removed = true;
    if (existingIds.length || (gone && (fromEmail || !payment.restore))) {
      if (existingIds.length !== 1) continue;
      const index = expenses.findIndex(expense => expense.id === existingIds[0]);
      const existing = expenses[index];
      if (!fromEmail) duplicate = { date: existing.date, category: existing.category, amount: existing.amount };
      if (existing.wallet !== wallet || existing.amount !== payment.amount) continue;
      const addNote = note && !existing.yapeNote && existing.yapeRecipient
        && normalizedRecipient(existing.description ?? "") === existing.yapeRecipient;
      const manualCategory = existing.category === UNCLASSIFIED && chosenCategory !== UNCLASSIFIED ? chosenCategory : undefined;
      if (!fromEmail && !chosenCategory && existing.category === UNCLASSIFIED) needsCategory = true;
      const hasImage = existing.imageUrls?.length || existing.imageUrl;
      const imageUrl = hasImage ? undefined : receipt?.url;
      if (receipt) evidence = hasImage ? "present" : imageUrl ? "attached" : "needed";
      if (!addNote && !manualCategory && !imageUrl) continue;
      const suggested = addNote && existing.category === UNCLASSIFIED ? suggestFromNote(note, importCategories, expenses) : undefined;
      const category = manualCategory ?? suggested ?? existing.category;
      expenses[index] = {
        ...existing, category, ...(addNote ? { description: note, yapeNote: note } : {}),
        ...(imageUrl ? { imageUrls: [imageUrl] } : {}),
      };
      if (manualCategory) categorized++;
      updated++;
      continue;
    }

    const recipient = normalizedRecipient(name);
    const known = chosenCategory ?? suggestFromNote(note, importCategories, expenses);
    const last = known ? undefined : lastCategoryFor(name, categories, expenses);
    const category = known ?? last?.category ?? UNCLASSIFIED;
    if (!fromEmail && !known && (!last || last.mixed)) needsCategory = true;
    importedCategory = category;
    if (!categories.includes(category)) categories.push(category);
    if (receipt) evidence = receipt.url ? "attached" : "needed";
    const expense = {
      id, date: payment.date, category, amount: cents / 100, description: note || name,
      wallet, source: fromEmail ? "yape-email" : isBcp ? bank + "-shortcut" : "yape-shortcut",
      ...(isBcp ? { bankRecipient: recipient } : { yapeRecipient: recipient }),
      ...(note ? { yapeNote: note } : {}),
      ...(receipt?.url ? { imageUrls: [receipt.url] } : {}),
    };
    expenses.push(expense);
    ids.add(id);
    if (emailHash) receipts[emailHash] = true;
    if (operationHash) receipts[operationHash] = true;
    imported++;
  }
  return {
    imported, updated, categorized, ...(importedCategory ? { category: importedCategory } : {}), ...(needsCategory ? { needsCategory } : {}),
    ...(removed ? { removed } : {}), ...(duplicate ? { duplicate } : {}), ...(evidence ? { evidence } : {}),
    data: imported || updated ? {
      ...ledger, expenses, categories, yapeEmailReceipts: yapeReceipts,
      ...(Object.keys(bcpReceipts).length ? { bcpShortcutReceipts: bcpReceipts } : {}),
      lastUpdated: new Date().toISOString(),
    } : null,
  };
}

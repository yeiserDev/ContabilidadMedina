import { createHash } from "node:crypto";
import { isValidDate } from "./cardEmails";

const UNCLASSIFIED = "Por clasificar";
const DEFAULT_CATEGORIES = ["Devolución Dinero Prestado", "Gastos Diarios", "Petróleo Eduardo", "Viático Eduardo"];

export type SentYapePayment = {
  emailId: string;
  operationId?: string;
  date: string;
  amount: number;
  recipient: string;
};

type Expense = {
  id: string;
  date: string;
  category: string;
  wallet?: string;
  description?: string;
  yapeRecipient?: string;
};

type Ledger = Record<string, unknown> & {
  expenses?: Expense[];
  categories?: string[];
  yapeEmailReceipts?: Record<string, true>;
};

const reference = (kind: "email" | "operation", value: string) =>
  createHash("sha256").update(kind + ":" + value).digest("hex");

const normalizedRecipient = (value: string) => value.normalize("NFKC").trim().toLocaleLowerCase("es-PE");

export function appendYapeExpenses(ledger: Ledger, payments: SentYapePayment[]) {
  const expenses = Array.isArray(ledger.expenses) ? [...ledger.expenses] : [];
  const categories = Array.isArray(ledger.categories) ? [...ledger.categories] : [...DEFAULT_CATEGORIES];
  const receipts = { ...ledger.yapeEmailReceipts };
  const ids = new Set(expenses.map(expense => expense.id));
  let imported = 0;
  for (const payment of payments) {
    const description = payment.recipient.replace(/[<>\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
    const cents = Math.round(payment.amount * 100);
    if (!payment.emailId || !description || !isValidDate(payment.date) || !Number.isSafeInteger(cents)
      || cents <= 0 || cents >= 1e10 || Math.abs(payment.amount - cents / 100) > 1e-7) continue;

    const emailHash = reference("email", payment.emailId);
    const operationHash = payment.operationId ? reference("operation", payment.date + ":" + payment.operationId) : null;
    const id = "yp_" + (operationHash ?? emailHash).slice(0, 32);
    if (receipts[emailHash] || (operationHash && receipts[operationHash]) || ids.has(id)) continue;

    const recipient = normalizedRecipient(description);
    const previous = expenses.reduce<Expense | undefined>((latest, expense) => {
      const name = expense.yapeRecipient ?? expense.description;
      if (expense.wallet !== "yape" || !name || normalizedRecipient(name) !== recipient || expense.category === UNCLASSIFIED
        || !categories.includes(expense.category) || (latest && latest.date > expense.date)) return latest;
      return expense;
    }, undefined);
    const category = previous?.category ?? UNCLASSIFIED;
    if (!categories.includes(category)) categories.push(category);
    const expense = {
      id, date: payment.date, category, amount: cents / 100, description,
      wallet: "yape", source: "yape-email", yapeRecipient: recipient,
    };
    expenses.push(expense);
    ids.add(id);
    receipts[emailHash] = true;
    if (operationHash) receipts[operationHash] = true;
    imported++;
  }
  return {
    imported,
    data: imported ? {
      ...ledger, expenses, categories, yapeEmailReceipts: receipts, lastUpdated: new Date().toISOString(),
    } : null,
  };
}

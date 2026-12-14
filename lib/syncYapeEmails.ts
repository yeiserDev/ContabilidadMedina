import { getEmail, gmailAddress, listMessageIds } from "./gmail";
import { ledgerDatabase } from "./ledgerDatabase";
import { parseSentYapeEmail, YAPE_SENT_SUBJECTS } from "./yapeEmailParser";
import { appendYapeExpenses, type SentYapePayment } from "./yapeExpenses";

export class YapeMailboxMismatch extends Error {}

const OVERLAP_MS = 10 * 60_000;
const FOREGROUND_INTERVAL_MS = 5 * 60_000;
const MAX_EMAILS = 80;
const READ_CONCURRENCY = 10;

function readCursor(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

async function readBatch(sender: string, start: number, end: number) {
  let until = end;
  for (let attempt = 0; attempt < 14; attempt++) {
    const after = Math.floor(start / 1000) - 1;
    const before = Math.ceil(until / 1000) + 1;
    const subjects = YAPE_SENT_SUBJECTS.map(subject => `subject:"${subject}"`).join(" ");
    const query = `from:${sender} {${subjects}} after:${after} before:${before}`;
    const ids = await listMessageIds(query, MAX_EMAILS + 1, "yape");
    if (ids.length <= MAX_EMAILS) return { ids, until };
    if (until - start <= 2_000) break;
    until = Math.floor((start + until) / 2);
  }
  throw new Error("Too many matching messages in the Gmail window");
}

async function getYapePayments(ids: string[], sender: string, since: number, until: number) {
  const payments: SentYapePayment[] = [];
  for (let offset = 0; offset < ids.length; offset += READ_CONCURRENCY) {
    const emails = await Promise.all(ids.slice(offset, offset + READ_CONCURRENCY).map(async id => {
      try {
        return await getEmail(id, "yape");
      } catch (error) {
        const status = (error as { response?: { status?: number } })?.response?.status;
        if (status === 404) return null;
        throw error;
      }
    }));
    for (const email of emails) {
      if (!email || email.receivedAt < since || email.receivedAt > until) continue;
      const payment = parseSentYapeEmail(email, sender);
      if (payment) payments.push(payment);
    }
  }
  return payments;
}

export async function syncYapeEmails(sender: string, mailbox: string, since: number, scheduled: boolean) {
  const initial = await ledgerDatabase("/yapeEmailReadUntil");
  if (!initial.ok) throw new Error("Unable to read Yape cursor");
  const previousCursor = readCursor(await initial.json());
  const now = Date.now();
  if (now < since || (!scheduled && now - previousCursor < FOREGROUND_INTERVAL_MS)) {
    return { imported: 0, pending: false, checked: false };
  }
  if (await gmailAddress("yape") !== mailbox) throw new YapeMailboxMismatch("Unexpected Gmail mailbox");
  let { ids, until } = await readBatch(sender, Math.max(since, previousCursor - OVERLAP_MS), now);
  if (until <= previousCursor) ({ ids, until } = await readBatch(sender, previousCursor, now));
  const payments = await getYapePayments(ids, sender, since, until);
  for (let attempt = 0; attempt < 4; attempt++) {
    const state = await ledgerDatabase("", { headers: { "X-Firebase-ETag": "true" } });
    const etag = state.headers.get("etag");
    if (!state.ok || !etag) throw new Error("Unable to read ledger version");
    const ledger = await state.json() ?? {};
    const { data, imported } = appendYapeExpenses(ledger, payments);
    const readUntil = Math.max(readCursor(ledger.yapeEmailReadUntil), until);
    const write = await ledgerDatabase("", {
      method: "PUT", headers: { "If-Match": etag },
      body: JSON.stringify({ ...(data ?? ledger), yapeEmailReadUntil: readUntil }),
    });
    await write.body?.cancel();
    if (write.ok) return { imported, pending: readUntil < now, checked: true };
    if (write.status !== 412) throw new Error("Unable to save Yape expenses");
  }
  throw new Error("Ledger changed during each Yape write attempt");
}

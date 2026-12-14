import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { ledgerDatabaseConfigured } from "@/lib/ledgerDatabase";
import { syncYapeEmails, YapeMailboxMismatch } from "@/lib/syncYapeEmails";
import { verifyEmailUser } from "@/lib/verifyToken";

export const runtime = "nodejs";
export const maxDuration = 60;

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function validSchedulerKey(authorization: string | null) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || !authorization?.startsWith("Bearer ")) return false;
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(authorization.slice(7)), hash(secret));
}

async function sync(scheduled: boolean) {
  if (process.env.YAPE_EMAIL_SYNC_ENABLED?.trim().toLowerCase() === "false") {
    if (scheduled) console.info("yape_email_sync_paused");
    return reply({ enabled: false });
  }
  const sender = process.env.YAPE_EMAIL_SENDER?.trim().toLowerCase() ?? "";
  const mailbox = process.env.YAPE_EMAIL_MAILBOX?.trim().toLowerCase() ?? "";
  const since = Date.parse(process.env.YAPE_EMAIL_START_AT ?? "");
  if (!/^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(sender) || !mailbox || !Number.isFinite(since) || !ledgerDatabaseConfigured()) {
    return reply({ enabled: false });
  }
  const requestId = randomUUID().slice(0, 8);
  try {
    const result = await syncYapeEmails(sender, mailbox, since, scheduled);
    console.info("yape_email_sync", { requestId, scheduled, ...result });
    return reply({ enabled: true, ...result });
  } catch (error) {
    const code = error instanceof YapeMailboxMismatch ? "YAPE_MAILBOX_MISMATCH" : "YAPE_SYNC_FAILED";
    console.warn("yape_email_sync_failed", { requestId, scheduled, code });
    return reply({ error: "No se pudo sincronizar Yape con Gmail.", requestId, code }, 503);
  }
}

export async function GET(request: Request) {
  if (!validSchedulerKey(request.headers.get("authorization"))) return reply({ error: "No autorizado." }, 401);
  return sync(true);
}

export async function POST(request: Request) {
  const user = await verifyEmailUser(request.headers.get("authorization"));
  if (!user?.email) return reply({ error: "Inicia sesión para sincronizar Yape." }, 401);
  const allowed = (process.env.CARD_ALLOWED_EMAILS ?? "").toLowerCase().split(",").map(email => email.trim());
  if (!allowed.includes(user.email.toLowerCase())) return reply({ enabled: false });
  return sync(false);
}

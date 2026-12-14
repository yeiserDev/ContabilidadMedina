import { randomBytes } from "node:crypto";
import { digest } from "@/lib/applePay";
import { ledgerDatabase, ledgerDatabaseConfigured } from "@/lib/ledgerDatabase";
import { verifyEmailUser } from "@/lib/verifyToken";
import { yapeShortcutReply } from "@/lib/yapeShortcut";

export const runtime = "nodejs";

async function manageKey(request: Request) {
  const user = await verifyEmailUser(request.headers.get("authorization"));
  if (!user?.sub || !user.email) return yapeShortcutReply("Inicia sesión para configurar el atajo.", 401);
  const allowed = (process.env.CARD_ALLOWED_EMAILS ?? "").toLowerCase().split(",").map(email => email.trim());
  if (!allowed.includes(user.email.toLowerCase())) return yapeShortcutReply("Tu cuenta no tiene permiso para configurar el atajo.", 403);
  if (!ledgerDatabaseConfigured()) return yapeShortcutReply("La integración no está disponible en este momento.", 503);

  const account = digest(user.sub);
  const path = `/yapeShortcutKeys/${account}`;
  const key = request.method === "POST" ? `cm_yp1.${account}.${randomBytes(32).toString("base64url")}` : null;
  try {
    const response = await ledgerDatabase(path, key
      ? { method: "PUT", body: JSON.stringify(digest(key)) }
      : { method: request.method });
    if (!response.ok) throw new Error("Unable to manage Yape shortcut key");
    const enabled = request.method === "GET" ? typeof await response.json() === "string" : key !== null;
    if (request.method !== "GET") await response.body?.cancel();
    return Response.json(key ? { enabled, key } : { enabled }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return yapeShortcutReply("No se pudo consultar la clave. Inténtalo de nuevo.", 503);
  }
}

export const GET = manageKey;
export const POST = manageKey;
export const DELETE = manageKey;

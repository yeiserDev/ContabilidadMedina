import { randomBytes } from "node:crypto";
import { applePayReply, digest } from "@/lib/applePay";
import { applePayDatabase, applePayDatabaseConfigured } from "@/lib/applePayDatabase";
import { verifyEmailUser } from "@/lib/verifyToken";

export const runtime = "nodejs";

async function manageKey(request: Request) {
  const authorization = request.headers.get("authorization");
  const user = await verifyEmailUser(authorization);
  if (!user?.sub || !user.email || !authorization) return applePayReply({ error: "Inicia sesión para configurar Apple Pay." }, 401);
  if (!applePayDatabaseConfigured()) return applePayReply({ error: "Falta configurar la cuenta de servicio de Firebase en el servidor." }, 503);

  const account = digest(user.sub);
  const path = `/applePayKeys/${account}`;
  const userToken = authorization.slice(7);
  const key = request.method === "POST" ? `cm_ap1.${account}.${randomBytes(32).toString("base64url")}` : null;
  try {
    const response = await applePayDatabase(path, key
      ? { method: "PUT", body: JSON.stringify(digest(key)) }
      : { method: request.method }, userToken);
    if (response.status === 401 || response.status === 403) {
      return applePayReply({ error: "Tu sesión no tiene permiso para administrar la integración en Firebase." }, 403);
    }
    if (!response.ok) throw new Error("Unable to update Apple Pay key");
    if (request.method === "GET") return applePayReply({ enabled: typeof await response.json() === "string" });
    await response.body?.cancel();
    return applePayReply(key ? { enabled: true, key } : { enabled: false });
  } catch {
    return applePayReply({ error: "No se pudo consultar la integración en Firebase." }, 503);
  }
}

export const GET = manageKey;
export const POST = manageKey;
export const DELETE = manageKey;

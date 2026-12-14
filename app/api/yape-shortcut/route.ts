import { matchesApplePayKey as matchesStoredKeyHash } from "@/lib/applePay";
import { ledgerDatabase, ledgerDatabaseConfigured } from "@/lib/ledgerDatabase";
import { appendYapeExpenses } from "@/lib/yapeExpenses";
import { parseYapeShortcutReceipt, readYapeShortcutKey, yapeShortcutReply } from "@/lib/yapeShortcut";

export const runtime = "nodejs";
export const maxDuration = 45;

const unauthorized = () => yapeShortcutReply("Pega una clave activa de Guardar en Cuenta.", 401);

export async function POST(request: Request) {
  const key = readYapeShortcutKey(request.headers.get("authorization"));
  if (!key) return unauthorized();
  if (!ledgerDatabaseConfigured()) return yapeShortcutReply("Cuenta no está disponible en este momento.", 503);

  let receipt;
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (!request.body) return yapeShortcutReply("Comparte la constancia original desde Yape.", 400);
    const reader = request.body.getReader();
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 4096) {
          await reader.cancel();
          return yapeShortcutReply("Comparte una sola constancia de Yape.", 413);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    receipt = parseYapeShortcutReceipt(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch {
    return yapeShortcutReply("No pude abrir la constancia. Compártela otra vez desde Yape.", 400);
  }
  if ("error" in receipt) return yapeShortcutReply(receipt.error, 400);
  const { payment } = receipt;
  if (payment.amount >= 10 && !payment.note) return yapeShortcutReply("Los yapeos desde S/ 10 se guardan por correo. Comparte la constancia con una nota para añadirla en Cuenta.", 422);

  try {
    const activeKey = await ledgerDatabase(`/yapeShortcutKeys/${key.account}`);
    if (!activeKey.ok) throw new Error("Unable to read Yape shortcut key");
    if (!matchesStoredKeyHash(await activeKey.json(), key.hash)) return unauthorized();

    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await ledgerDatabase("", { headers: { "X-Firebase-ETag": "true" } });
      const etag = response.headers.get("etag");
      if (!response.ok || !etag) throw new Error("Unable to read ledger version");
      const ledger = await response.json();
      if (!matchesStoredKeyHash(ledger?.yapeShortcutKeys?.[key.account], key.hash)) return unauthorized();
      const result = appendYapeExpenses(ledger, [payment]);
      if (!result.data) return yapeShortcutReply("Este yapeo ya se registró en Cuenta.");
      const write = await ledgerDatabase("", {
        method: "PUT", headers: { "If-Match": etag }, body: JSON.stringify(result.data),
      });
      await write.body?.cancel();
      if (write.ok) return result.updated
        ? yapeShortcutReply("Nota añadida al yapeo de Cuenta.")
        : yapeShortcutReply("Yapeo guardado en Cuenta.", 201);
      if (write.status !== 412) throw new Error("Unable to save Yape shortcut expense");
    }
  } catch {
    return yapeShortcutReply("No se pudo guardar el yapeo. Comparte la misma constancia para reintentar.", 503);
  }
  return yapeShortcutReply("El historial cambió durante el guardado. Comparte la misma constancia para reintentar.", 503);
}

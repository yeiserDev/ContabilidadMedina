import { matchesApplePayKey as matchesStoredKeyHash } from "@/lib/applePay";
import { ledgerDatabase, ledgerDatabaseConfigured } from "@/lib/ledgerDatabase";
import { appendYapeExpenses, selectableYapeCategories } from "@/lib/yapeExpenses";
import { parseYapeShortcutReceipt, readYapeShortcutKey, yapeShortcutReply } from "@/lib/yapeShortcut";

export const runtime = "nodejs";
export const maxDuration = 45;

const invalidKey = "Pega una clave activa de Guardar en Cuenta.";
const unauthorized = () => yapeShortcutReply(invalidKey, 401);

async function isActive(key: NonNullable<ReturnType<typeof readYapeShortcutKey>>) {
  const response = await ledgerDatabase(`/yapeShortcutKeys/${key.account}`);
  if (!response.ok) throw new Error("Unable to read Yape shortcut key");
  return matchesStoredKeyHash(await response.json(), key.hash);
}

export async function GET(request: Request) {
  const error = (message: string, status: number) => Response.json({ categories: [], message }, {
    status, headers: { "Cache-Control": "no-store" },
  });
  const key = readYapeShortcutKey(request.headers.get("authorization"));
  if (!key) return error(invalidKey, 401);
  try {
    if (!ledgerDatabaseConfigured()) throw new Error("Ledger unavailable");
    if (!await isActive(key)) return error(invalidKey, 401);
    const response = await ledgerDatabase("/categories");
    if (!response.ok) throw new Error("Unable to read categories");
    const categories = selectableYapeCategories(await response.json());
    if (!categories.length) return error("Crea un rubro en Cuenta y vuelve a hacer el doble toque.", 409);
    return Response.json({ categories }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return error("No pude cargar los rubros de Cuenta. Inténtalo de nuevo.", 503);
  }
}

export async function POST(request: Request) {
  const key = readYapeShortcutKey(request.headers.get("authorization"));
  if (!key) return unauthorized();
  if (!ledgerDatabaseConfigured()) return yapeShortcutReply("Cuenta no está disponible en este momento.", 503);

  let receipt;
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (!request.body) return yapeShortcutReply("Abre la constancia original en Yape e inténtalo de nuevo.", 400);
    const reader = request.body.getReader();
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 4096) {
          await reader.cancel();
          return yapeShortcutReply("Usa una sola constancia de Yape.", 413);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    receipt = parseYapeShortcutReceipt(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch {
    return yapeShortcutReply("No pude leer la constancia. Vuelve a abrirla en Yape e inténtalo de nuevo.", 400);
  }
  if ("error" in receipt) return yapeShortcutReply(receipt.error, 400);
  const { payment } = receipt;
  try {
    if (!await isActive(key)) return unauthorized();

    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await ledgerDatabase("", { headers: { "X-Firebase-ETag": "true" } });
      const etag = response.headers.get("etag");
      if (!response.ok || !etag) throw new Error("Unable to read ledger version");
      const ledger = await response.json();
      if (!matchesStoredKeyHash(ledger?.yapeShortcutKeys?.[key.account], key.hash)) return unauthorized();
      if (payment.category && !selectableYapeCategories(ledger?.categories).includes(payment.category)) {
        return yapeShortcutReply("Ese rubro ya no está disponible. Vuelve a hacer el doble toque y elige otro.", 409);
      }
      const result = appendYapeExpenses(ledger, [payment]);
      if (!result.data) return yapeShortcutReply("Este yapeo ya se registró en Cuenta.");
      const write = await ledgerDatabase("", {
        method: "PUT", headers: { "If-Match": etag }, body: JSON.stringify(result.data),
      });
      await write.body?.cancel();
      if (write.ok) {
        if (result.imported) return yapeShortcutReply(payment.category
          ? `Yapeo guardado en ${payment.category}.` : "Yapeo guardado en Cuenta.", 201);
        return yapeShortcutReply(result.categorized
          ? `Rubro guardado: ${payment.category}.` : "Nota añadida al yapeo de Cuenta.");
      }
      if (write.status !== 412) throw new Error("Unable to save Yape shortcut expense");
    }
  } catch {
    return yapeShortcutReply("No se pudo guardar el yapeo. Reintenta con la misma constancia.", 503);
  }
  return yapeShortcutReply("El historial cambió durante el guardado. Reintenta con la misma constancia.", 503);
}

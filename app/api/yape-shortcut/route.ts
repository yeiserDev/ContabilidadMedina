import { matchesApplePayKey as matchesStoredKeyHash } from "@/lib/applePay";
import { deleteImage, uploadImage } from "@/lib/drive";
import { ledgerDatabase, ledgerDatabaseConfigured } from "@/lib/ledgerDatabase";
import { decodeYapeImage, MAX_YAPE_REQUEST_BYTES, newYapeEvidenceId, yapeEvidenceFilePrefix } from "@/lib/yapeEvidence";
import { looksLikeYapeReceipt, ocrShape, readYapeOcr, yapeOcrText } from "@/lib/yapeOcr";
import { appendYapeExpenses, AUTOMATIC_CATEGORY, UNCLASSIFIED, selectableYapeCategories } from "@/lib/yapeExpenses";
import { isPlinShortcutReceipt, parseBcpShortcutReceipt, parsePlinShortcutReceipt, parseYapeShortcutReceipt, readYapeShortcutKey, yapeShortcutReply } from "@/lib/yapeShortcut";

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
    // «Automático» va primero: repite el rubro usado antes con esa persona o comercio.
    const options = categories.includes(AUTOMATIC_CATEGORY) ? categories : [AUTOMATIC_CATEGORY, ...categories];
    return Response.json({ categories: options }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return error("No pude cargar los rubros de Cuenta. Inténtalo de nuevo.", 503);
  }
}

// Pantalla animada (public/guardado.html) que abre «Guardar gasto». Los datos van tras el #,
// que no viaja a ningún servidor. Sin `url` el atajo muestra el mensaje como notificación.
type Screen = { e: "ok" | "ya" | "error" | "duda"; m?: string; p?: string; r?: string; d?: string; x?: string };
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"];
const shortDate = (date: string) => `${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;

export async function POST(request: Request) {
  const key = readYapeShortcutKey(request.headers.get("authorization"));
  if (!key) return unauthorized();
  if (!ledgerDatabaseConfigured()) return yapeShortcutReply("Cuenta no está disponible en este momento.", 503);

  let receipt;
  // Versión 8: el atajo de un solo gesto manda texto e imagen, y aquí se decide todo.
  let oneTap = false;
  let canAsk = false;
  let image: Buffer | null = null;
  // Un 5xx no asegura que el gasto se haya quedado sin guardar: la pantalla lo dice así.
  const reply = (message: string, status = 200, screen: Screen = { e: status >= 500 ? "duda" : "error", x: message }) => oneTap
    ? Response.json({ message, url: `${new URL("/guardado.html", request.url)}#${new URLSearchParams(screen)}` },
      { status, headers: { "Cache-Control": "no-store" } })
    : yapeShortcutReply(message, status);
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (!request.body) return yapeShortcutReply("Abre la constancia original e inténtalo de nuevo.", 400);
    const reader = request.body.getReader();
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_YAPE_REQUEST_BYTES) {
          await reader.cancel();
          return yapeShortcutReply("La imagen es demasiado grande. Usa el doble toque con la constancia abierta.", 413);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    let body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body?.version === "8") {
      // Se lee como la rama BCP (versión 7), que ya reconoce Yape, Plin y BCP por su texto.
      oneTap = true;
      canAsk = typeof body.category !== "string" || !body.category.trim();
      body = { version: "7", bcpText: body.text, image: body.image, category: canAsk ? AUTOMATIC_CATEGORY : body.category };
    }
    if (body?.version === "6" || body?.version === "7") {
      image = decodeYapeImage(body.image);
      if (!image) return yapeShortcutReply("No pude leer la imagen del comprobante. Vuelve a abrir la constancia y reintenta.", 400);
    } else if (size > 4096) {
      return yapeShortcutReply("Usa una sola constancia de Yape.", 413);
    }
    // Un yapeo puede llegar por la rama BCP del atajo (ver lib/yapeOcr.ts): se lee como Yape.
    const ocrText = body?.version === "7" && typeof body.bcpText === "string" ? yapeOcrText(body.bcpText) : "";
    const yapeViaBcp = ocrText.length <= 8000 && looksLikeYapeReceipt(ocrText);
    receipt = body?.version !== "7" ? parseYapeShortcutReceipt(body)
      : isPlinShortcutReceipt(body) ? parsePlinShortcutReceipt(body)
      : yapeViaBcp ? parseYapeShortcutReceipt({ version: "6", ...readYapeOcr(ocrText), category: body.category })
        : parseBcpShortcutReceipt(body);
    // Sin nombres ni montos: solo la forma del texto, para diagnosticar en Vercel → Logs.
    if ("error" in receipt) console.warn("yape_shortcut_rejected", {
      version: oneTap ? "8" : String(body?.version ?? ""), branch: yapeViaBcp ? "yape-via-bcp" : body?.version === "7" ? "bcp" : "yape",
      reason: receipt.error, ...(ocrText ? { shape: ocrShape(ocrText) } : {}),
    });
  } catch {
    return reply("No pude leer la constancia. Vuelve a abrirla e inténtalo de nuevo.", 400);
  }
  if ("error" in receipt) return reply(oneTap && receipt.error.startsWith("Abre una constancia BCP")
    ? "No reconocí la constancia. Ábrela completa e inténtalo de nuevo. Por ahora leo Yape, BCP y Plin de Scotiabank." : receipt.error, 400);
  const { category: requested, ...details } = receipt.payment;
  const transaction = details.bank === "plin" ? "Pago con Plin" : details.bank === "bcp" ? "Movimiento BCP" : "Yapeo";
  const person = details.recipient.replace(/[\s*]+$/, "");
  const summary = `S/ ${details.amount.toFixed(2)} · ${person}`;
  const origin = `${details.bank === "plin" ? "Plin" : details.bank === "bcp" ? "BCP" : "Yape"} · ${shortDate(details.date)}`;
  let uploadedId: string | undefined;
  let imageUrl: string | undefined;
  let discardUpload = false;
  try {
    if (!await isActive(key)) return unauthorized();

    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await ledgerDatabase("", { headers: { "X-Firebase-ETag": "true" } });
      const etag = response.headers.get("etag");
      if (!response.ok || !etag) throw new Error("Unable to read ledger version");
      const ledger = await response.json();
      if (!matchesStoredKeyHash(ledger?.yapeShortcutKeys?.[key.account], key.hash)) return unauthorized();
      const available = selectableYapeCategories(ledger?.categories);
      const automatic = requested === AUTOMATIC_CATEGORY && !available.includes(AUTOMATIC_CATEGORY);
      const payment = requested && !automatic ? { ...details, category: requested, ...(oneTap ? { restore: true } : {}) } : details;
      if (requested && !automatic && !available.includes(requested) && !(oneTap && requested === UNCLASSIFIED)) {
        return reply("Ese rubro ya no está disponible. Vuelve a hacer el doble toque y elige otro.", 409);
      }
      let result = appendYapeExpenses(ledger, [image ? { ...payment, evidence: { url: imageUrl } } : payment]);
      // Persona nueva o con rubros distintos: se pregunta antes de subir o guardar nada.
      if (canAsk && (result.needsCategory || result.removed)) {
        return Response.json({ message: result.removed
          ? `Ya lo habías registrado, pero no está en tu historial. Elige un rubro para guardarlo otra vez: ${summary}`
          : `¿Rubro para ${summary}?`, categories: [...available, UNCLASSIFIED] },
          { headers: { "Cache-Control": "no-store" } });
      }
      if (image && result.evidence === "needed") {
        const evidenceId = newYapeEvidenceId();
        const name = `${yapeEvidenceFilePrefix(evidenceId)}${payment.date}_${Date.now()}.jpg`;
        uploadedId = await uploadImage(image, "image/jpeg", name, { yapeOwner: key.account });
        discardUpload = true;
        imageUrl = "/api/comprobantes/" + evidenceId;
        result = appendYapeExpenses(ledger, [{ ...payment, evidence: { url: imageUrl } }]);
      }
      if (!result.data && oneTap && result.duplicate) {
        const { date, category, amount } = result.duplicate;
        return reply(`Ya estaba en ${category}, ${date.slice(8)}/${date.slice(5, 7)}: S/ ${Number(amount).toFixed(2)} · ${person}`, 200,
          { e: "ya", m: Number(amount).toFixed(2), p: person, r: category, d: `Búscalo el ${shortDate(date)}` });
      }
      if (!result.data) return reply(result.evidence === "present"
        ? `${transaction} ya tiene comprobante en Cuenta.` : `${transaction} ya se registró en Cuenta.`);
      const attaching = result.evidence === "attached";
      // A network failure can mask a committed PUT. Keep the file unless the write was rejected.
      if (attaching) discardUpload = false;
      const write = await ledgerDatabase("", {
        method: "PUT", headers: { "If-Match": etag }, body: JSON.stringify(result.data),
      });
      if (attaching && !write.ok) discardUpload = write.status >= 400 && write.status < 500;
      await write.body?.cancel();
      if (write.ok) {
        if (oneTap) {
          const saved: Screen = { e: "ok", m: details.amount.toFixed(2), p: person, r: result.category ?? result.duplicate?.category ?? "" };
          if (result.imported) return reply(`Guardado en ${result.category}: ${summary}`, 201, { ...saved, d: `${origin} · con captura` });
          return reply(result.categorized ? `Rubro guardado: ${requested}. ${summary}` : `Comprobante añadido: ${summary}`, 200,
            { ...saved, d: `${origin} · ${result.categorized ? "rubro actualizado" : "captura añadida"}` });
        }
        if (attaching) return reply(result.imported
          ? `${transaction}: gasto guardado en ${result.category} con comprobante.${automatic && result.category === "Por clasificar" ? " Elige su rubro en la app y la próxima vez se repetirá." : ""}` : "Comprobante añadido al gasto en Cuenta.",
        result.imported ? 201 : 200);
        if (result.imported) return reply(requested
          ? `Yapeo guardado en ${result.category}.` : "Yapeo guardado en Cuenta.", 201);
        return reply(result.categorized
          ? `Rubro guardado: ${requested}.` : "Nota añadida al yapeo de Cuenta.");
      }
      if (write.status !== 412) throw new Error("Unable to save Yape shortcut expense");
    }
  } catch {
    return reply(image
      ? "No se pudo confirmar el guardado del comprobante. Reintenta con la misma constancia."
      : "No se pudo guardar el yapeo. Reintenta con la misma constancia.", 503);
  } finally {
    if (uploadedId && discardUpload) await deleteImage(uploadedId).catch(() => undefined);
  }
  return reply("El historial cambió durante el guardado. Reintenta con la misma constancia.", 503);
}

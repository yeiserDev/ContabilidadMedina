import { applePayReply, applePaySavedMessage, applyApplePayPayment, matchesApplePayKey, readApplePayPayment, readApplePayKey } from "@/lib/applePay";
import { ledgerDatabase, ledgerDatabaseConfigured } from "@/lib/ledgerDatabase";

export const runtime = "nodejs";
export const maxDuration = 45;

const unauthorized = () => applePayReply({ error: "Clave de Apple Pay inválida o desactivada." }, 401);

export async function POST(request: Request) {
  const key = readApplePayKey(request.headers.get("authorization"));
  if (!key) return unauthorized();
  if (!ledgerDatabaseConfigured()) return applePayReply({ error: "Apple Pay no está configurado en el servidor." }, 503);

  const reader = request.body?.getReader();
  let payment;
  let reason = "cuerpo no legible";
  try {
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        return applePayReply({ error: "La solicitud es demasiado grande." }, 413);
      }
      chunks.push(value);
    }
    const read = readApplePayPayment(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    payment = read.payment;
    reason = read.reason ?? reason;
  } catch {
    payment = null;
  }
  if (!payment) {
    // Solo el motivo, sin clave ni datos del pago: se ve en Vercel → Logs buscando apple_pay_rejected.
    console.warn("apple_pay_rejected", { reason });
    return applePayReply({ error: `No se guardó: ${reason}.` }, 400);
  }

  try {
    const keyResponse = await ledgerDatabase(`/applePayKeys/${key.account}`);
    if (!keyResponse.ok) throw new Error("Unable to read Apple Pay key");
    if (!matchesApplePayKey(await keyResponse.json(), key.hash)) return unauthorized();

    for (let attempt = 0; attempt < 4; attempt++) {
      const state = await ledgerDatabase("", { headers: { "X-Firebase-ETag": "true" } });
      const etag = state.headers.get("etag");
      if (!state.ok || !etag) throw new Error("Unable to read ledger version");
      const result = applyApplePayPayment(await state.json() ?? {}, key, payment);
      if (!result) return unauthorized();
      if (!result.data) return applePayReply({ saved: true, duplicate: true, id: result.id,
        message: applePaySavedMessage(payment.amount, payment.description, true) });
      const write = await ledgerDatabase("", {
        method: "PUT", headers: { "If-Match": etag }, body: JSON.stringify(result.data),
      });
      await write.body?.cancel();
      if (write.ok) return applePayReply({ saved: true, id: result.id,
        message: applePaySavedMessage(payment.amount, payment.description) }, 201);
      if (write.status !== 412) throw new Error("Unable to save expense");
    }
    return applePayReply({ error: "El historial cambió durante el guardado. Reintenta con los mismos datos." }, 503);
  } catch {
    return applePayReply({ error: "No se pudo guardar el pago en Firebase. Reintenta con los mismos datos." }, 503);
  }
}

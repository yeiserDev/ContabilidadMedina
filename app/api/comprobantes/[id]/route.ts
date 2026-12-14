// GET /api/comprobantes/[id]  → sirve la imagen desde tu Drive (proxy).
// Hace que <img src> funcione de forma fiable, sin los problemas de los
// enlaces directos de Drive. Las fileId de Drive son largas e inadivinables.
import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { fetchImage, deleteImage, findYapeReceipt } from "@/lib/drive";
import { verifyEmailUser, type FirebaseToken } from "@/lib/verifyToken";
import { digest } from "@/lib/applePay";
import { isYapeEvidenceId, openLegacyYapeEvidence, yapeEvidenceFilePrefix } from "@/lib/yapeEvidence";
import { isAllowedYapeAccount, isAllowedYapeEvidenceAccount } from "@/lib/yapeShortcut";

export const runtime = "nodejs";

const privateHeaders = { "Cache-Control": "private, no-store" };
const receiptPreviews = new WeakMap<Buffer, ReturnType<typeof receiptPreview>>();

async function receiptPreview(original: { data: Buffer; mimeType: string }) {
  try {
    const data = await sharp(original.data, { limitInputPixels: 30_000_000 })
      .autoOrient()
      .resize({ width: 480, height: 1200, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78, effort: 2 })
      .toBuffer();
    if (data.length < original.data.length) return { data, mimeType: "image/webp" };
  } catch {
    // Keep image formats that cannot be converted readable in the details view.
  }
  return original;
}

function getReceiptPreview(original: Parameters<typeof receiptPreview>[0]) {
  const cached = receiptPreviews.get(original.data);
  if (cached) return cached;
  const preview = receiptPreview(original);
  receiptPreviews.set(original.data, preview);
  return preview;
}

async function resolveYapeFile(id: string, user: FirebaseToken, intent: "view" | "delete") {
  if (!user.sub) return null;
  const owner = digest(user.sub);
  const legacy = openLegacyYapeEvidence(id, owner);
  if (legacy) return legacy;
  if (!/^yape~(?:1~[\w-]{40,300}|2~[\w-]{32})$/.test(id)) return null;
  const file = await findYapeReceipt(yapeEvidenceFilePrefix(id));
  if (!file) return null;
  if (file.owner === owner) return file.id;
  const allowed = intent === "view" ? isAllowedYapeEvidenceAccount(user.email) : !file.owner && isAllowedYapeAccount(user.email);
  return allowed ? file.id : null;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!id) return new NextResponse("No encontrado", { status: 404 });
  const privateYape = isYapeEvidenceId(id);
  try {
    let fileId = id;
    if (privateYape) {
      const user = await verifyEmailUser(_req.headers.get("authorization"));
      if (!user?.sub) return new NextResponse("Inicia sesión para ver el comprobante.", { status: 401, headers: privateHeaders });
      const opened = await resolveYapeFile(id, user, "view");
      if (!opened) return new NextResponse("No puedes abrir este comprobante con esta cuenta.", { status: 403, headers: privateHeaders });
      fileId = opened;
    }
    const original = await fetchImage(fileId);
    if (privateYape) {
      const { data, mimeType } = new URL(_req.url).searchParams.get("preview") === "1"
        ? await getReceiptPreview(original) : original;
      return new NextResponse(new Uint8Array(data), {
        headers: { ...privateHeaders, "Content-Type": mimeType, "X-Content-Type-Options": "nosniff" },
      });
    }
    const { data, mimeType } = original;
    const etag = `"${id}-${data.length}"`;
    const ifNoneMatch = _req.headers.get("if-none-match");
    if (ifNoneMatch === etag) {
      return new NextResponse(null, { status: 304 });
    }
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Cache-Control": "public, max-age=31536000, immutable",
        "ETag": etag,
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (e) {
    if (privateYape) {
      const code = (e as { code?: number })?.code;
      console.warn("yape_evidence_read_failed", typeof code === "number" ? code : "unavailable");
      return new NextResponse("No se pudo cargar el comprobante.", { status: code === 404 ? 404 : 503, headers: privateHeaders });
    }
    console.error("Error sirviendo comprobante:", e);
    return new NextResponse("No encontrado", { status: 404 });
  }
}

// DELETE /api/comprobantes/[id]  → borra el archivo de tu Drive.
// Requiere sesión de email (mismo guardia que la subida).
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await verifyEmailUser(req.headers.get("authorization"));
  if (!user?.sub) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const { id } = await params;
  if (!id) return NextResponse.json({ error: "Falta id" }, { status: 400 });
  try {
    const fileId = isYapeEvidenceId(id) ? await resolveYapeFile(id, user, "delete") : id;
    if (!fileId) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
    await deleteImage(fileId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("Error borrando comprobante:", e);
    return NextResponse.json({ error: "No se pudo borrar" }, { status: 500 });
  }
}

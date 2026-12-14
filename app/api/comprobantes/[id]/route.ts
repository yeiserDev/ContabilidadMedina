// GET /api/comprobantes/[id]  → sirve la imagen desde tu Drive (proxy).
// Hace que <img src> funcione de forma fiable, sin los problemas de los
// enlaces directos de Drive. Las fileId de Drive son largas e inadivinables.
import { NextResponse, type NextRequest } from "next/server";
import { fetchImage, deleteImage } from "@/lib/drive";
import { verifyEmailUser } from "@/lib/verifyToken";
import { digest } from "@/lib/applePay";
import { openYapeEvidence, YAPE_EVIDENCE_PREFIX } from "@/lib/yapeEvidence";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!id) return new NextResponse("No encontrado", { status: 404 });
  const privateYape = id.startsWith(YAPE_EVIDENCE_PREFIX);
  let fileId = id;
  if (privateYape) {
    const headers = { "Cache-Control": "private, no-store" };
    const user = await verifyEmailUser(_req.headers.get("authorization"));
    if (!user?.sub) return new NextResponse("Inicia sesión para ver el comprobante", { status: 401, headers });
    const opened = openYapeEvidence(id, digest(user.sub));
    if (!opened) return new NextResponse("No encontrado", { status: 404, headers });
    fileId = opened;
  }

  try {
    const { data, mimeType } = await fetchImage(fileId);
    if (privateYape) return new NextResponse(new Uint8Array(data), {
      headers: { "Content-Type": mimeType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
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
  const fileId = id.startsWith(YAPE_EVIDENCE_PREFIX) ? openYapeEvidence(id, digest(user.sub)) : id;
  if (!fileId) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  try {
    await deleteImage(fileId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("Error borrando comprobante:", e);
    return NextResponse.json({ error: "No se pudo borrar" }, { status: 500 });
  }
}

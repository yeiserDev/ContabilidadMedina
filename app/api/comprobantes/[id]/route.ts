// GET /api/comprobantes/[id]  → sirve la imagen desde tu Drive (proxy).
// Hace que <img src> funcione de forma fiable, sin los problemas de los
// enlaces directos de Drive. Las fileId de Drive son largas e inadivinables.
import { NextResponse, type NextRequest } from "next/server";
import { fetchImage, deleteImage } from "@/lib/drive";
import { verifyEmailUser, type FirebaseToken } from "@/lib/verifyToken";
import { digest } from "@/lib/applePay";
import { ledgerDatabase } from "@/lib/ledgerDatabase";
import { openYapeEvidence, YAPE_EVIDENCE_PREFIX } from "@/lib/yapeEvidence";
import { isAllowedYapeAccount } from "@/lib/yapeShortcut";

export const runtime = "nodejs";

const privateHeaders = { "Cache-Control": "private, no-store" };

async function resolveYapeFile(id: string, user: FirebaseToken) {
  if (!user.sub) return null;
  const owner = digest(user.sub);
  const ownFile = openYapeEvidence(id, owner);
  if (ownFile || !isAllowedYapeAccount(user.email)) return ownFile;

  // The ledger is shared by the accounts authorized to configure its Yape shortcut.
  const keys = await ledgerDatabase("/yapeShortcutKeys");
  if (!keys.ok) throw new Error("Yape accounts unavailable");
  for (const account of Object.keys(await keys.json() ?? {})) {
    if (account === owner || !/^[a-f0-9]{64}$/.test(account)) continue;
    const file = openYapeEvidence(id, account);
    if (file) return file;
  }
  return null;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!id) return new NextResponse("No encontrado", { status: 404 });
  const privateYape = id.startsWith(YAPE_EVIDENCE_PREFIX);
  try {
    let fileId = id;
    if (privateYape) {
      const user = await verifyEmailUser(_req.headers.get("authorization"));
      if (!user?.sub) return new NextResponse("Inicia sesión para ver el comprobante.", { status: 401, headers: privateHeaders });
      const opened = await resolveYapeFile(id, user);
      if (!opened) return new NextResponse("No puedes abrir este comprobante con esta cuenta.", { status: 403, headers: privateHeaders });
      fileId = opened;
    }
    const { data, mimeType } = await fetchImage(fileId);
    if (privateYape) return new NextResponse(new Uint8Array(data), {
      headers: { ...privateHeaders, "Content-Type": mimeType, "X-Content-Type-Options": "nosniff" },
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
    const fileId = id.startsWith(YAPE_EVIDENCE_PREFIX) ? openYapeEvidence(id, digest(user.sub)) : id;
    if (!fileId) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
    await deleteImage(fileId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("Error borrando comprobante:", e);
    return NextResponse.json({ error: "No se pudo borrar" }, { status: 500 });
  }
}

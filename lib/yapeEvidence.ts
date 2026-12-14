import { createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";

export const MAX_YAPE_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_YAPE_REQUEST_BYTES = Math.ceil(MAX_YAPE_IMAGE_BYTES / 3) * 4 + 4096;
const LEGACY_PREFIX = "yape~1~";

export const isYapeEvidenceId = (id: string) => id.startsWith(LEGACY_PREFIX) || id.startsWith("yape~2~");
export const newYapeEvidenceId = () => "yape~2~" + randomBytes(24).toString("base64url");

export function yapeEvidenceFilePrefix(id: string) {
  return "yape_receipt_" + createHash("sha256").update(id).digest("hex") + "_";
}

export function decodeYapeImage(value: unknown) {
  if (typeof value !== "string" || value.length > Math.ceil(MAX_YAPE_IMAGE_BYTES / 3) * 4
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const image = Buffer.from(value, "base64");
  if (image.length < 8 || image.length > MAX_YAPE_IMAGE_BYTES || image.toString("base64") !== value
    || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff
    || image.at(-2) !== 0xff || image.at(-1) !== 0xd9) return null;
  return image;
}

function evidenceKey() {
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  if (!secret) throw new Error("Drive credentials unavailable");
  return createHmac("sha256", secret).update("conta-medina-yape-evidence-v1").digest();
}

export function openLegacyYapeEvidence(id: string, owner: string) {
  if (!id.startsWith(LEGACY_PREFIX)) return null;
  const token = id.slice(LEGACY_PREFIX.length);
  if (!/^[\w-]{40,300}$/.test(token)) return null;
  const bytes = Buffer.from(token, "base64url");
  try {
    const decipher = createDecipheriv("aes-256-gcm", evidenceKey(), bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(owner));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const fileId = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
    return /^[\w-]+$/.test(fileId) ? fileId : null;
  } catch {
    return null;
  }
}

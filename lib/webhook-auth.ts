import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyHmac(
  rawBody: string,
  secret: string,
  signatureHeader?: string | null,
): boolean {
  if (!signatureHeader) return false;

  const expected = `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  return a.length === b.length && timingSafeEqual(a, b);
}

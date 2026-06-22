/**
 * Canonical JSON serialization — MUST match lib/crypto.ts in the mobile app
 * and backend/src/services/crypto_verify.py so patient signatures verify
 * identically across the stack.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

export function canonicalMessageBytes(payload: unknown): Buffer {
  return Buffer.from(canonicalJson(payload), "utf8");
}

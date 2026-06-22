/**
 * Dependency-free base64 → bytes decoding.
 *
 * Supabase Storage's `.upload()` does not handle React Native `Blob`/`File`/
 * `FormData` reliably, so the documented approach is to hand it an
 * `ArrayBuffer`/`Uint8Array` decoded from the file's base64 contents. We decode
 * here without pulling in `base64-arraybuffer` (no `atob` exists in RN either).
 */

const BASE64_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const LOOKUP = (() => {
  const table = new Uint8Array(256);
  for (let i = 0; i < BASE64_CHARS.length; i += 1) {
    table[BASE64_CHARS.charCodeAt(i)] = i;
  }
  return table;
})();

const BASE64_ENCODE =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Encode bytes to a base64 string (no padding when length is a multiple of 3). */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let result = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const triple = (a << 16) | (b << 8) | c;
    result += BASE64_ENCODE[(triple >> 18) & 63];
    result += BASE64_ENCODE[(triple >> 12) & 63];
    result += i + 1 < bytes.length ? BASE64_ENCODE[(triple >> 6) & 63] : "=";
    result += i + 2 < bytes.length ? BASE64_ENCODE[triple & 63] : "=";
  }
  return result;
}

/** Decode a base64 string (optionally with a `data:...;base64,` prefix) to bytes. */
export function base64ToUint8Array(input: string): Uint8Array {
  const base64 = input.includes(",") ? input.slice(input.indexOf(",") + 1) : input;
  const len = base64.length;

  let byteLength = Math.floor((len * 3) / 4);
  if (base64[len - 1] === "=") byteLength -= 1;
  if (base64[len - 2] === "=") byteLength -= 1;

  const bytes = new Uint8Array(byteLength);
  let p = 0;

  for (let i = 0; i < len; i += 4) {
    const e1 = LOOKUP[base64.charCodeAt(i)];
    const e2 = LOOKUP[base64.charCodeAt(i + 1)];
    const e3 = LOOKUP[base64.charCodeAt(i + 2)];
    const e4 = LOOKUP[base64.charCodeAt(i + 3)];

    if (p < byteLength) bytes[p++] = (e1 << 2) | (e2 >> 4);
    if (p < byteLength) bytes[p++] = ((e2 & 15) << 4) | (e3 >> 2);
    if (p < byteLength) bytes[p++] = ((e3 & 3) << 6) | (e4 & 63);
  }

  return bytes;
}

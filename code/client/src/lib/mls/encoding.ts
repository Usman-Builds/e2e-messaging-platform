export type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export const utf8 = (value: string): Bytes =>
  new Uint8Array(encoder.encode(value));
export const fromUtf8 = (bytes: Uint8Array) => decoder.decode(bytes);

export const copy = (bytes: Uint8Array): Bytes => new Uint8Array(bytes);

export const random = (length: number): Bytes =>
  globalThis.crypto.getRandomValues(new Uint8Array(length));

export function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function unbase64(text: string): Bytes {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Zero padding after a 4 byte length, so ciphertext sizes reveal only a bucket. */
export function pad(data: Uint8Array): Bytes {
  const needed = data.length + 4;
  // small messages share one size; larger ones lose at most an eighth
  let size = 256;
  if (needed > size) {
    const step = 2 ** Math.max(8, Math.floor(Math.log2(needed)) - 3);
    size = Math.ceil(needed / step) * step;
  }
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, data.length);
  out.set(data, 4);
  return out;
}

export function unpad(padded: Uint8Array): Bytes {
  if (padded.length < 4) throw new Error("Malformed padding");
  const length = new DataView(padded.buffer, padded.byteOffset).getUint32(0);
  if (length > padded.length - 4) throw new Error("Malformed padding");
  return copy(padded.subarray(4, 4 + length));
}

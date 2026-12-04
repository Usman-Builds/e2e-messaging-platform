import apiClient from "../endpoints/api";
import { ENDPOINTS } from "../endpoints/endpoints";
import type { Attachment, MessageType } from "../types/api";
import { decryptFile, encryptFile } from "./files";
import { fileCache } from "./messaging/browser";

// must not exceed the server's MAX_UPLOAD_MB
const MAX_FILE_MB = Number(process.env.NEXT_PUBLIC_MAX_FILE_MB) || 25;
export const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024 - 1024;

export function typeFor(mime: string): MessageType {
  if (mime.startsWith("image/")) return "IMAGE";
  if (mime.startsWith("video/")) return "VIDEO";
  if (mime.startsWith("audio/")) return "AUDIO";
  return "FILE";
}

async function thumbnail(file: Blob): Promise<ArrayBuffer | undefined> {
  if (!file.type.startsWith("image/")) return undefined;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 320 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.75),
    );
    return blob?.arrayBuffer();
  } catch {
    return undefined;
  }
}

/** Encrypts in the browser, then uploads only ciphertext. */
export async function uploadEncrypted(
  file: Blob,
  name: string,
): Promise<Attachment> {
  if (file.size > MAX_FILE_BYTES) throw new Error(`Files can be up to ${MAX_FILE_MB} MB`);
  const sealed = await encryptFile(
    await file.arrayBuffer(),
    await thumbnail(file),
    MAX_FILE_BYTES + 1024,
  );
  const form = new FormData();
  form.append("file", new Blob([sealed.data]), "blob");
  if (sealed.preview) {
    form.append("preview", new Blob([sealed.preview]), "preview");
  }
  const { data } = await apiClient.post(ENDPOINTS.MEDIA.UPLOAD, form, {
    timeout: 120_000,
  });
  return {
    mediaId: data.id,
    key: sealed.key,
    iv: sealed.iv,
    previewIv: sealed.previewIv,
    name,
    mime: file.type || "application/octet-stream",
    size: file.size,
    padded: true,
  };
}

/**
 * The server keeps uploads for a limited time, so the (still encrypted) bytes
 * of anything opened here are kept on the device.
 */
async function ciphertext(userId: number, path: string) {
  const cache = await globalThis.caches?.open(fileCache(userId));
  const hit = await cache?.match(path);
  if (hit) return hit.arrayBuffer();
  const { data } = await apiClient.get<ArrayBuffer>(path, {
    responseType: "arraybuffer",
    timeout: 120_000,
  });
  await cache?.put(path, new Response(data.slice(0))).catch(() => undefined);
  return data;
}

/** Types that are safe to render from a blob URL; others download only. */
const INLINE = /^(image\/(png|jpe?g|gif|webp|avif)|video\/|audio\/)/;

export async function downloadDecrypted(
  userId: number,
  attachment: Attachment,
  variant: "file" | "preview" = "file",
): Promise<Blob> {
  const preview = variant === "preview" && !!attachment.previewIv;
  const data = await ciphertext(
    userId,
    ENDPOINTS.MEDIA.FILE(attachment.mediaId, preview ? "preview" : "download"),
  );
  const plain = await decryptFile(
    data,
    attachment.key,
    preview ? attachment.previewIv! : attachment.iv,
    preview ? "preview" : "file",
  );
  // the sender chooses the mime type, so never let a blob URL run as HTML
  const mime = preview ? "image/jpeg" : attachment.mime;
  return new Blob([plain], {
    type: INLINE.test(mime) ? mime : "application/octet-stream",
  });
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Carries history between two devices of one account, as encrypted uploads. */
export function historyTransfer(userId: number) {
  return {
    /** characters per part; each may take three bytes, under Cloudinary's cap */
    limit: Math.floor(Math.min(MAX_FILE_BYTES, 8 * 1024 * 1024) / 3),
    store: (data: Uint8Array<ArrayBuffer>) =>
      uploadEncrypted(new Blob([data]), "history"),
    fetch: async (file: Attachment) =>
      new Uint8Array(
        await (await downloadDecrypted(userId, file)).arrayBuffer(),
      ),
  };
}


import apiClient from "../endpoints/api";
import { ENDPOINTS } from "../endpoints/endpoints";

interface SignedUpload {
  url: string;
  fields: Record<string, string>;
}

/**
 * Uploads a profile picture straight to Cloudinary with a signature from the
 * API, which holds the secret. Profile pictures are not encrypted.
 */
export async function uploadProfilePicture(file: File): Promise<string> {
  const { url, fields } = (
    await apiClient.post<SignedUpload>(ENDPOINTS.MEDIA.PICTURE_SIGNATURE)
  ).data;
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append("file", file);
  // not through apiClient: our session token must not leave for another host
  const res = await fetch(url, { method: "POST", body: form });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "Upload failed");
  return data.secure_url;
}

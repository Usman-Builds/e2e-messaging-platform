// Moves encrypted files that were stored publicly at Cloudinary (before they
// were stored as "authenticated") to the private type, so they are no longer
// readable by address. The API reads both, so this can run at any time.
//
//   CLOUDINARY_CLOUD_NAME=... CLOUDINARY_API_KEY=... CLOUDINARY_API_SECRET=... \
//     node scripts/private-media.mjs            # lists what would move
//     node scripts/private-media.mjs --apply    # moves it
//
// Only raw files under "privy/" are touched. Safe to run again.
import { createHash } from "node:crypto";

const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = process.env;
if (!cloud || !key || !secret) {
  console.error("Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.");
  process.exit(1);
}
const apply = process.argv.includes("--apply");
const api = `https://api.cloudinary.com/v1_1/${cloud}`;

const sign = (params) =>
  createHash("sha1")
    .update(
      Object.keys(params)
        .sort()
        .map((k) => `${k}=${params[k]}`)
        .join("&") + secret,
    )
    .digest("hex");

async function* publicFiles() {
  let cursor;
  do {
    const url = new URL(`${api}/resources/raw/upload`);
    url.searchParams.set("prefix", "privy/");
    url.searchParams.set("max_results", "500");
    if (cursor) url.searchParams.set("next_cursor", cursor);
    const res = await fetch(url, {
      headers: { Authorization: "Basic " + Buffer.from(`${key}:${secret}`).toString("base64") },
    });
    if (!res.ok) throw new Error(`List failed: ${res.status} ${res.headers.get("x-cld-error") ?? ""}`);
    const body = await res.json();
    for (const r of body.resources) yield r.public_id;
    cursor = body.next_cursor;
  } while (cursor);
}

async function makePrivate(publicId) {
  const params = {
    from_public_id: publicId,
    to_public_id: publicId,
    type: "upload",
    to_type: "authenticated",
    timestamp: String(Math.floor(Date.now() / 1000)),
  };
  const form = new FormData();
  for (const [k, v] of Object.entries(params)) form.append(k, v);
  form.append("api_key", key);
  form.append("signature", sign(params));
  const res = await fetch(`${api}/raw/rename`, { method: "POST", body: form });
  if (!res.ok) throw new Error(`${publicId}: ${res.status} ${res.headers.get("x-cld-error") ?? ""}`);
}

let found = 0;
let moved = 0;
for await (const id of publicFiles()) {
  found++;
  if (!apply) continue;
  try {
    await makePrivate(id);
    moved++;
  } catch (err) {
    console.error(String(err));
  }
}
console.log(apply ? `Moved ${moved} of ${found} public files.` : `${found} public files found. Run with --apply to make them private.`);

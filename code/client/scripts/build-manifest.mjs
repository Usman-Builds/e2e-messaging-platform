// Prints a hash of every file the web build serves to browsers, then one hash of
// the lot, so two builds of the same commit can be compared:
//
//   BUILD_ID=<commit> NEXT_PUBLIC_API_URL=<api> npm run build
//   node scripts/build-manifest.mjs > manifest.txt
//
// Only `.next/static` is listed: it is what runs in the browser. Server-rendered
// pages and build caches are not part of what a person's browser executes.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = join(process.argv[2] ?? ".next", "static");

function* files(dir) {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else yield path;
  }
}

const lines = [];
for (const path of files(root)) {
  const hash = createHash("sha256").update(readFileSync(path)).digest("hex");
  lines.push(`${hash}  ${relative(root, path).split(sep).join("/")}`);
}
const total = createHash("sha256").update(lines.join("\n")).digest("hex");
console.log(lines.join("\n"));
console.log(`\ntotal  ${total}  (${lines.length} files)`);

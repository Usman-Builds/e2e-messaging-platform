# Comparing builds of the web client

Web delivery is the weak point of any browser-based E2EE app: whoever serves the JavaScript could serve different code. Reproducible builds let anyone check that what is served matches the public source.

## What exists

- `generateBuildId` in `Code/client/next.config.ts` fixes the build id to `BUILD_ID`, else `RENDER_GIT_COMMIT`, else `local`. Without it Next picks a random id and no two builds match.
- `Code/client/scripts/build-manifest.mjs` prints a SHA-256 of every file in `.next/static` (everything the browser runs), then one hash of the list.

## How to check a build

```
git checkout <commit>
cd Code/client
npm ci
BUILD_ID=<commit> NEXT_PUBLIC_API_URL=<the API's address> npm run build
node scripts/build-manifest.mjs
```

The last line is the total. Two builds of one commit agree if the totals match. `NEXT_PUBLIC_API_URL` is compiled into the code, so it must be the same.

## What was tested

Two clean builds (`.next` deleted) of one commit, on one Windows machine, gave 70 files and the same total hash.

## What is not shown

- Builds on **different machines, operating systems or Node versions** have not been compared. Next, its compiler and the package versions could still produce different output. Use the same Node version and `npm ci`, and expect to need fixes.
- **Nothing compares the live site yet.** Render builds on its own machines, and nobody publishes its manifest. To be useful, the manifest of each release should be published somewhere the operator cannot silently change (for example, attached to a signed git tag), and a browser extension or script should compare it with what the site serves. Neither exists.
- Only `.next/static` is covered, not the server-rendered HTML.

So this is a first step toward reproducible builds, not the finished property in `docs/E2EE.md` §13.

import { NextResponse, type NextRequest } from "next/server";

const api = new URL(
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000",
).origin;
const development = process.env.NODE_ENV !== "production";

/**
 * Limits where the app may load code from and send data to, so injected content
 * has nowhere to leak decrypted messages. Scripts run only if they carry this
 * request's nonce (or were started by one that does), so markup injected into a
 * page cannot run. Styles stay inline because the UI libraries set them.
 */
function policy(nonce: string) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://res.cloudinary.com https://lh3.googleusercontent.com",
    "media-src 'self' blob: mediastream:",
    "font-src 'self' data:",
    `connect-src 'self' ${api} ${api.replace(/^http/, "ws")} https://api.cloudinary.com`,
    // the bundler starts the call encryption worker from a blob, which is held
    // to this same policy
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = policy(nonce);
  const headers = new Headers(request.headers);
  // Next reads the nonce from the request's policy and puts it on its own scripts
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|sw.js|.*\.(?:png|svg|jpg|jpeg|gif|webp|ico)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};

/**
 * Limits where the app may load code from and send data to, so injected content
 * has nowhere to leak decrypted messages. Scripts run only if they carry this
 * request's nonce (or were started by one that does), so markup injected into a
 * page cannot run. Styles stay inline because the UI libraries set them.
 */
export function policy(nonce: string, apiOrigin: string, development: boolean) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://res.cloudinary.com https://lh3.googleusercontent.com",
    "media-src 'self' blob: mediastream:",
    "font-src 'self' data:",
    `connect-src 'self' ${apiOrigin} ${apiOrigin.replace(/^http/, "ws")} https://api.cloudinary.com`,
    // the bundler starts the call encryption worker from a blob, which is held
    // to this same policy
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * The request headers to hand to the page and the policy to serve it with. A
 * nonce or policy sent by the browser is replaced, never trusted.
 */
export function secure(
  incoming: Headers,
  apiOrigin: string,
  development: boolean,
) {
  const nonce = btoa(crypto.randomUUID());
  const csp = policy(nonce, apiOrigin, development);
  const headers = new Headers(incoming);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  return { headers, csp, nonce };
}

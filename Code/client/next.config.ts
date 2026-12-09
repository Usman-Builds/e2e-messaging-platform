import type { NextConfig } from "next";

const api = new URL(
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000",
).origin;
const development = process.env.NODE_ENV !== "production";

/**
 * Limits where the app may load code from and send data to, so injected content
 * has nowhere to leak decrypted messages. Next needs inline scripts to hydrate.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ""}`,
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

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Next names a build at random unless told otherwise, which would make two
  // builds of one commit differ. Render sets RENDER_GIT_COMMIT.
  generateBuildId: async () =>
    process.env.BUILD_ID || process.env.RENDER_GIT_COMMIT || "local",
  images: {
    // Images are loaded as they are: Cloudinary serves them already sized, and
    // the optimizer endpoint would fetch from any Cloudinary account.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=()",
          },
          ...(development
            ? []
            : [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=31536000; includeSubDomains",
                },
              ]),
        ],
      },
    ];
  },
};

export default nextConfig;

import type { NextConfig } from "next";

const development = process.env.NODE_ENV !== "production";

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

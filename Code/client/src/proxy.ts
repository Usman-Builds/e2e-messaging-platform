import { NextResponse, type NextRequest } from "next/server";
import { secure } from "./lib/csp.ts";

const api = new URL(
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000",
).origin;
const development = process.env.NODE_ENV !== "production";

export function proxy(request: NextRequest) {
  // Next reads the nonce from the request's policy and puts it on its own scripts
  const { headers, csp } = secure(request.headers, api, development);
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

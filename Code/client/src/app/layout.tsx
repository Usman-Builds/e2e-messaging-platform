import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { Toaster } from "react-hot-toast";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Privy",
  description:
    "Privy is a secure end-to-end encrypted messaging platform built for private, real-time communication with strong cryptography and modern web technologies.",
};


export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // draw under notches; the edges are padded back where there are controls
  viewportFit: "cover",
  // an on-screen keyboard shrinks the page instead of covering the composer
  interactiveWidget: "resizes-content",
};

// Pages carry a per-request nonce for their scripts, so none can be built ahead
export const dynamic = "force-dynamic";

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <Providers nonce={nonce}>
          {children}
          </Providers>
           <Toaster
          position="top-center"
          toastOptions={{
            style: {
              background: "#111",
              color: "#fff",
              border: "1px solid #333",
            },
          }}
        />
      </body>
    </html>
  );
}

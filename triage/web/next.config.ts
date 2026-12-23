import type { NextConfig } from "next";

// This app only renders UI. Cases and the investigation live in triage/server.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The default corner covers the tag's strip.
  devIndicators: { position: "bottom-right" },
  // No other site may put these pages in a frame (clickjacking).
  headers: async () => [
    {
      source: "/:path*",
      headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'none'" }],
    },
  ],
};

export default nextConfig;

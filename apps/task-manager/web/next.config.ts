import type { NextConfig } from "next";

// The web app only renders UI. All business logic lives in the Express
// services behind the gateway; no API routes or server actions here.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  // No other site may put these pages in a frame (clickjacking).
  headers: async () => [
    {
      source: "/:path*",
      headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'none'" }],
    },
  ],
  turbopack: {
    rules: {
      // Only the shared contracts need this; see the loader for why.
      "*.ts": {
        condition: { path: /shared\/src\/contracts\// },
        loaders: ["./loaders/strip-js-extension.cjs"],
      },
    },
  },
};

export default nextConfig;

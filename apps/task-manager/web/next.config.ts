import type { NextConfig } from "next";
import packageJson from "./package.json" with { type: "json" };

// The web app only renders UI. All business logic lives in the Express
// services behind the gateway; no API routes or server actions here.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Built into the browser code, which sends it with every request. A deploy can
  // set its own, such as a commit hash, to tell builds of one version apart.
  env: {
    NEXT_PUBLIC_APP_VERSION: process.env.NEXT_PUBLIC_APP_VERSION || packageJson.version,
  },
  // The container's own health check would fill the log, and looks like a visitor.
  logging: { incomingRequests: { ignore: [/^\/login\?healthcheck$/] } },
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

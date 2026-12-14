import type { NextConfig } from "next";

// The web app only renders UI. All business logic lives in the Express
// services behind the gateway; no API routes or server actions here.
const nextConfig: NextConfig = {
  reactStrictMode: true,
};

export default nextConfig;

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["oracledb", "mongodb"],
};

export default nextConfig;

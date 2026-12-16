import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["oracledb", "mongodb"],
  images: { localPatterns: [{ pathname: "/images/**" }] },
};

export default nextConfig;

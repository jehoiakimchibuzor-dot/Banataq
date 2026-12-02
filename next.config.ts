import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@supabase/supabase-js"],
  // Keep the dev overlay badge out of demo screenshots.
  devIndicators: false,
};

export default nextConfig;

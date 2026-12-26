import type { NextConfig } from "next";

const githubPages = process.env.GITHUB_PAGES === "true";

const nextConfig: NextConfig = {
  ...(githubPages
    ? {
        output: "export",
        basePath: "/portfolio-website",
        assetPrefix: "/portfolio-website/",
      }
    : {}),
  agentRules: false,
  devIndicators: false,
};

export default nextConfig;

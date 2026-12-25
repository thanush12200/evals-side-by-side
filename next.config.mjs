import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: "export",
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_VERSION: version },
  // Where the finished site goes, when it is not "out". The browser tests build a second site.
  ...(process.env.SITE_DIR ? { distDir: process.env.SITE_DIR } : {}),
};

export default nextConfig;

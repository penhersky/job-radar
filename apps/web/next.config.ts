import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

// Local dev reads the single repo-root .env; the host (Netlify) injects real env vars instead.
const rootEnv = resolve(process.cwd(), "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  transpilePackages: [
    "@job-radar/core",
    "@job-radar/config",
    "@job-radar/db",
    "@job-radar/adapters",
    "@job-radar/notify",
  ],
  serverExternalPackages: ["postgres"],
};

export default nextConfig;

import type { NextConfig } from 'next';
import { resolve } from 'node:path';

// Load monorepo root .env before Next.js reads config
// ensures NEXT_PUBLIC_* vars are in process.env when Turbopack compiles
try { process.loadEnvFile(resolve(__dirname, '../../.env')) } catch {}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
};

export default nextConfig;

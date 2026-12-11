import type { NextConfig } from 'next';
import { fileURLToPath } from 'node:url';
import { loadEnvFiles } from '@news/core/env-file';

// Кореневий .env монорепо (apps/web/.env* Next.js читає сам і вони мають пріоритет).
loadEnvFiles([fileURLToPath(new URL('../../.env', import.meta.url))]);

const nextConfig: NextConfig = {
  output: 'standalone',
  // монорепо: трасуємо залежності від кореня, щоб standalone-збірка включала packages/core
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  transpilePackages: ['@news/core'],
  async headers() {
    return [{ source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }, { key: 'Service-Worker-Allowed', value: '/' }] }];
  },
};

export default nextConfig;

import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Workspace packages ship TypeScript source; Next compiles them like app code.
  transpilePackages: ['@ideascope/core', '@ideascope/shared'],
};

export default config;

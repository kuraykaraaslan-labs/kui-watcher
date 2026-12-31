import type { NextConfig } from 'next';

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@kuraykaraaslan/kui-react'],
  serverExternalPackages: ['typeorm', 'pg'],
  // TypeORM tells entities apart by class name; minified, they would all be called the same. Checked in libs/typeorm.
  experimental: { serverMinification: false },
  headers: async () => [{ source: '/:path*', headers: securityHeaders }],
};

export default nextConfig;

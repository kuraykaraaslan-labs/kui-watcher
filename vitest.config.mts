import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const root = new URL('./', import.meta.url).pathname;
const alias = { '@': root.replace(/\/$/, ''), 'server-only': `${root}tests/server-only.ts` };

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: 'unit',
          environment: 'jsdom',
          setupFiles: ['./tests/setup.unit.ts'],
          // Only against tests that hang: a busy computer needs more than the usual five seconds.
          testTimeout: 15_000,
          include: ['**/*.test.{ts,tsx}'],
          exclude: ['node_modules/**', '.next/**', '**/*.integration.test.ts'],
          // Its files import 'next/navigation' without an extension, which only Vite resolves.
          server: { deps: { inline: ['@kuraykaraaslan/kui-react'] } },
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'integration',
          environment: 'node',
          globalSetup: ['./tests/global.integration.ts'],
          setupFiles: ['./tests/setup.integration.ts'],
          include: ['**/*.integration.test.ts'],
          exclude: ['node_modules/**', '.next/**'],
          fileParallelism: false,
          testTimeout: 20_000,
        },
      },
    ],
  },
});

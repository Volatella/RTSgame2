import { defineConfig } from 'vite';

export default defineConfig({
  server: { open: false },
  build: { target: 'es2022' },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60000,
  },
} as any);

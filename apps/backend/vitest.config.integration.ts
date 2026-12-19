import { defineConfig } from 'vitest/config';
import { SCRATCH_DATABASE_URL, TEST_JWT_SECRET } from './test/integration/scratch.js';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/integration/**/*.spec.ts'],
    env: {
      DATABASE_URL: SCRATCH_DATABASE_URL,
      JWT_ACCESS_SECRET: TEST_JWT_SECRET,
      JWT_ACCESS_EXPIRY: '15m',
      NODE_ENV: 'test',
    },
    globalSetup: ['./test/integration/global-setup.ts'],
  },
});

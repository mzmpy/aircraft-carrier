import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    // Worker threads avoid child-process forks denied by this Windows sandbox.
    pool: 'threads',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    passWithNoTests: true,
    testTimeout: 20000,
    hookTimeout: 20000,
    clearMocks: true,
  },
});

import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

// Merges vite.config so tests get the same async-to-flow transform as the build.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      // No DOM on purpose: a test needing window is reaching past a service.
      environment: 'node',
      globals: true,
      include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    },
  }),
);

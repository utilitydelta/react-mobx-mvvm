import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

// Merge with vite.config so tests run through the SAME transform pipeline as the dev/prod build.
// In particular: the @babel/plugin-transform-async-to-generator (module="mobx", method="flow")
// transform must apply in tests too, otherwise async store methods behave differently between
// build and test environments, and INVARIANTS rule 14 (no runInAction in async methods) silently
// fails in unit tests.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      globals: true,
      include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    },
  }),
);

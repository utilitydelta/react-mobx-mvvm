import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config.ts';

// Stryker runs without the DST properties: they are slow per mutant and a separate oracle.
// Instrumented tests run slower than plain ones, so they get a longer timeout.
export default mergeConfig(
  base,
  defineConfig({
    test: { exclude: ['**/node_modules/**', '**/*.dst.test.ts'], testTimeout: 60000 },
  }),
);

import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config.ts';

// Stryker runs without the DST properties: they are slow per mutant and a separate oracle.
export default mergeConfig(
  base,
  defineConfig({ test: { exclude: ['**/node_modules/**', '**/*.dst.test.ts'] } }),
);

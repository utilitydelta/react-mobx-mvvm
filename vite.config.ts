import { gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

// Raise it on purpose, in the commit that needs it.
const JS_BUDGET_KB = 100;

const jsBudget: Plugin = {
  name: 'js-budget',
  apply: 'build',
  writeBundle(_, bundle) {
    const code = Object.values(bundle).flatMap((f) => (f.type === 'chunk' ? [f.code] : []));
    const kb = code.reduce((sum, c) => sum + gzipSync(c).length, 0) / 1000;
    if (kb > JS_BUDGET_KB) {
      this.error(`JS is ${kb.toFixed(1)} kB gzipped, over the ${JS_BUDGET_KB} kB budget`);
    }
  },
};

// Load-bearing: compiles every async function under src/ to a MobX flow (INVARIANTS rule 14).
// Losing it fails silently; src/app/asyncFlow.contract.test.ts guards it.
export default defineConfig({
  plugins: [
    react(),
    babel({
      plugins: [['@babel/plugin-transform-async-to-generator', { module: 'mobx', method: 'flow' }]],
    }),
    tailwindcss(),
    jsBudget,
  ],
  // strictPort: the debugger in .vscode/launch.json expects 5173.
  server: {
    port: 5173,
    strictPort: true,
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    sourcemap: true,
  },
});

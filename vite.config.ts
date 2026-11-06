import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

// Load-bearing: compiles every async function under src/ to a MobX flow (INVARIANTS rule 14).
// Losing it fails silently; src/app/asyncFlow.contract.test.ts guards it.
export default defineConfig({
  plugins: [
    react(),
    babel({
      plugins: [['@babel/plugin-transform-async-to-generator', { module: 'mobx', method: 'flow' }]],
    }),
    tailwindcss(),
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

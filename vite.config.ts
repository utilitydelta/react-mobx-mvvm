import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

// @babel/plugin-transform-async-to-generator with module="mobx", method="flow" rewrites async
// store methods as MobX flows. Post-await mutations are tracked automatically. INVARIANTS rule 14.
//
// It runs as a standalone plugin, not through react()'s `babel` option: plugin-react 6 dropped
// Babel entirely (Oxc handles Fast Refresh now) and points at @rolldown/plugin-babel instead.
// src/app/asyncFlow.contract.test.ts is the guard that this transform is actually applied.
export default defineConfig({
  plugins: [
    react(),
    babel({
      plugins: [['@babel/plugin-transform-async-to-generator', { module: 'mobx', method: 'flow' }]],
    }),
    tailwindcss(),
  ],
  // strictPort so a busy 5173 fails loudly. The default is to drift to 5174 and keep going, which
  // leaves the debugger in .vscode/launch.json attached to a URL nothing is serving.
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

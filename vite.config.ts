import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

// @babel/plugin-transform-async-to-generator with module="mobx", method="flow" rewrites async
// store methods as MobX flows. Post-await mutations are tracked automatically. INVARIANTS rule 14.
export default defineConfig({
  plugins: [
    react({
      babel: {
        plugins: [
          ['@babel/plugin-transform-async-to-generator', { module: 'mobx', method: 'flow' }],
        ],
      },
    }),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    sourcemap: true,
  },
});

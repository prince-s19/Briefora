import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: {
        name: 'Briefora',
        short_name: 'Briefora',
        description:
          'Turn messy client requests into verified briefs with Confirmed, Unclear, and Missing points.',
        start_url: '/',
        display: 'standalone',
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,json}'],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/@astryxdesign/')) {
            return 'astryx-vendor';
          }
          if (id.includes('node_modules/framer-motion/') || id.includes('node_modules/gsap/')) {
            return 'motion-vendor';
          }
          if (id.includes('node_modules/voice-glow/') || id.includes('node_modules/border-beam/')) {
            return 'effects-vendor';
          }
          if (id.includes('node_modules/dexie/') || id.includes('node_modules/zod/')) {
            return 'data-vendor';
          }
          return undefined;
        },
      },
    },
  },
});

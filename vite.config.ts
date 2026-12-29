import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { createAiHandler, type ProxyEnv } from './api/ai';
import { createConfidenceHandler } from './api/confidence';

/**
 * Local Vite dev middleware forwarding POST /api/ai and POST /api/confidence to the exact
 * serverless handlers used in production on Vercel (never exposes non-VITE_ secrets to client).
 */
function brieforaLocalApiPlugin(serverEnv: Record<string, string>): Plugin {
  const buildProxyEnv = (): ProxyEnv => {
    const env: ProxyEnv = {};
    const read = (key: keyof ProxyEnv): string | undefined => {
      const value = process.env[key] ?? serverEnv[key];
      return value !== undefined && value.length > 0 ? value : undefined;
    };
    const geminiKey = read('GEMINI_API_KEY');
    const geminiModel = read('GEMINI_MODEL');
    const groqKey = read('GROQ_API_KEY');
    const groqModel = read('GROQ_MODEL');
    const layaUrl = read('LAYA_API_URL');
    const layaKey = read('LAYA_API_KEY');
    const layaModel = read('LAYA_MODEL');
    const jevUrl = read('JEV_API_URL');
    const jevKey = read('JEV_API_KEY');
    const jevModel = read('JEV_MODEL');
    const rateLimit = read('RATE_LIMIT_PER_MINUTE');

    if (geminiKey !== undefined) env.GEMINI_API_KEY = geminiKey;
    if (geminiModel !== undefined) env.GEMINI_MODEL = geminiModel;
    if (groqKey !== undefined) env.GROQ_API_KEY = groqKey;
    if (groqModel !== undefined) env.GROQ_MODEL = groqModel;
    if (layaUrl !== undefined) env.LAYA_API_URL = layaUrl;
    if (layaKey !== undefined) env.LAYA_API_KEY = layaKey;
    if (layaModel !== undefined) env.LAYA_MODEL = layaModel;
    if (jevUrl !== undefined) env.JEV_API_URL = jevUrl;
    if (jevKey !== undefined) env.JEV_API_KEY = jevKey;
    if (jevModel !== undefined) env.JEV_MODEL = jevModel;
    if (rateLimit !== undefined) env.RATE_LIMIT_PER_MINUTE = rateLimit;
    return env;
  };

  const aiHandler = createAiHandler({ env: buildProxyEnv() });
  const confidenceHandler = createConfidenceHandler({ env: buildProxyEnv() });

  const registerRoutes = (server: ViteDevServer) => {
    server.middlewares.use((req, res, next) => {
      const rawUrl = req.url ?? '';
      const pathname = rawUrl.split('?')[0];
      const handler =
        pathname === '/api/ai'
          ? aiHandler
          : pathname === '/api/confidence'
            ? confidenceHandler
            : null;

      if (!handler) {
        next();
        return;
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;
      const maxReadBytes = 40_000;
      let isTooLarge = false;

      req.on('data', (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > maxReadBytes) {
          isTooLarge = true;
          return;
        }
        chunks.push(chunk);
      });

      req.on('end', () => {
        if (isTooLarge) {
          res.statusCode = 413;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              error: 'Request body exceeds 40,000 bytes',
              code: 'bad_request',
            }),
          );
          return;
        }
        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers)) {
          if (typeof value === 'string') {
            headers.set(key, value);
          } else if (Array.isArray(value)) {
            headers.set(key, value.join(', '));
          }
        }
        const method = req.method ?? 'GET';
        const requestInit: RequestInit = { method, headers };
        if (method !== 'GET' && method !== 'HEAD') {
          const bodyBuffer = Buffer.concat(chunks);
          requestInit.body = new Uint8Array(bodyBuffer);
        }

        const host = req.headers.host ?? '127.0.0.1:5173';
        const webRequest = new Request(`http://${host}${rawUrl}`, requestInit);

        void handler(webRequest)
          .then(async (webResponse) => {
            res.statusCode = webResponse.status;
            webResponse.headers.forEach((value, key) => {
              res.setHeader(key, value);
            });
            const body = Buffer.from(await webResponse.arrayBuffer());
            res.end(body);
          })
          .catch(() => {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Local API proxy error', code: 'upstream_failed' }));
          });
      });

      req.on('error', () => {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'Unable to read request', code: 'bad_request' }));
      });
    });
  };

  return {
    name: 'briefora-local-api-proxy',
    configureServer: registerRoutes,
  };
}

export default defineConfig(({ mode }) => {
  const serverEnv = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [
      react(),
      tailwindcss(),
      brieforaLocalApiPlugin(serverEnv),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        manifest: {
          id: '/',
          name: 'Briefora',
          short_name: 'Briefora',
          description:
            'Turn messy client requests into verified briefs with Confirmed, Unclear, and Missing points.',
          start_url: '/',
          display: 'standalone',
          categories: ['business', 'productivity'],
          theme_color: '#ffffff',
          background_color: '#ffffff',
          shortcuts: [
            {
              name: 'New Chat',
              short_name: 'Chat',
              url: '/#/chat',
            },
            {
              name: 'All Projects',
              short_name: 'Projects',
              url: '/#/projects',
            },
          ],
          icons: [
            {
              src: '/favicon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/favicon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/favicon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/favicon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,json,webp}'],
          // Keep PNG/dark-favicon fallback files on disk and served over HTTP without bloating SW precache.
          globIgnores: [
            'assets/brand/*.png',
            'assets/fonts/*.ttf',
            'assets/video/*.mp4',
            'favicon-dark-*.png',
          ],
          // Never hijack direct API or media file navigations with the SPA index.html fallback.
          navigateFallbackDenylist: [/^\/api\//, /^\/assets\/video\//, /\.mp4$/i],
          skipWaiting: true,
          clientsClaim: true,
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
            if (id.includes('node_modules/framer-motion/') || id.includes('node_modules/gsap/')) {
              return 'motion-vendor';
            }
            if (
              id.includes('node_modules/voice-glow/') ||
              id.includes('node_modules/border-beam/')
            ) {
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
  };
});

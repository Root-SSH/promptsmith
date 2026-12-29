import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { proxyHandler, readBody } from './api/_proxy.js';

/**
 * Local equivalent of api/proxy.js. `vite` and `vite preview` both serve
 * POST /api/proxy so streaming and model listing behave like production.
 */
function providerProxyPlugin(): Plugin {
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const method = (req.method || 'GET').toUpperCase();
      let body: unknown;
      if (method === 'POST') {
        const raw = await readBody(req);
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          res.statusCode = 400;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: { message: 'Request body is not valid JSON.', source: 'promptsmith-proxy' } }));
          return;
        }
      }
      await proxyHandler({ method, body }, res);
    } catch (err) {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: { message: err instanceof Error ? err.message : 'Proxy error' } }));
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  };

  return {
    name: 'promptsmith-provider-proxy',
    configureServer(server) {
      server.middlewares.use('/api/proxy', (req, res) => void handle(req, res));
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/proxy', (req, res) => void handle(req, res));
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), providerProxyPlugin()],
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  server: { host: '0.0.0.0', port: 3000, strictPort: true },
  preview: { host: '0.0.0.0', port: 3000, strictPort: true },
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 900 },
});

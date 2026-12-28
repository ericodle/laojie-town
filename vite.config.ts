import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig, type Plugin } from 'vite';
import { local, town } from './town.config.ts';

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Puts the town's own name on the page, the browser tab, and the installed app. */
const naming = (): Plugin => {
  const { name } = town;
  const manifest = JSON.stringify({
    id: '/', name, short_name: name, description: `${name}: a pixel old street to wander with friends and family.`,
    start_url: '/', scope: '/', display: 'standalone', background_color: '#2b2233', theme_color: '#2b2233', categories: ['games', 'social'],
    icons: [
      { src: '/icons/192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }, null, 2);
  return {
    name: 'town-name',
    config: () => ({ define: { __TOWN__: JSON.stringify(name) } }),
    transformIndexHtml: (html) => html.replace(/%TOWN%/g, () => escape(name)),
    configureServer(server) {
      server.middlewares.use('/manifest.webmanifest', (_req, res) => { res.setHeader('content-type', 'application/manifest+json'); res.end(manifest); });
    },
    generateBundle() {
      if (this.environment.name === 'client') this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifest });
    },
  };
};

/** Response headers for the page. The browser may only talk to this town and its own database. The computer shop's engine is WebAssembly, which needs a permission of its own; plain eval stays forbidden. */
const headers = (): Plugin => {
  let db = '';
  // Safari before 15.4 doesn't count the page's own live connection as 'self', so it has to be spelled out.
  const live = town.url ? `wss://${new URL(town.url).host}` : 'wss:';
  return {
    name: 'town-headers',
    apply: 'build',
    configResolved(c) { db = new URL((c.mode === 'e2e' ? local : town).supabaseUrl).origin; },
    generateBundle() {
      if (this.environment.name !== 'client') return;
      this.emitFile({ type: 'asset', fileName: '_headers', source: `/*
  Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ${live} ${db}; manifest-src 'self'; worker-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
  Strict-Transport-Security: max-age=31536000
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Cross-Origin-Opener-Policy: same-origin
  Permissions-Policy: camera=(), microphone=(self), geolocation=()

/assets/*
  Cache-Control: public, max-age=31536000, immutable
` });
    },
  };
};

export default defineConfig({
  plugins: [cloudflare(), headers(), naming()],
  environments: {
    // Phones from roughly the last five years.
    client: { build: { target: ['chrome96', 'safari15', 'firefox95'] } },
    ssr: { build: { sourcemap: true } },
  },
});

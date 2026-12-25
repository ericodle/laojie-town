import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig, type Plugin } from 'vite';
import { local, town } from './town.config.ts';

/** Response headers for the page. The browser may only talk to this town and its own database. */
const headers = (): Plugin => {
  let db = '';
  return {
    name: 'town-headers',
    apply: 'build',
    configResolved(c) { db = new URL((c.mode === 'e2e' ? local : town).supabaseUrl).origin; },
    generateBundle() {
      if (this.environment.name !== 'client') return;
      this.emitFile({ type: 'asset', fileName: '_headers', source: `/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ${db}; manifest-src 'self'; worker-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
  Strict-Transport-Security: max-age=31536000
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Cross-Origin-Opener-Policy: same-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/assets/*
  Cache-Control: public, max-age=31536000, immutable
` });
    },
  };
};

export default defineConfig({
  plugins: [cloudflare(), headers()],
  environments: {
    // Phones from roughly the last five years.
    client: { build: { target: ['chrome96', 'safari15', 'firefox95'] } },
    ssr: { build: { sourcemap: true } },
  },
});

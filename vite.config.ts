import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [cloudflare()],
  environments: {
    // Phones from roughly the last five years.
    client: { build: { target: ['chrome96', 'safari15', 'firefox95'] } },
    ssr: { build: { sourcemap: true } },
  },
});

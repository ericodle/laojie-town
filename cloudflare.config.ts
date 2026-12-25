import { bindings, defineConfig, exports } from 'cf/config';
import { local, town } from './town.config.ts';
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

export default defineConfig(({ mode }) => {
  const t = mode === 'development' || mode === 'e2e' ? local : town;
  return {
    worker: {
      name: t.worker,
      entrypoint,
      compatibilityDate: '2026-12-01',
      assets: { notFoundHandling: 'single-page-application', runWorkerFirst: ['/api/*', '/ws/*'] },
      env: {
        SUPABASE_URL: bindings.text<string>(t.supabaseUrl),
        SUPABASE_PUBLISHABLE_KEY: bindings.text<string>(t.supabasePublishableKey),
        ALLOW_GUESTS: bindings.text<string>(String(t.guests)),
        MAX_PLAYERS: bindings.text<string>(String(t.maxPlayers)),
      },
      exports: { Room: exports.durableObject({ storage: 'sqlite' }) },
      observability: { enabled: true, traces: { enabled: true, headSamplingRate: 0.1 } },
    },
  };
});

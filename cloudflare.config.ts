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
        // In the browser tests, just enough for a call or three. A block is five minutes.
        VOICE_HOURS: bindings.text<string>(String(mode === 'e2e' ? 0.25 : t.voiceHours)),
        MAX_PLAYERS: bindings.text<string>(String(t.maxPlayers)),
        // Per address, which a whole household may share. Each entry costs a database call, so strangers can't be allowed to make thousands.
        DOOR: bindings.rateLimit({ namespace: '7301', simple: { limit: 240, period: 60 } }),
      },
      exports: { Room: exports.durableObject({ storage: 'sqlite' }), Meter: exports.durableObject({ storage: 'sqlite' }), Armory: exports.durableObject({ storage: 'sqlite' }) },
      // Request logs would include the sign-in token that comes with every WebSocket, so only our own messages are kept.
      observability: { enabled: true, logs: { enabled: true, invocationLogs: false }, traces: { enabled: true, headSamplingRate: 0.1 } },
    },
  };
});

declare const process: { env: Record<string, string | undefined>; loadEnvFile(path: string): void };

// Your own values live in .env.town, which git ignores. Real environment variables win over it.
try { process.loadEnvFile('.env.town'); } catch (e) { if ((e as { code?: string }).code !== 'ENOENT') throw e; }

/**
 * Everything a self-hoster can change. Copy .env.town.example to .env.town for
 * the values that belong to your town alone. Both Supabase values are safe to
 * publish: every browser receives them, and row-level security decides what
 * they can reach. Never put a Supabase secret or service-role key here.
 */
export const town = {
  /** What the town is called: in the browser tab, on the home screen, and on the front gate. */
  name: process.env.TOWN_NAME ?? 'Laojie Town',
  /** The town's own address, if you want the browser held to that one alone. */
  url: process.env.TOWN_URL ?? '',
  /** Cloudflare Worker name; also the first part of your workers.dev address. */
  worker: 'laojie-town',
  supabaseUrl: process.env.TOWN_SUPABASE_URL ?? 'https://YOUR-PROJECT.supabase.co',
  supabasePublishableKey: process.env.TOWN_SUPABASE_KEY ?? 'YOUR-PUBLISHABLE-KEY',
  /** The one person in charge: the email you sign in with. Applied by `npm run deploy`. */
  host: process.env.TOWN_HOST ?? 'you@example.com',
  /** Hours of ordinary talk a day, across the whole town, before voice chat stops until 00:00 UTC. 12 is a little under half of what the free plan allows for everything. */
  voiceHours: 12,
  /** Most people allowed in one place at a time. Hosts can always get in. */
  maxPlayers: 60,
};

/** Used by `npm run dev`. These are the fixed defaults of every local Supabase, not secrets. */
export const local: typeof town = {
  ...town,
  host: 'host@example.com',
  supabaseUrl: process.env.LAOJIE_LOCAL_SUPABASE ?? 'http://127.0.0.1:54321',
  supabasePublishableKey: 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH',
};

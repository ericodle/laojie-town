declare const process: { env: Record<string, string | undefined> };

/**
 * Everything a self-hoster needs to edit. Both Supabase values are safe to
 * publish: every browser receives them, and row-level security decides what
 * they can reach. Never put a Supabase secret or service-role key here.
 */
export const town = {
  /** Cloudflare Worker name; also the first part of your workers.dev address. */
  worker: 'laojie-town',
  supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
  supabasePublishableKey: 'YOUR-PUBLISHABLE-KEY',
  /**
   * The one person in charge: the email you sign in with. Applied by `npm run deploy`.
   * If this repository is public, leave this line alone and set TOWN_ADMIN when you deploy instead.
   */
  admin: process.env.TOWN_ADMIN ?? 'you@example.com',
  /** Let people look around without making an account. Also enable anonymous sign-ins in Supabase. */
  guests: true,
  /** Most people allowed in one place at a time. Hosts can always get in. */
  maxPlayers: 60,
};

/** Used by `npm run dev`. These are the fixed defaults of every local Supabase, not secrets. */
export const local: typeof town = {
  ...town,
  admin: 'host@example.com',
  supabaseUrl: process.env.LAOJIE_LOCAL_SUPABASE ?? 'http://127.0.0.1:54321',
  supabasePublishableKey: 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH',
};

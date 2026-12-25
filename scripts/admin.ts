/** Applies the admin from town.config.ts to the linked Supabase project, or to the local one with --local. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { local, town } from '../town.config.ts';

const here = process.argv.includes('--local');
const { admin, supabaseUrl } = here ? local : town;
const stop = (why: string): never => { console.error(`\n${why}\n`); process.exit(1); };

// Quotes and backslashes are refused outright, which also keeps the SQL below safe.
if (!/^[^\s'"\\;@]+@[^\s'"\\;@]+\.[^\s'"\\;@]+$/.test(admin) || admin === 'you@example.com') stop('Set `admin` in town.config.ts to the email you will sign in with.');

if (!here) {
  let ref = '';
  try { ref = readFileSync(new URL('../supabase/.temp/project-ref', import.meta.url), 'utf8').trim(); } catch { stop('No Supabase project is linked yet. Run `supabase link` and `supabase db push` first.'); }
  if (new URL(supabaseUrl).hostname.split('.')[0] !== ref) stop(`town.config.ts points at ${supabaseUrl}, but the linked Supabase project is ${ref}. Make them match first.`);
}

try {
  const out = execFileSync('supabase', ['db', 'query', here ? '--local' : '--linked', '--agent', 'no', '-o', 'json', `select set_admin('${admin}') as result`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  console.log((JSON.parse(out) as { result: string }[])[0].result);
} catch { stop('Could not set the admin. If the message above says set_admin does not exist, run the pending migrations first (`supabase db push`, or `supabase migration up` locally).'); }

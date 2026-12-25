/**
 * Puts the built town online: names the host in the linked Supabase project, then deploys the Worker.
 * With --local it only names the host, in the local Supabase.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { local, town } from '../town.config.ts';

const here = process.argv.includes('--local');
const { host, supabaseUrl } = here ? local : town;
const stop = (why: string): never => { console.error(`\n${why}\n`); process.exit(1); };

// Quotes and backslashes are refused outright, which also keeps the SQL below safe.
if (!/^[^\s'"\\;@]+@[^\s'"\\;@]+\.[^\s'"\\;@]+$/.test(host) || host === 'you@example.com') stop('Set TOWN_HOST in .env.town to the email you will sign in with.');

if (!here) {
  let ref = '';
  try { ref = readFileSync(new URL('../supabase/.temp/project-ref', import.meta.url), 'utf8').trim(); } catch { stop('No Supabase project is linked yet. Run `supabase link` and `supabase db push` first.'); }
  if (new URL(supabaseUrl).hostname.split('.')[0] !== ref) stop(`Your settings point at ${supabaseUrl}, but the linked Supabase project is ${ref}. Make them match first.`);
}

let result: { host?: string; code?: string } = {};
try {
  const out = execFileSync('supabase', ['db', 'query', here ? '--local' : '--linked', '--agent', 'no', '-o', 'json', `select set_host('${host}') as result`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const [row] = JSON.parse(out) as { result: typeof result | string }[];
  result = typeof row.result === 'string' ? (JSON.parse(row.result) as typeof result) : row.result;
} catch { stop('Could not name the host. If the message above says set_host does not exist, run the pending migrations first (`supabase db push`, or `supabase migration up` locally).'); }

if (!here) execFileSync('npx', ['cf', 'deploy', '--prebuilt'], { stdio: 'inherit' });
console.log(result.host ? `\nThe host is ${result.host}.` : `\nNobody has signed up as the host yet. Open the town, choose “I have an invitation”, and use:\n  Email: ${host}\n  Code:  ${result.code}\nThe code works once, for 14 days. Deploying again replaces it.`);

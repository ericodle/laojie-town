# 老街 Laojie Town

A small pixel-art town to wander with friends and family, modeled on Taiwan's old streets. You host it yourself on free tiers: Supabase for accounts and data, Cloudflare for the site and the live connection between players.

- **Places:** hosts build streets, shops, and rooms in the browser and join them with portals. Edits appear live for whoever is there.
- **Characters:** layered hair, faces, clothes, hats, bags, and things to hold, in any color, plus shirt art you draw yourself.
- **Gestures:** pose a figure by dragging its joints, string poses into an animation, and share it with the town.
- **Things to do:** ride scooters and bicycles, sit at a table, sip tea, pet the cats, play the claw machine, beat the drum, or sneak around on tiptoe.
- **Chat:** speech bubbles and history per place, with delete, mute, kick, and ban.
- **App:** installs from the browser on desktop, Android, and iPhone. Built for browsers from about 2021 on (Chrome 96, Safari 15, Firefox 95).

There are no image files to download: all the art is drawn by code in `src/art`. The whole client is about 80 KB compressed.

## Run it on your computer

You need Node 22.18 or later, Docker, `psql` (for the test scripts), and the [Supabase CLI](https://supabase.com/docs/guides/cli).

```sh
npm install
npm run db:start
npm run dev
```

In a second terminal, add test accounts and the starter town:

```sh
npm run db:seed
```

Open the address `npm run dev` printed and sign in. Both passwords are `laojie-local`, and both accounts exist only on your computer.

| Account | Role |
| --- | --- |
| `host@example.com` | Admin: builds places, manages people, appoints hosts |
| `player@example.com` | Ordinary player |

To be the admin with your own email instead, change `admin` in the `local` section of `town.config.ts` and run the command again.

## Put it online

1. Create a free project at [supabase.com](https://supabase.com), then apply the database schema:
   ```sh
   supabase login
   supabase link
   supabase db push
   ```
2. In the Supabase dashboard, under Authentication:
   - Set the Site URL to your town's address (you get it in step 4) and add it as a redirect URL.
   - Turn on anonymous sign-ins if you want guests, and consider a CAPTCHA if the address will be public.
   - Supabase's built-in email sender is only meant for testing. Either add your own SMTP server or turn off email confirmation.
3. Copy `.env.town.example` to `.env.town` and fill in your project URL, your **publishable** key (never the secret key), the email you will sign in with as the admin, and your town's name. Git ignores this file, so nothing about your town ends up in a public repository. Other options, such as guests and the size limit, are in `town.config.ts`.
4. Deploy. This also tells your database who the admin is:
   ```sh
   npx cf auth login
   npm run deploy
   ```
5. Sign up in your town with the admin email **before you share the address**, then choose **Build the starter town**. If email confirmation is off, the first person to sign up with that address becomes the admin, so don't leave a gap.

### Who is in charge

| Role | Can |
| --- | --- |
| Admin | Everything, including appointing and removing hosts. There is exactly one, set by `TOWN_ADMIN`, and nobody in the town can ban or demote them |
| Host | Build places, remove messages, and ban ordinary players |
| Player | Walk, chat, dress up, and make gestures |

To hand the town over, change `TOWN_ADMIN` and deploy again. The former admin becomes an ordinary player.

### Security notes

- Every rule is enforced by the database or the server, never only in the browser. Reading the source gives nobody extra access.
- Anyone with the address can join while sign-ups or guests are on, and a banned person can come back with a new account. For a closed group, turn off anonymous sign-ins, and turn off new sign-ups in Supabase once your friends have accounts.
- In Supabase, set the minimum password length to 8 or more.
- `npm run db:start` opens a local database with well-known passwords to your whole network. Stop it with `supabase stop` on public Wi-Fi.

To keep the town private, turn off new sign-ups and anonymous sign-ins in Supabase once everyone has an account.

## What the free tiers allow

| Limit | What it means here |
| --- | --- |
| Cloudflare: 100,000 Durable Object requests a day | Incoming messages count 20 to 1, so about 2 million moves, chats, and gestures a day |
| Cloudflare: 13,000 GB-s of Durable Object time a day | About 29 hours of busy places a day in total. A place where everyone is standing still costs nothing |
| Cloudflare: static files | Free and unlimited |
| Supabase: free project | Pauses after about a week without use; restore it from the dashboard |

Going over a Cloudflare limit stops live play until 00:00 UTC. It doesn't create a bill on the free plan.

## How it works

```
browser ── accounts, places, looks, gestures ──► Supabase (row-level security)
   └────── WebSocket /ws/<place> ──► Worker ──► Room (one Durable Object per place)
```

- The Worker passes the player's own token to Supabase's `enter_place`, which checks both who they are and whether they may enter. It holds no secret keys.
- Players send a message only when they change direction, plus a small correction every 1.5 seconds while walking. Everyone else's browser fills in the motion, so rooms need no server tick and can sleep.
- Each room keeps its last 200 chat messages. Everything else lives in Supabase.
- Movement is trusted from each player's browser. That suits a friendly town; it wouldn't suit a competitive game.

| Folder | Contents |
| --- | --- |
| `src/shared` | Looks, gestures, places, and messages, with the validation used on both sides |
| `src/art` | Characters, scenery, and ground |
| `src/game` | Rendering, movement, input, networking, starter places |
| `src/ui` | Screens and editors |
| `worker` | The Worker and the Room |
| `supabase` | Schema and access rules |

To add scenery, add an entry to `src/shared/catalog.ts` and a drawing to `src/art/props.ts`. Its `use` field says what people can do with it. Ground tiles are stored by position, so only add new ones at the end of the list.

## Tests

```sh
npm test            # rules, collisions, poses, art
npm run check       # types
npm run test:e2e    # real browsers against local Supabase; needs an empty town (npm run db:reset)
```

The first end-to-end run needs a browser: `npx playwright install chromium`.

# 老街 Laojie Town

A small pixel-art town to wander with friends and family, modeled on Taiwan's old streets. You host it yourself on free tiers: Supabase for accounts and data, Cloudflare for the site and the live connection between players.

- **Places:** hosts build streets, shops, and rooms in the browser and join them with portals. Edits appear live for whoever is there.
- **Characters:** layered hair, faces, clothes, hats, bags, and things to hold, in any color, plus shirt art you draw yourself.
- **Gestures:** pose a figure by dragging its joints, string poses into an animation, and share it with the town.
- **Things to do:** ride scooters and bicycles, sit at a table, sip tea, pet the cats, play the claw machine, play chess or gomoku, train in the martial hall, race to write JavaScript in the computer shop, beat the drum, or sneak around on tiptoe.
- **Chat:** speech bubbles and history per place, with delete, mute, kick, and ban.
- **Voice chat:** up to five people can talk in the soy milk shop, or any building the host chooses.
- **App:** installs from the browser on desktop, Android, and iPhone. Built for browsers from about 2021 on (Chrome 96, Safari 15, Firefox 95).

There are no image files to download: all the art is drawn by code in `src/art`. The whole client is about 125 KB compressed.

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
| `host@example.com` | Host: builds places, invites and manages people |
| `player@example.com` | Ordinary player |

To use your own email instead, change `host` in the `local` section of `town.config.ts`, then run `node scripts/deploy.ts --local`. It prints the code you need to sign up.

## Put it online

1. Create a free project at [supabase.com](https://supabase.com), then apply the database schema:
   ```sh
   supabase login
   supabase link
   supabase db push
   ```
2. In the Supabase dashboard, under Authentication:
   - Set the Site URL to your town's address (you get it in step 4) and add it as a redirect URL.
   - Leave anonymous sign-ins off. Everyone in town is invited by the host.
   - Supabase's built-in email sender is only meant for testing. Either add your own SMTP server or turn off email confirmation.
3. Copy `.env.town.example` to `.env.town` and fill in your project URL, your **publishable** key (never the secret key), the email you will sign in with as the host, and your town's name. Git ignores this file, so nothing about your town ends up in a public repository. Other options, such as the size limit, are in `town.config.ts`.
4. Deploy. This also tells your database who the host is, and prints a one-time code for you:
   ```sh
   npx cf auth login
   npm run deploy
   ```
5. Open your town, choose **I have an invitation**, and sign up with your email and that code. Then choose **Build the starter town**.

### Inviting people

There is exactly one host, set by `TOWN_HOST`. Nobody else gets in without an invitation from the host:

1. In the town, open **☰ → Residents and invitations** and enter your friend's email. Choose **Create invitation**.
2. Send it yourself; the town doesn't send email. **Copy message** to paste it into any chat or email, or choose **Open in my mail app** and press Send there.

If it never reached them, choose **New invitation** beside their email to get a fresh message. The old code stops working.

Each code works once, for that address only, for 14 days. The database enforces this, not the page. Sending from your own mail app means no email service to set up or pay for, and the message comes from someone your friend knows.

To hand the town over, change `TOWN_HOST` and deploy again. The former host becomes an ordinary player.

### Home screen

After signing in, everyone lands on a home screen that shows who is out on each street, with a button to walk in. The host's version also has the tools for inviting people and building streets. Get back to it from **☰ → Home screen**.

### Streets

A town can have up to five streets, opened from **☰ → Streets → New street**. Start from the Old Street, the Fishing Harbor, or an empty meadow. Each street has its own crowd and its own chat, and can have up to eight buildings with doors to step through. Deleting a street shows everyone out and erases its chat. Closing a street to visitors closes its buildings too.

**Private streets** are only for people you choose. Pick **Make private** on any street but your home street, then open **☰ → Residents and invitations** and tick the streets each person can visit. You can do this for someone who hasn't joined yet, and it applies when they do. To everyone else, a private street and its buildings don't exist: they aren't listed, nobody can see who is there, and a door leading in just says the place isn't open. Untick someone and they are shown out at once.

**Keeping someone to certain streets** works the other way around. In **Residents and invitations**, turn on **Only the streets I choose** for a person, then tick their streets. Every other street, your home street included, disappears for them, and so will any street you build later until you tick it. You can set this on an invitation too, before they join. To keep a street just for them as well, make it private.

### Games

Every street comes with things to do. Rules and scores live under **☰ → Games and scores**.

- **Dice for a sausage (十八啦)** at any grilled sausage stall
- **Fishing** beside any water
- **Lantern riddles** at any sign board, answered in the chat
- **Claw machine**
- **Rock, paper, scissors**: tap someone and choose your hand
- **Xiangqi (象棋), western chess, and gomoku (五子棋)** at a chess table
- **Martial hall (武館)**: train a fighter and climb past ten opponents, at any wooden dummy
- **Computer shop (光華電腦)**: solve short JavaScript exercises against the clock, at any computer desk

Board games have no clock. Sit down together, or make a move whenever you drop by: the game waits on the server, and the home screen says when it's your turn. Anyone can watch. Each person can have six games going in a place, and the last 20 finished ones stay on view. If someone never comes back, whoever is waiting can close the game without a result after 14 days, and the host can at any time. In gomoku, five or more in a row wins, and black goes first with no restrictions.

In the martial hall, you see what your opponent is about to do, choose a technique, and stop a moving marker to time it; then you time your block. A twenty-sided die decides each blow, with your timing and your fighter's strength, agility, vitality, and spirit added in. Winning earns experience, and each level brings points to spend and new techniques. Stronger opponents have more tricks, and their markers are harder to catch: some surge, some glide, and a feint moves the target. You can also fight the shadows of everyone else who trains there, whether or not they are around. Fighters belong to the hall they train in.

In the computer shop, you pick one of six exercises, all about arrays, and write the function it asks for. The clock starts when the exercise opens and stops when your code passes every test. Each exercise has its own leaderboard with everyone's fastest time, and you can try again as often as you like. It's best played on a computer with a real keyboard, since typing code on a phone is slow. **Run the example** shows what your code returns and anything it prints, without handing it in, and a **JavaScript cheat sheet** covers the basics for beginners.

The code runs in [QuickJS](https://github.com/justjake/quickjs-emscripten), a complete JavaScript engine in a box of its own, so it can't touch the page or the room. It runs in the browser first and again in the room, which has the final say. Each test may use only a little time and memory, because the room shares its thread with everyone in it. If someone's code still holds up the room, that shop takes no more code from them for a day. To add an exercise, add an entry to `src/shared/trials.ts`.

The Old Street comes with a teahouse, a martial hall, a computer shop, and a soy milk shop. To add any of them to a street you already have, open **☰ → Streets → Add building** and pick it from the list, save it, then edit the street and add a portal at its door. To put a chess table, a wooden dummy, or a computer desk in a place you already have, edit it and look under **Scenery**. Games belong to the place rather than the table, so moving the table loses nothing, but deleting the place does. The same goes for fighters and coding times.

The server checks every move against the full rules, throws the dice, picks the catch, and keeps riddle answers and hidden hands to itself. Fishing, the claw machine, and the martial hall test timing, so a script could still time those perfectly. The computer shop keeps the time on the server, refuses pasted code, and doesn't count code that arrives faster than anyone can type, but it can't tell who is typing, or whether they had help.

### The revolver

Whoever wins a game of xiangqi, chess, or gomoku gets a revolver with six bullets. Winning again fills it back up to six. It works on any street in the town, and never inside a building.

- **Shooting:** face someone and press Space, or tap **Shoot**. Each shot goes somewhere inside a cone, so it's easy to miss from a distance, and bullets are slow enough to sidestep. Trees, stalls, buildings, and other solid scenery stop them.
- **Being shot:** the victim spends 60 seconds with a dancing devil, then gets up in the same spot and can't be hurt for five seconds. Firing ends that protection early. Leaving, reloading, or changing streets doesn't shorten the wait.
- **Safe moments:** nobody can shoot or be shot while they are at a chess table, a computer, a wooden dummy, or the claw machine, in a voice chat, changing clothes, or editing.
- **Animals** can't be hurt. Shoot at one and it kills you instead.
- **Easy bullets:** a game only counts once three moves have been made, but two friends can still take turns resigning to each other for bullets.

The server keeps count of the bullets, picks each shot's direction, and decides who was hit (`worker/armory.ts`, `src/shared/gun.ts`).

### Photos

The 📷 button shares a photo with everyone in the same place. Each person can open it once, for 10 seconds, within a minute of getting it.

- **End-to-end encrypted.** Photos are encrypted on the sender's device and opened only on the devices of the people who were there. The server passes them along without being able to see them, and stores nothing. It does see who sent something to whom, when, and how big it was.
- **Fresh keys.** Each connection makes its own key pair and forgets it afterwards, so a photo captured on the way can't be opened later.
- **No hidden details.** The photo is redrawn before it's sent, which leaves out its location, date, and camera.
- **Not screenshot-proof.** There is no save option, but nothing on the web can stop a screenshot or a photo of the screen.
- **You still trust whoever runs the town.** They supply the page and pass along everyone's public keys, so a dishonest host could change either one to look in. That's true of any encrypted web page.
- **No moderation.** Nobody can review a photo after the fact. Muting someone hides their photos, and the host can ban them.

### Voice chat

Up to five people can talk to each other in a building with voice chat turned on. The soy milk shop comes with it on. Once two people are inside, everyone there is asked whether to start, and later arrivals are asked to join. A 🔊 marks whoever is talking. Changing buildings, being asked to leave, or closing the page hangs up.

To use it on another building, edit the building and turn on **Voice chat** under **Place**. To add a soy milk shop to a street you already have, open **☰ → Streets → Add building**, save it, then edit the street and add a portal at its door.

- **Off until you join.** The microphone starts only when you tap Start or Join and your browser agrees. A sign shows whenever it's on, even over open panels. After a minute alone in a call, it turns itself off.
- **Encrypted between browsers.** Each caller's browser seals their sound with a key that only the other callers get (`src/lib/voice.ts`). The town's server passes it along without being able to hear it, and stores nothing.
- **No addresses shared.** The sound goes through the town's server, so callers never learn each other's IP address.
- **No hidden listeners.** Everyone in the call is listed, and a sound plays when someone joins. The server decides who is in, holds the limit of five, and stops sending sound to anyone who leaves or is shown out.
- **Not recording-proof.** Anyone in a call can record it with another app.
- **You still trust whoever runs the town**, for the same reason as with photos.
- **Phones** usually cut the microphone when you lock the screen or switch apps. The town keeps the screen on during a call where the browser allows it.
- **Weak connections** may make voices stutter or lag, since the sound shares one connection with the rest of the town. Headphones help if anyone hears an echo.

**Staying free.** Voice needs no extra service, key, or payment card. It uses the same free daily allowance as the rest of the town, so it stops itself before it can use it all up:

- All voice chats together get about 12 hours of ordinary talk a day, where one person speaks at a time. If five people never stop talking at once, it's about three hours. That is at most 43% of the free allowance.
- The server counts every packet, and pays for them in advance out of that share. When it runs out, calls end with a message and new ones wait until 00:00 UTC. The rest of the town carries on.
- To change it, set `voiceHours` in `town.config.ts`.

### Security notes

- Every rule is enforced by the database or the server, never only in the browser. Reading the source gives nobody extra access.
- Accounts can only be created with an invitation, and a banned person needs a new one to come back.
- In Supabase, set the minimum password length to 8 or more.
- `npm run db:start` opens a local database with well-known passwords to your whole network. Stop it with `supabase stop` on public Wi-Fi.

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
- Photos are sealed for each recipient with keys only the browsers hold (`src/lib/seal.ts`: ECDH P-256, HKDF, AES-256-GCM).
- Voice travels over the same WebSocket, in sealed packets of 80 ms (`src/lib/voice.ts`: ECDH P-256, HKDF, AES-256-GCM). Silence isn't sent. The room counts the packets, and pays for them out of the town's daily share (`worker/budget.ts`).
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

The builder's **Scenery → Buildings** has a dozen ready-made shops, from a soy milk shop to a computer shop. Each is a storefront you can rename and recolor. To let people inside, add a building and a portal at its door.

To add scenery, add an entry to `src/shared/catalog.ts` and a drawing to `src/art/props.ts`. Its `use` field says what people can do with it. Ground tiles are stored by position, so only add new ones at the end of the list.

### Updates

People can load the latest version from **☰ → Reload**, which brings them back to the street they were on. An open town also notices within about 15 minutes, or on coming back to the app, that you have deployed a new version, and offers to reload.

## Tests

```sh
npm test            # rules, collisions, poses, art
npm run check       # types
npm run test:e2e    # real browsers against local Supabase; needs an empty town (npm run db:reset)
```

The first end-to-end run needs a browser: `npx playwright install chromium`.

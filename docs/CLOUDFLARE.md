# The game on Cloudflare

Cloudflare serves the game files and runs the online races. You do not need your own server.

- `wrangler.jsonc`: the settings.
- `worker/index.js`: the server. It uses the same rules (`server/hub.js`) and races (`server/rooms.js`) as the normal server.
- `public/_headers`: tells browsers which files they may keep.

## Connect the GitHub repo (one time)

1. Open https://dash.cloudflare.com and go to Workers & Pages.
2. Choose "Create", then "Import a repository". Pick `Karoo-Ostrich-Derby`.
3. The name must be `karoo-ostrich-derby`, the same as in `wrangler.jsonc`.
4. Build command: leave it empty. Deploy command: `npx wrangler deploy`. (The deploy builds the game too.)
5. Choose the branch that goes live, then deploy.

After this, each push to that branch puts the new game online. A new version ends the races that are running.

## Deploy from your own computer

    npm ci
    npx wrangler login
    npx wrangler deploy

## Try it without Cloudflare

    npx wrangler dev

This runs the same server on your computer. `node --test tests/net-worker.test.js` tests it.

## Good to know

- All rooms live in one Durable Object (a small program that stays on and remembers the races). It sleeps when nobody plays.
- `/healthz` shows if the server is well, how many rooms there are and how many players.
- Settings (Cloudflare calls them "variables"): `MAX_ROOMS` (normal value 12) and `ALLOWED_ORIGINS` (other web addresses that may use this server, with commas between them).
- Free plan: 100 000 requests a day. A rider sends 60 small messages a second, and Cloudflare counts 20 messages as 1 request. That is about 9 hours of online racing a day, all players added together. Solo races do not count.
- The raw source files in `assets-src/` are in Git LFS. The build does not need them.

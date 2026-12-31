# Play with friends

Up to 8 people can race in one room. Bots take the empty places.

## Same Wi-Fi

1. On one computer, open a terminal in this folder. Type:

       npm install
       npm start

   `npm install` is only needed the first time.
2. Wait for "Karoo Ostrich Derby is ready". The computer shows two addresses.
3. On this computer, open http://localhost:8787
4. Your friends open the "Same Wi-Fi" address. It looks like http://192.168.0.20:8787
5. One player chooses "Host a race" and gets a code of 4 letters.
6. The others choose "Join" and type the code.
7. The host starts the race. It also starts when everyone is ready.

To stop the server, press Ctrl + C.

If friends cannot open the page:
- Are they on the same Wi-Fi? A guest Wi-Fi often blocks this.
- Does the Mac ask "Accept incoming connections"? Choose "Allow".
- Is the port in use? Type `PORT=8788 npm start` and use 8788 in the address.

## Over the internet

The easy way is Cloudflare, see `docs/CLOUDFLARE.md`. The rest of this part is for your own server.

You need a computer on the internet that can run Node.js 20.19 or newer (or 22.12 or newer) all the time, and that allows WebSocket.
A small one is enough: 1 processor core and 512 MB of memory. Build the game on your own computer.

1. On your own computer:

       npm install
       npm run build

2. Copy these to the server: `package.json`, `package-lock.json`, the folders `dist`, `server` and `shared`.
3. On the server, in that folder:

       npm ci --omit=dev
       PORT=8787 node server/index.js

4. Players on the internet should use `https://`. Many hosts do this for you. If you have your own server and a domain name, the program Caddy can do it with one line:

       caddy reverse-proxy --from game.example.com --to localhost:8787

   Behind a program like this, start the game with `TRUST_PROXY=1`:

       TRUST_PROXY=1 HOST=127.0.0.1 PORT=8787 node server/index.js

Settings (all are optional):

| Name | Meaning | Normal value |
|---|---|---|
| `PORT` | port number | 8787 |
| `HOST` | address to listen on | all |
| `MAX_ROOMS` | most rooms at one time | 100 |
| `TRUST_PROXY` | `1` = behind Caddy, nginx or a host that does https | off |
| `ALLOWED_ORIGINS` | other web addresses that may use this server, with commas between them | none |

`http://your-server/healthz` shows if the server is well.

## Good to know

- Lost connection: the game connects again by itself. You have 20 seconds. A bot rides your ostrich until you are back.
- You come late: you watch the race. You ride in the next one.
- The host leaves: another player becomes the host.
- Each player needs about 10 KB per second. Up to 100 ms ping feels like playing alone.
- If the server stops, all rooms are gone.

## For developers

`npm run server` starts only the server. The vite page on 5190 sends `/ws` to it.
`node --test "tests/net*.test.js"` runs the tests. `node tools/netcheck.mjs` races two real browser pages and saves pictures in `shots/net/`.
The messages are described in `server/protocol.js`.

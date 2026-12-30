# Cropxe game server

Runs accounts, lobbies, matchmaking and every match over WebSockets. Needs Node 22.18 or newer, and `npm install` in
both `backend/` and `frontend/`: the server uses the game rules in `frontend/src/shared/` and the
map in `frontend/public/`.

## Develop

```sh
cd backend && npm run dev     # game server on port 8080, restarts when you edit it
cd frontend && npm run dev    # the game on http://localhost:5173, passes /ws on to the server
```

To try it on a phone in the same Wi-Fi, start the second one with `npm run dev -- --host` and open
the address it prints under "Network".

## Play with others

```sh
cd frontend && npm run build
cd backend && npm start       # serves the game and the matches on http://localhost:8080
```

Others on your network open `http://<your computer's address>:8080`. If the game is hosted
somewhere else than the server, set `VITE_SERVER_URL` (such as `wss://example.com/ws`) when
building it.

| Setting | Default | Meaning |
| --- | --- | --- |
| `PORT` | 8080 | Port to listen on |
| `MATCH_WAIT` | 12 | Seconds to look for people before bots fill the empty places |
| `DATA_FILE` | `data/cropxey.db` | Where accounts, friends and statistics are kept (SQLite) |

`.env` holds Supabase keys, but nothing uses them yet. Neither it nor `data/` is committed.

## Put it online

The server hands out the built game itself, so one Node service is enough. In the main folder:

```sh
npm run build     # installs both parts and builds the game into frontend/dist
npm start         # the game, /ws and /health, all on PORT
```

On [Render](https://render.com), make a Web Service from this repository with those two as the build
and start commands, and leave "Root Directory" empty: the server needs files from `frontend/` too.
No keys are needed. Accounts are lost at every deploy, unless you add a disk (a paid plan) and set
`DATA_FILE` to a file on it, such as `/data/cropxey.db`.

`GET /health` shows how many matches, waiting players and connections there are.

## How it works

- Clients only send which buttons they press and where they look, 60 times a second. The server
  moves everyone, fires the guns and decides what hits (`src/room.ts`), and sends everyone's
  position back 30 times a second.
- Clients run the same movement code right away and only correct themselves if the server
  disagrees. Shots are checked against where the shooter saw the others, up to 350 ms ago.
- `src/accounts.ts` keeps accounts. The first visit creates one, and the browser keeps its secret
  token in localStorage; the server only stores a hash of it. Clearing the browser's data loses the
  account.
- `src/lobby.ts` is the party on the home screen, `src/social.ts` tells friends who is online.
- `src/matchmaker.ts` fills matches, `src/arena.ts` picks where they are played, `src/nav.ts` knows
  where you can walk, and `src/bot.ts` plays for missing people. Its constants at the top set how
  good bots are.
- Ranks (`frontend/src/shared/ranks.ts`) and the leaderboard only count ranked matches. In a custom
  game friends can play against each other, and nothing is counted.
- Accounts, ranks and the leaderboard are in one SQLite file. On a host without a permanent disk it is
  gone after every deploy or restart; set `DATA_FILE` to a path on a disk that stays.
- Ziplines are in `frontend/src/shared/ziplines.ts`.
- Modes, zones and rounds are in `frontend/src/shared/modes.ts`, guns and their magazines
  in `weapons.ts` next to it.
- The agents are sculpted by code: change `frontend/tools/agents.mjs` and run
  `node tools/agents.mjs all` in `frontend/` to build `public/agents.glb` and `agents-near.glb`. Then run
  `node tools/lite.mjs` for `agents-lite.glb`, the simple ones for a distance and Low graphics.
- Phones and weak computers start on low graphics, which has none of the shaders
  (`frontend/src/settings.ts`).

## Check

```sh
npm run typecheck
npm test
```

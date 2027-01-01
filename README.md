# Cropxe

A free 3D shooter that runs in your browser. Play 1v1, 2v2, 4v4, or a battleground of 20, against
other people or with friends.

**[Play now at cropxe.rwaft.live](https://cropxe.rwaft.live/)** · [Watch the trailer](trailer/out/cropxe-trailer.mp4) · [Download for Windows](https://cropxe.rwaft.live/Cropxe-Setup.exe)

[![Cropxe: a free shooter in your browser](frontend/public/cover.jpg)](https://cropxe.rwaft.live/)

## The game

| Mode | |
| --- | --- |
| **1v1, 2v2, 4v4** | First team to win 3 rounds. You start with every gun and 3 gloo walls. |
| **Battleground** | Drop in by parachute with only a knife, find guns, and be the last of 20 standing. Play it solo, as a duo (10 teams of 2) or as a squad (5 teams of 4). |

In every mode a zone closes in, so nobody can hide for long. Bots fill the empty places if there
aren't enough people. Ranked matches count towards your rank and the leaderboard; in a custom game you
play with friends and nothing is counted.

**Six guns and a knife:** Solar Repeater, Phantom Rail, Ember Scatter, Tide Burst, Bubble Blaster and
Arc Lance. Around the island there are also ziplines, jump pads and fuel barrels, and in a battleground
supplies fall from the sky.

**Eight agents**, each with a power of their own:

| Agent | Role | Power |
| --- | --- | --- |
| ig_sxoo | Bulwark | **Shield**: armour that takes 50 damage for you |
| Kido | Demolition | **Shockwave**: hurts enemies around you and breaks gloo walls |
| Atomic | Shadow | **Cloak**: almost invisible for 5 seconds, until you attack |
| Aksh | Runner | **Sprint**: run much faster for 4 seconds |
| Lynx | Duellist | **Dash**: shoot forward in the direction you walk |
| Monkey | Scout | **Leap**: jump as high as a first floor |
| Abhi | Hacker | **Repair**: get 50 health back at once |
| Xalxo | Tracker | **Reveal**: your team sees nearby enemies through walls |

### Controls

| Key | | Key | |
| --- | --- | --- | --- |
| `W` `A` `S` `D` | Move | `1`–`6`, wheel | Choose a gun |
| `Space` | Jump | `V` | Knife |
| `Shift` | Crouch | `E` | Quick slash |
| Left mouse | Fire | `R` | Reload |
| Right mouse | Aim | `C` | Use your power |
| `Q` | Gloo wall | `F` | Use, such as a zipline |
| `Z`, middle mouse | Mark a spot | `T` | Say something |
| `Tab` | Scoreboard | `M` | Sound on or off |

Phones and tablets get buttons on the screen.

## Run it yourself

You need [Node](https://nodejs.org) 24.

```sh
git clone https://github.com/nios-x/cropxe.git
cd cropxe
npm run build     # installs everything and builds the game
npm start         # http://localhost:8080
```

To work on it, use two terminals. Both restart or reload when you save a file.

```sh
cd backend  && npm install && npm run dev     # the game server, on port 8080
cd frontend && npm install && npm run dev     # the game, on http://localhost:5173
```

Before you send a change:

```sh
cd backend  && npm run typecheck && npm test
cd frontend && npm run lint && npm run build
```

Settings, hosting, and how the server works are in [backend/README.md](backend/README.md).

## What is where

| Folder | |
| --- | --- |
| [`frontend/`](frontend) | The game: React, Three.js, Tailwind and Vite |
| [`frontend/src/shared/`](frontend/src/shared) | The rules, used by both the game and the server: movement, guns, modes, powers |
| [`backend/`](backend) | The server: matches, bots, matchmaking, accounts and friends, over WebSockets |
| [`desktop/`](desktop) | The Windows app, made with Tauri |
| [`trailer/`](trailer) | The trailer, and the code that films and cuts it |

The server decides everything that matters. Players only send which buttons they press and where they
look, so a changed client can't move faster or hit harder.

## Credits

Made by [soumya_7708](https://x.com/soumya_7708).

| Work | By | Licence |
| --- | --- | --- |
| Map: [battle guys - topdown](https://sketchfab.com/3d-models/battle-guys-topdown-0fba0b6b91f94a2aad3a0d8362d4129c) | amogusstrikesback2 | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) |
| [Astro Guns](https://sketchfab.com/3d-models/astro-guns-7867d26f615a4f329e20d7e8e261c375) | elite large cameraman | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Space Gun](https://sketchfab.com/3d-models/space-gun-9eb795979f94409da80489eb140df188) | nomercy.rms | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [SCI-FI GUN](https://sketchfab.com/3d-models/sci-fi-gun-high-lowpoly-4k-texture-d5590e748dd244918d1f5c70831af125), reduced to its low-poly version | NEYCER | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Font: Dune Rise | see [its licence](frontend/public/dune-rise-license.txt) | SIL Open Font License |

The map may not be used commercially, and changed versions of it must be shared under the same licence.

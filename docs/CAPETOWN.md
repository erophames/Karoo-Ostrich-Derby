# Cape Town track: contract

Read docs/ARCHITECTURE.md first. All of its rules hold here too (conventions, patchMaterial, shot tool, budget, look at your work, no commits, no Claude attribution).
Goal: "is that a photo?". Late golden sun over Mouille Point, city towers with long shadows, Table Mountain flat and huge behind them.

## The course (shared/capetown.js, shared/tracks.js)
Id `capetown`. Frame: x = east, z = SOUTH, metres, sea level y = 0. Lap 2463.5 m, clockwise (line moved nearer to the sea; always read `heights.zones`, the table is rounded). Use `ctx.track.sample/project`, never copy coordinates.
| metres | place | ground |
|---|---|---|
| about 2390 to 470 (over the start line) | Beach at Mouille Point. Sea on the LEFT, water line about 28 m from the road centre. Start line at s = 0 | sand |
| 470 to 800 | Beach Road, turning inland, short open stretch | tar |
| 820 to 1250 | Long Street, heading south-west | tar, walls 3.4 m from the road edge |
| 1300 to 1420 | Riebeek Street (right turn before it, left turn after it) | same |
| 1450 to 1620 | Bree Street | same |
| 1650 to 1820 | Strand Street (right turn before it) | same |
| 1820 to 2390 | Green Point: open lawn, back to the sea | tar |

`heights.zones` = { sandFrom, sandTo, cityFrom, cityTo } in track metres. `heights.sandy(s)` = 0..1 (soft change between sand and tar). `shore(x, z)` = signed metres from the water line, > 0 on land.
`surfaceAt` = 'tar' | 'paving' | 'sand' | 'grass'. `track.wall(s)` = free metres beside the road before a solid wall (birds cannot pass it): 3.4 in the city, 7 elsewhere. Nothing solid may stand inside road + wall. In the city the wall must be VISIBLE: house fronts or crowd barriers right at that line.
Kerb = 0.13 m step at the road edge in tar zones (already in heightAt, but the terrain grid is too coarse to show it sharply: build kerb stones as meshes).

## Real data
- `assets-src/osm/capetown/capetown.json`: OpenStreetMap roads, coast, parks, 665 real building outlines with heights or storeys. Map metres: x = (lon - 18.4155) * 111320 * cos(33.913 deg), z = -(lat + 33.913) * 110920. The city part is moved: `cityToGame(x, z)`. Coast part: `coastToGame(x, z)`. `node tools/osm-map.mjs` draws it from above (see shots/capetown/map.png). Licence ODbL: the lead adds the credit line to the game.
- `assets-src/dem/S34E018.hgt.gz`: real heights, 3601 x 3601, int16 big endian, row 0 = 33 S, column 0 = 18 E.
- `assets-src/polyhaven/tex/<id>` (2k jpg: diff, nor_gl, arm) and `assets-src/polyhaven/models/<id>` (1k gltf). New for this track: see assets-src/capetown-set.json. CC0.
No other downloads. No real company logos or shop brands: invent names. Street name signs are fine.

## Who owns what
| Agent | Files | Export |
|---|---|---|
| `land` | src/world/capetown/terrain*.js, scatter*.js, shared/capetown.js (tell the lead when you change the road line), tools/optimize-capetown-land.mjs, public/tex/capetown/ground*, public/models/capetown/land* | `createTerrain(ctx)` (same return shape as src/world/terrain.js: { group, materials, update, dispose }), `createScatter(ctx)` |
| `sea` | src/world/capetown/sea*.js, fauna*.js, public/tex/capetown/sea* | `createSea(ctx)`, `createFauna(ctx)` |
| `city` | src/world/capetown/props*.js, city*.js, tools/bake-capetown-city.mjs, public/models/capetown/city*, public/tex/capetown/city* | `createProps(ctx)` |
| `lead` | src/main.js, shared/track.js, shared/tracks.js, tests, docs | |
| `traffic` | src/world/capetown/traffic*.js, tools/capetown-taxi/, public/models/capetown/taxi* | `createTraffic(ctx)`: minibus taxis, exposes `solids` |
| `crowd` | src/world/capetown/crowd*.js, tools/capetown-crowd/, public/models/capetown/crowd* | `createCrowd(ctx)`: people behind the barriers, exposes `solids` |
| later: `light` | src/render/ | sky, haze and bounce colour per track |

The Karoo must not change: do not edit files outside your list. `node tools/track-print.mjs karoo` must keep printing 24fca0c28a458466132d53d0c9afb2863bd514ae. If you want to reuse code from src/world/*.js, import it, or copy it into your own file.
Optimised files go to public/…/capetown/. Total for this track under 60 MB. Load them only on this track. Disk has 9 GB free: put scratch in shots/capetown/<agent>/ and keep it small.

## Shots
`node tools/shot.mjs shots/capetown/<agent>/a.png "track=capetown&shot=race&t=9&cam=chase"`. `shot=stand&s=<track metres>&cam=…` puts one bird anywhere on the lap. Bots reach the city about t=55 and Strand Street about t=105, so for the city use `stand` with `s`, plus one late race shot.
Never run `npm start`, `vite build` into dist/, or anything on port 8787: the user is playing the old build there. Test builds: `npx vite build --outDir <your scratchpad>`.

## Budget (M5, 1600x900, high)
Whole frame 14 ms at most, the same scene cost as the Karoo. land 3, sea 1.5, city 4 (few draw calls: merge and instance, LOD, cull by street), birds 2, dust 1, shadows 1.5, post 3.

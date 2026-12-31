# Karoo Ostrich Derby: contracts and rules

Goal: a hyperrealistic three.js ostrich race in the Karoo (South African semi-desert, golden hour). Pick an ostrich, race real players and bots, attack rivals.
The bar is "is that a photo?". Reference: BBC Planet Earth telephoto wildlife footage, late sun, long shadows, backlit dust.

Stack: Vite, three 0.187 (WebGL2, `WebGLRenderer`), `postprocessing`, `n8ao`, `ws`. Plain JS modules. No React, no TypeScript, no new npm packages and no downloads without asking the lead.

## Conventions
- Metres, seconds, +y up. yaw 0 faces +z, forward = (sin yaw, cos yaw). LEFT = (cos yaw, -sin yaw). `steer > 0` and `lateral > 0` mean LEFT.
- Track: `ctx.track` (shared/track.js): `length` ~1897 m, `sample(s,out)`, `project(x,z,out,maxDist)`. Ground: `ctx.heights.heightAt / normalAt / surfaceAt` (shared/heights.js), identical in Node and browser.
- Foot contact comes only from `racer.stride` (cycles; left lands at n+0.0, right at n+0.5) and `strideLength(v)` in shared/config.js.
- Sun: `ctx.uniforms.uSunDir` (unit vector TO the sun) and `uSunColor`. Do not invent a second sun direction. Read it at run time.
- Lighting is physical and linear HDR. Tone mapping happens once, in the pipeline. Do not tone map in materials. (`renderer.toneMapping` is NoToneMapping when the pipeline runs.)
- Every lit material must go through `ctx.patchMaterial(mat)` AFTER you set your own `onBeforeCompile` (it chains yours). It adds shadows/cascades and aerial haze. Custom ShaderMaterials: use the uniforms/GLSL chunk that render/lighting.js exports for haze.
- Systems: `export async function createX(ctx) -> { update(dt, frame), ...}`. Loaded through src/core/loadSystem.js, so one broken system does not stop the game.

`frame` = { dt, time, mode:'menu'|'race', phase:'idle'|'countdown'|'race'|'finish', racers[], player, playerId, events[], footfalls[], raceTime, countdown, laps, camera, actors: Map(id -> actor) }

racer = { id, name, breed, number, isBot, x,y,z, yaw, speed, vx,vy,vz, grounded, steer, lean(-1..1), stamina 0..1, health 0..1, stride, sprinting, anim, animT, s, lateral, lap, progress, place, finished, finishTime }
  anim: 'run' (also idle/walk, chosen by speed) | 'kick' | 'slamL' | 'slamR' | 'jump' | 'stumble' | 'fall' | 'getup' | 'victory'. animT = seconds since it began.
footfall = { id, foot(0 L,1 R), x,y,z, speed, yaw, vx, vz, surface:'road'|'verge'|'veld' }
events: {type:'go'} {type:'hit', attacker, victim, kind:'kick'|'slamL'|'slamR', x,y,z, power 0..1} {type:'swing', id, kind} {type:'stumble', id} {type:'fall', id, x,y,z} {type:'jump', id} {type:'land', id, x,y,z, power} {type:'bump', a, b, power} {type:'lap', id, lap} {type:'finish', id, place, time} {type:'raceover', results}
actor (ostrich) = { update(dt, racer, frame), getFootWorld(foot, outVec3), getHeadWorld(outVec3), getBodyWorld(outVec3), dispose() }

## File ownership. Only edit files you own. If you need a change elsewhere, say so in your final report (or send it to the owner with SendMessage if you know the name).
| Area | Owner | Files |
|---|---|---|
| Ostrich model, rig, feathers, animation | `ostrich` | src/ostrich/, blender/ostrich*, public/models/ostrich* |
| Land: terrain, plants, rocks, props, fauna, asset optimisation | `world` | src/world/, shared/heights.js, tools/optimize*, public/models/*, public/tex/ground* |
| Sky, sun, shadows, IBL, haze, post-processing | `light` | src/render/, public/hdri/ |
| Dust, debris, feathers burst, footprints, heat shimmer | `dust` | src/fx/, public/tex/fx* |
| Race simulation, combat, AI, their tests | `game` | shared/sim.js, shared/ai.js, shared/combat.js, tests/sim* |
| Multiplayer server and client | `net` | server/, worker/, src/net/, tests/net* |
| Menus, HUD, sound | `ui` | src/ui/, src/audio/, public/audio/, public/fonts/ |
| Core loop, input, camera, track, config, index.html | lead | everything else |

## Look at your work
Vite already runs at http://localhost:5190 (HMR is off, every shot reloads). Do NOT start, stop or restart it.
`node tools/shot.mjs shots/<your-area>/a.png "shot=race&t=12&cam=side" shots/<your-area>/b.png "shot=stand&cam=hero"` then open the PNG with Read. One call can take several pairs: that is faster than many calls. A shared lock queues agents, so do not run other GPU browsers.
Params: `shot=race|stand`, `t` seconds, `cam=chase|side|hero|head|feet|body|back|aerial|pack|vista` or `cam=x,y,z,tx,ty,tz,fov` (ostrich space: left, up, forward), `breed=<id>`, `bots=N`, `s=<track metres>` (stand only), `skip=scatter,dust`, `q=low|medium|high|ultra`, `do=kick@11.5`, `ui=1`, `bench=1` (prints real GPU ms per frame), `freeze=1`. Flags: `--w --h --page /lab/x.html --eval "js"`.
A page is done when `window.__ready = true`. Make your own lab pages in lab/ if they help.
Critique your own shots harshly against real photographs, list the 3 worst things, fix them, repeat. Do at least 5 rounds. Looking at the picture is mandatory: never claim something looks good without having viewed it.

## Budget (Apple M5, 1600x900, q=high, everything on): 12 ms per frame in total
terrain 1.5, plants+rocks 2.5, 8 ostriches 2, dust+decals 1.5, shadows 1.5, post 3. Measure yours with bench, with and without `skip`.
Total download under 120 MB. Machine has 16 GB RAM and 11 GB free disk and seven agents share it: keep Blender headless, one at a time, close it; no process left running; keep commands under about a minute; put scratch files in shots/<area>/ and clean up big ones.

## Rules
- No git commits. The lead does it. Kill only processes you started, by pid.
- No Claude attribution anywhere.
- Final report: under 250 words. What exists, what you verified (numbers), known faults, changes you want in files you do not own.

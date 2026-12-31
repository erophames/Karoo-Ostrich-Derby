// Runs the shared RaceSim in the browser. NetSession has the same public interface.
import { RaceSim, NO_INPUT } from '../../shared/sim.js';
import { TICK } from '../../shared/config.js';
import { wrapAngle } from '../../shared/rng.js';
const LERP = ['x', 'y', 'z', 'speed', 'vx', 'vy', 'vz', 'lean', 'steer', 'stamina', 'health', 'stride', 'animT'];
export class LocalSession {
  constructor({ track, heights, racers, playerId, laps, seed, difficulty }) {
    this.sim = new RaceSim({ track, heights, racers, laps, seed, difficulty }); this.playerId = playerId; this.acc = 0; this.pending = [];
    this.prev = this.sim.racers.map((r) => ({ ...r })); this.racers = this.sim.racers.map((r) => ({ ...r })); this.edge = {};
  }
  get phase() { return this.sim.phase; } get raceTime() { return this.sim.raceTime; } get countdown() { return this.sim.countdown; } get laps() { return this.sim.laps; }
  update(dt, input = NO_INPUT) {
    for (const k of ['kick', 'slamL', 'slamR', 'jump']) if (input[k]) this.edge[k] = true; // never lose a tap between ticks
    this.acc = Math.min(this.acc + dt, 0.25);
    while (this.acc >= TICK) {
      this.sim.racers.forEach((r, i) => Object.assign(this.prev[i], r));
      this.sim.step(TICK, new Map([[this.playerId, { ...input, ...this.edge }]])); this.edge = {}; this.acc -= TICK; this.pending.push(...this.sim.drainEvents());
    }
    const a = this.acc / TICK;
    this.sim.racers.forEach((r, i) => {
      const o = this.racers[i], p = this.prev[i]; Object.assign(o, r);
      for (const k of LERP) if (!(k === 'animT' && (r.anim !== p.anim || r.animT < p.animT))) o[k] = p[k] + (r[k] - p[k]) * a;
      o.yaw = p.yaw + wrapAngle(r.yaw - p.yaw) * a;
    });
  }
  drainEvents() { const e = this.pending; this.pending = []; return e; }
  dispose() {}
}

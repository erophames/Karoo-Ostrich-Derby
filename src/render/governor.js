// Dynamic resolution. Pure logic, so it can be tested without a GPU: createGovernor({ max }) -> { scale, step(gpuMs, frameMs) -> true when the scale changed }
// Down quickly when frames are late. Up when the next step is predicted to fit, or as a trial after a calm time. A trial that fails makes the next trial wait longer.
const STEPS = [1, 0.88, 0.77, 0.67, 0.58, 0.5];
export function createGovernor({ max = 1, target = 16.7 } = {}) {
  let i = 0, late = 0, calm = 0, hold = 1.5, wait = 4, since = 1e9, up = false, wall = target;
  return {
    get scale() { return max * STEPS[i]; }, get wait() { return wait; },
    step(gpu, ms) { // gpu = smoothed GPU time of a frame or 0, ms = time since the last frame
      if (ms > 250) return false; const dt = ms / 1000; wall += (Math.min(ms, 60) - wall) * 0.06; since += dt; if (hold > 0) { hold -= dt; return false; }
      const over = wall > target * 1.08 && (!gpu || gpu > target * 0.8), smooth = wall < target * 1.06; // slow because of the GPU, not because of the CPU
      late = over ? late + dt : Math.max(0, late - dt * 2); calm = smooth ? calm + dt : Math.max(0, calm - dt * 0.5);
      if (up && since > 12) { up = false; wait = Math.max(4, wait / 2); } // the last step up has held: be brave again
      if (late > 0.7 && i < STEPS.length - 1) { if (up && since < 12) wait = Math.min(60, wait * 2); up = false; i++; late = calm = 0; hold = 1; since = 0; return true; }
      if (i > 0) { const next = gpu * (STEPS[i - 1] / STEPS[i]) ** 2, fits = gpu > 0 && next < target * 0.72; if (calm > (fits ? wait * 0.6 : wait * 1.5)) { i--; up = true; late = calm = 0; hold = 1; since = 0; return true; } }
      return false;
    },
  };
}

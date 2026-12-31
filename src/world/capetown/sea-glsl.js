// One wave model for the water mesh, the sheets on the sand and the spray. Time t in s, positions in world metres.
import { FIELD } from './sea-field.js';
export const PERIOD = 9.2;
export const SEA_GLSL = /* glsl */`
#define SEA_T ${PERIOD.toFixed(2)}
uniform highp sampler2D uBed; uniform sampler2D uFlow; uniform float uTime;
vec2 seaUv(vec2 p) { return (p - vec2(${FIELD.x0.toFixed(1)}, ${FIELD.z0.toFixed(1)})) / vec2(${FIELD.w.toFixed(1)}, ${FIELD.h.toFixed(1)}); }
float sHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float sNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f); return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y); }
float seaAlong(vec2 p) { return p.x * 0.94 + p.y * 0.34; }
float seaJit(float al) { return 0.20 * (sNoise(vec2(al / 75.0, 3.0)) - 0.5) + 0.05 * (sNoise(vec2(al / 14.0, 9.0)) - 0.5); }
// height of wave n, bigger ones come in sets
float seaAmp(float n, float al) { return 1.32 * (0.52 + 0.55 * sHash(vec2(n, 4.0)) + 0.22 * sin(n * 1.05)) * (0.62 + 0.76 * sNoise(vec2(al / 48.0 + n * 7.7, n * 3.1))); }
struct Surf { float h, dh, roll, trail, lip, thin, dep; };
// one wave at water depth dep: H = its height here, br = how much it has broken
void seaWave(float n, float al, float dep, out float H, out float br, out float st) {
  float A = seaAmp(n, al) * min(pow(5.0 / max(dep, 0.4), 0.25), 1.55), r = 1.25 * A / max(dep, 0.05) + 0.40 * (sNoise(vec2(al / 8.0, n * 3.7)) - 0.5) + 0.12 * (sNoise(vec2(al / 1.7, n * 9.1)) - 0.5);
  br = smoothstep(0.86, 1.12, r); st = smoothstep(0.30, 0.95, r); H = mix(A, min(A, 0.62 * dep + 0.10), br); }
Surf seaSurf(vec2 p, vec4 bed) {
  Surf s; float al = seaAlong(p), dep = max(-bed.g, 0.0), c = sqrt(9.81 * max(dep, 0.16)), u = (uTime - bed.r) / SEA_T + seaJit(al), n = floor(u), f = u - n;
  float H0, b0, s0, H1, b1, s1; seaWave(n, al, dep, H0, b0, s0); seaWave(n + 1.0, al, dep, H1, b1, s1);
  float xb = f * SEA_T * c, xf = (1.0 - f) * SEA_T * c, wb = mix(max(9.0, c * 1.5), 5.0, s0), wf = mix(max(9.0, c * 1.5), 1.05 + 0.5 * H1, s1);
  float kb = 1.0 / (1.0 + (xb / wb) * (xb / wb)), kf = exp(-pow(xf / wf, 1.7));
  s.h = H0 * kb + H1 * kf - 0.16 * mix(H0, H1, f); s.dh = H0 * kb * kb * 2.0 * xb / (wb * wb) - H1 * kf * 1.7 * pow(max(xf, 1e-3) / wf, 0.7) / wf;
  float edge = min(min(p.x + 900.0, 700.0 - p.x), p.y + 780.0), k = smoothstep(0.0, 160.0, edge) * smoothstep(0.02, 0.5, dep); s.h *= k; s.dh *= k;
  s.roll = k * max(b1 * smoothstep(wf * 2.1, wf * 1.1, xf), b0 * smoothstep(3.4, 0.6, xb)); s.trail = k * b0 * exp(-f * SEA_T / 3.6);
  s.lip = k * max(smoothstep(0.86, 1.0, s1) * (1.0 - b1) * exp(-xf * xf * 6.0), smoothstep(0.86, 1.0, s0) * (1.0 - b0) * exp(-xb * xb * 2.0));
  s.thin = k * (1.0 - b1) * s1 * smoothstep(0.35, 0.95, kf) * step(xf, xb); s.dep = dep; return s; }
`;

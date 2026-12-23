// Orbit maths. The GLSL here and the JS below must stay in step: the shader draws
// the dots, the JS finds the one under the cursor.
import { NEVER } from './data.js';
const TAU = Math.PI * 2;
export const SPREAD_PLANE = 900; // days for a group's orbital planes to fan out
export const SPREAD_PHASE = 25; // days for a group to string out along its orbit

export const orbitGLSL = /* glsl */ `
  #define TAU 6.283185307179586
  uniform float uDay, uToday, uVis;
  float grown(float age, float full, float T) {
    return clamp((1.0 - exp(-max(age, 0.0) / T)) / (1.0 - exp(-max(full, 1.0) / T)), 0.0, 1.0);
  }
  // o = a, n, seed | s = e, inc, raan, argp (0..1) | d = dRaan, dMa (-1..1) | t = born, died, opEnd, ma (raw)
  vec3 orbitPos(vec3 o, vec4 s, vec2 d, vec4 t, float back) {
    float age = uDay - t.x, full = uToday - t.x;
    float e = s.x;
    float inc = s.y * 3.141592653589793;
    float raan = s.z * TAU - d.x * TAU * (1.0 - grown(age, full, ${SPREAD_PLANE.toFixed(1)}));
    float M = t.w / 65536.0 * TAU - d.y * TAU * (1.0 - grown(age, full, ${SPREAD_PHASE.toFixed(1)})) + o.y * uVis - back;
    M = mod(M + 3.141592653589793, TAU) - 3.141592653589793;
    float E = M + e * sin(M) / (1.0 - sin(M + e) + sin(M));
    int turns = e < 0.06 ? 2 : 5; // near-circular orbits settle at once
    for (int i = 0; i < turns; i++) E -= (E - e * sin(E) - M) / (1.0 - e * cos(E));
    float w = s.w * TAU;
    vec2 p = vec2(cos(E) - e, sqrt(1.0 - e * e) * sin(E)) * o.x;
    // The last weeks of a low orbit spiral down into the air.
    if (t.y < 65535.0 && o.x < 1.25) {
      float r = length(p);
      p *= mix(1.012, r, smoothstep(0.0, 45.0, t.y - uDay)) / r;
    }
    vec2 q = vec2(p.x * cos(w) - p.y * sin(w), p.x * sin(w) + p.y * cos(w));
    float cr = cos(raan), sr = sin(raan), ci = cos(inc), si = sin(inc);
    vec3 eci = vec3(q.x * cr - q.y * ci * sr, q.x * sr + q.y * ci * cr, q.y * si);
    return vec3(eci.x, eci.z, -eci.y);
  }`;

const grown = (age, full, T) => Math.min(1, Math.max(0, (1 - Math.exp(-Math.max(age, 0) / T)) / (1 - Math.exp(-Math.max(full, 1) / T))));
const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

export function orbitPos(c, i, day, today, vis, back, out) {
  const age = day - c.born[i], full = today - c.born[i];
  const e = c.e[i] / 65535, inc = (c.inc[i] / 65535) * Math.PI, a = c.a[i];
  const raan = (c.raan[i] / 65535) * TAU - (c.dRaan[i] / 32767) * TAU * (1 - grown(age, full, SPREAD_PLANE));
  let M = (c.ma[i] / 65536) * TAU - (c.dMa[i] / 32767) * TAU * (1 - grown(age, full, SPREAD_PHASE)) + c.n[i] * vis - back;
  M = ((((M + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  let E = M + (e * Math.sin(M)) / (1 - Math.sin(M + e) + Math.sin(M));
  for (let k = 0; k < 5; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const w = (c.argp[i] / 65535) * TAU;
  let px = (Math.cos(E) - e) * a, py = Math.sqrt(1 - e * e) * Math.sin(E) * a;
  if (c.died[i] < NEVER && a < 1.25) {
    const r = Math.hypot(px, py), k = (1.012 + (r - 1.012) * smooth((c.died[i] - day) / 45)) / r;
    px *= k; py *= k;
  }
  const qx = px * Math.cos(w) - py * Math.sin(w), qy = px * Math.sin(w) + py * Math.cos(w);
  const cr = Math.cos(raan), sr = Math.sin(raan), ci = Math.cos(inc), si = Math.sin(inc);
  out.x = qx * cr - qy * ci * sr;
  out.y = qy * si;
  out.z = -(qx * sr + qy * ci * cr);
  return out;
}

/** Carry the packed angles from build time to `now` (days since 1957) with secular J2 drift. */
export function advance(c, meta, now) {
  const dt = now - meta.refDay;
  const MU = 398600.4418, RE = 6378.137, J2 = 1.08262668e-3;
  for (let i = 0; i < meta.count; i++) {
    const a = c.a[i] * RE, e = c.e[i] / 65535, ci = Math.cos((c.inc[i] / 65535) * Math.PI);
    const n = Math.sqrt(MU / a ** 3) * 86400, k = 1.5 * J2 * (RE / (a * (1 - e * e))) ** 2 * n;
    const turn = (arr, rate, full) => { const t = arr[i] / full + (rate * dt) / TAU; arr[i] = Math.min(65535, Math.round((t - Math.floor(t)) * full)); };
    turn(c.raan, -k * ci, 65535);
    turn(c.argp, k * (2.5 * ci * ci - 0.5), 65535);
    turn(c.ma, n, 65536);
    c.n[i] /= 1440; // rad/day to rad/min
  }
}

/** Greenwich sidereal angle in radians. */
export function gmst(day) {
  const d = day + 2435839.5 - 2451545; // 1957-01-01 is JD 2435839.5
  const t = ((280.46061837 + 360.98564736629 * d) * Math.PI) / 180;
  return ((t % TAU) + TAU) % TAU;
}

/** Unit vector to the Sun in scene axes. Good to about a degree. */
export function sunDir(day) {
  const d = day + 2435839.5 - 2451545, r = Math.PI / 180;
  const g = (357.529 + 0.98560028 * d) * r, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, ob = 23.439 * r;
  return [Math.cos(L), Math.sin(ob) * Math.sin(L), -Math.cos(ob) * Math.sin(L)];
}

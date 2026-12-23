// What a person standing on the ground can see. Scene axes: x to the equinox, y north, distances in Earth radii.
import { gmst, sunDir } from './orbit.js';
import { EPOCH } from './data.js';
export const RE = 6378.137;
const DEG = Math.PI / 180, E2 = 0.00669438;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const dayOfMs = (ms) => (ms - EPOCH) / 864e5;

export function observer(lat, lon, ms) {
  const p = lat * DEG, l = lon * DEG + gmst(dayOfMs(ms)), sp = Math.sin(p), cp = Math.cos(p), sl = Math.sin(l), cl = Math.cos(l);
  const n = 1 / Math.sqrt(1 - E2 * sp * sp);
  return { pos: [n * cp * cl, n * (1 - E2) * sp, -n * cp * sl], up: [cp * cl, sp, -cp * sl], east: [-sl, 0, -cl], north: [-sp * cl, cp, sp * sl] };
}
/** Elevation and azimuth in degrees, range in km. */
export function look(o, x, y, z) {
  const d = [x - o.pos[0], y - o.pos[1], z - o.pos[2]], r = Math.hypot(...d);
  return { el: Math.asin(dot(d, o.up) / r) / DEG, az: (Math.atan2(dot(d, o.east), dot(d, o.north)) / DEG + 360) % 360, km: r * RE };
}
export function sunlit(x, y, z, s) {
  const along = x * s[0] + y * s[1] + z * s[2];
  return along > 0 || x * x + y * y + z * z - along * along > 1;
}
export const sunHeight = (o, ms) => Math.asin(Math.min(1, dot(sunDir(dayOfMs(ms)), o.up))) / DEG;
const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compass = (az) => POINTS[Math.round(az / 45) % 8];

/** Passes above `min` degrees. `at(ms)` returns a scene position or null. */
export function passes(at, lat, lon, from, hours = 48, min = 10) {
  const out = []; let cur = null;
  for (let t = from; t < from + hours * 3600e3; t += 20e3) {
    const p = at(t); if (!p) break;
    const o = observer(lat, lon, t), l = look(o, ...p);
    if (l.el >= min) {
      cur ??= { start: t, from: l.az, top: -1 };
      if (l.el > cur.top) Object.assign(cur, { top: l.el, peak: t, az: l.az, dark: sunHeight(o, t) < -6, lit: sunlit(...p, sunDir(dayOfMs(t))) });
      cur.end = t;
    } else if (cur) { out.push(cur); cur = null; if (out.length >= 6) break; }
  }
  if (cur) out.push(cur);
  return out;
}

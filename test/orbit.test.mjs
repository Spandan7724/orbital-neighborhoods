import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { json2satrec, propagate, gstime } from 'satellite.js';
import { orbitPos, advance, gmst } from '../src/orbit.js';
import { tally, dayOf, EPOCH, NEVER } from '../src/data.js';
import { parseCsv, vagueDay } from '../scripts/lib.mjs';

const root = new URL('../', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('public/data/meta.json', root)));
const details = JSON.parse(readFileSync(new URL('public/data/details.json', root)));
const load = () => {
  const b = gunzipSync(readFileSync(new URL('public/data/orbits.bin', root)));
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  const T = { Float32Array, Uint16Array, Int16Array, Uint8Array };
  return Object.fromEntries(meta.layout.map(([n, t, o]) => [n, new T[t](buf, o, meta.count)]));
};

test('today\'s dots land where SGP4 puts them', () => {
  const c = load();
  const now = meta.refDay + 0.5, date = new Date(EPOCH + now * 864e5);
  advance(c, meta, now);
  const index = new Map(details.id.map((id, i) => [id, i]));
  const rows = parseCsv(readFileSync(new URL('data-cache/gp-active.csv', root), 'utf8'));
  const err = [], out = {};
  for (let k = 0; k < rows.length; k += 7) {
    const i = index.get(+rows[k].NORAD_CAT_ID);
    if (i === undefined) continue;
    const s = propagate(json2satrec(rows[k]), date)?.position;
    if (!s) continue;
    orbitPos(c, i, now, now, 0, 0, out);
    err.push(Math.hypot(out.x * 6378.137 - s.x, -out.z * 6378.137 - s.y, out.y * 6378.137 - s.z));
  }
  err.sort((x, y) => x - y);
  const q = (p) => err[Math.floor(p * err.length)];
  console.log(`# SGP4 difference over ${err.length} satellites: median ${q(0.5).toFixed(1)} km, 95% ${q(0.95).toFixed(1)} km`);
  assert.ok(err.length > 2000);
  assert.ok(q(0.5) < 40, `median ${q(0.5)}`);
  assert.ok(q(0.95) < 200, `p95 ${q(0.95)}`);
});

test('sidereal time agrees with satellite.js', () => {
  const day = dayOf(2026, 12, 23) + 0.3;
  const d = Math.abs(gmst(day) - gstime(new Date(EPOCH + day * 864e5)));
  assert.ok(Math.min(d, Math.PI * 2 - d) < 1e-3);
});

test('counters match a direct scan', () => {
  const c = load(), t = tally(c, meta);
  for (const day of [dayOf(1957, 10, 5), dayOf(1975), dayOf(2007, 1, 10), dayOf(2007, 6), dayOf(2022), meta.today]) {
    let n = 0;
    for (let i = 0; i < meta.count; i++) n += c.born[i] <= day && c.died[i] > day;
    assert.equal(t.all[day], n);
  }
  assert.equal(t.all[dayOf(1957, 10, 3)], 0);
});

test('fragments start as a cluster in one plane and later spread out', () => {
  const c = load(), out = {};
  const ids = []; for (let i = 0; i < meta.count; i++) if (c.flags[i] >> 4 === 1 && c.kind[i] === 3) ids.push(i);
  const spread = (day) => {
    const m = [0, 0, 0];
    for (const i of ids) { orbitPos(c, i, day, meta.today, 0, 0, out); const r = Math.hypot(out.x, out.y, out.z); m[0] += out.x / r; m[1] += out.y / r; m[2] += out.z / r; }
    return Math.hypot(...m) / ids.length; // 1 = one point, 0 = a full shell
  };
  assert.ok(ids.every((i) => c.born[i] >= dayOf(2007, 1, 11)));
  assert.ok(spread(dayOf(2007, 1, 11)) > 0.9, `at break-up ${spread(dayOf(2007, 1, 11))}`);
  assert.ok(spread(dayOf(2012)) < 0.3, `five years on ${spread(dayOf(2012))}`);
});

test('famous objects survive dockings, renames and collisions', () => {
  const c = load();
  for (const id of [5, 20580, 25544, 24946]) assert.equal(c.died[details.id.indexOf(id)], NEVER, `#${id}`);
  assert.equal(vagueDay('2007 Jan 11 2226?') | 0, dayOf(2007, 1, 11));
  assert.equal(vagueDay('-'), null);
});

const { lenses, tallyLens } = await import('../src/lenses.js');
test('every colour lens accounts for every object, every day', () => {
  const c = load(), all = tally(c, meta).all;
  for (const lens of Object.values(lenses)) {
    const layers = tallyLens(c, meta, lens);
    for (const day of [dayOf(1958, 6), dayOf(1986), dayOf(2008, 3), meta.today]) {
      assert.equal(layers.reduce((s, l) => s + l[day], 0), all[day], `${lens.label} on ${day}`);
      const scan = lens.classes.map(() => 0);
      for (let i = 0; i < meta.count; i++) if (c.born[i] <= day && c.died[i] > day) scan[lens.at(c, i, day)]++;
      assert.deepEqual(layers.map((l) => l[day]), scan, `${lens.label} classes on ${day}`);
    }
  }
});

test('live view: overhead angles and in-between positions agree with satellite.js', async () => {
  const { observer, look, passes, RE } = await import('../src/observe.js');
  const { Live } = await import('../src/live.js');
  const { ecfToLookAngles, eciToEcf } = await import('satellite.js');
  const iss = json2satrec(parseCsv(readFileSync(new URL('data-cache/gp-active.csv', root), 'utf8')).find((r) => r.NORAD_CAT_ID === '25544'));
  const lat = 19.07, lon = 72.88, t0 = EPOCH + meta.refDay * 864e5, scene = (p) => [p.x / RE, p.z / RE, -p.y / RE];
  const gd = { latitude: (lat * Math.PI) / 180, longitude: (lon * Math.PI) / 180, height: 0 };
  for (let k = 0; k < 40; k++) {
    const t = t0 + k * 7 * 60e3, p = propagate(iss, new Date(t)).position;
    const ref = ecfToLookAngles(gd, eciToEcf(p, gstime(new Date(t)))), mine = look(observer(lat, lon, t), ...scene(p));
    assert.ok(Math.abs(mine.el - (ref.elevation * 180) / Math.PI) < 0.05);
    assert.ok(Math.abs(((mine.az - (ref.azimuth * 180) / Math.PI + 540) % 360) - 180) < 0.2);
  }
  const list = passes((t) => scene(propagate(iss, new Date(t)).position), lat, lon, t0);
  assert.ok(list.length >= 2 && list.every((p) => p.top >= 10 && p.end - p.start < 12 * 60e3));
  const a = propagate(iss, new Date(t0)), b = propagate(iss, new Date(t0 + 60e3)).position, out = {};
  Live.prototype.at.call({ slot: [0], pos: scene(a.position), vel: scene(a.velocity), t0 }, 0, out, t0 + 60e3);
  assert.ok(Math.hypot(out.x * RE - b.x, out.y * RE - b.z, out.z * RE + b.y) < 1.5);
});

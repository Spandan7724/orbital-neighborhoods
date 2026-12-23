// Merges GCAT (history) with CelesTrak (current elements) into two static files:
//   public/data/orbits.bin    one struct of arrays, read by the shader
// Both .bin files are gzipped here, because hosts rarely compress unknown types.
//   public/data/gp.bin        raw current elements for the live SGP4 view
//   public/data/details.json  names and stories, loaded after first paint
//   public/data/meta.json     column layout, launches, key moments, totals
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { MU, RE, TAU, NEVER, EPOCH, vagueDay, parseTsv, parseCsv, hash, wrap, wrapPi, j2Rates } from './lib.mjs';

const cache = (n) => readFile(new URL(`../data-cache/${n}`, import.meta.url), 'utf8');
const OUT = new URL('../public/data/', import.meta.url);
const [sat, sat100, psat, psat100, ecat, launchT, orgsT, sitesT, ctSat, ...gpT] = await Promise.all(
  ['satcat.tsv', 'satcat100k.tsv', 'psatcat.tsv', 'psatcat100k.tsv', 'ecat.tsv', 'launch.tsv', 'orgs.tsv', 'sites.tsv',
    'celestrak-satcat.csv', 'gp-active.csv', 'gp-deb.csv', 'gp-rb.csv', 'gp-cosmos.csv', 'gp-vanguard.csv'].map(cache));

const refDay = (Date.now() - EPOCH) / 864e5;
const num = (s) => { const v = parseFloat(s); return Number.isFinite(v) ? v : null; };
const deg = Math.PI / 180;

// ---- current elements, all advanced to one reference time ----
const gp = new Map();
for (const row of gpT.flatMap(parseCsv)) {
  const id = +row.NORAD_CAT_ID;
  const day = (Date.parse(row.EPOCH + 'Z') - EPOCH) / 864e5;
  if (gp.has(id) && gp.get(id).day >= day) continue;
  const revs = +row.MEAN_MOTION, e = +row.ECCENTRICITY, inc = +row.INCLINATION * deg;
  const a = Math.cbrt(MU / ((revs * TAU) / 86400) ** 2);
  const r = j2Rates(a, e, inc), dt = refDay - day;
  gp.set(id, {
    raw: [revs, e, +row.INCLINATION, +row.RA_OF_ASC_NODE, +row.ARG_OF_PERICENTER, +row.MEAN_ANOMALY, +row.BSTAR],
    day, a, e, inc,
    raan: wrap(+row.RA_OF_ASC_NODE * deg + r.raan * dt),
    argp: wrap(+row.ARG_OF_PERICENTER * deg + r.argp * dt),
    ma: wrap(+row.MEAN_ANOMALY * deg + (revs * dt + +row.MEAN_MOTION_DOT * dt * dt) * TAU),
  });
}
const ct = new Map(parseCsv(ctSat).map((r) => [+r.NORAD_CAT_ID, r]));

// ---- phases: the main file holds an object's first phase, ecat holds the rest ----
const later = new Map();
for (const r of parseTsv(ecat)) {
  if (!later.has(r.JCAT)) later.set(r.JCAT, []);
  later.get(r.JCAT).push(r);
}
const pay = new Map(parseTsv(psat).concat(parseTsv(psat100)).map((r) => [r.JCAT, r]));
const rows = parseTsv(sat).concat(parseTsv(sat100)).filter((r) => r.Status !== 'ERR');

const KIND = { P: 0, R: 1, C: 2 };
// Country groups for the colour lens. Anything unlisted is 'Everyone else'.
const NATION = { US: 0, SU: 1, RU: 1, CN: 2, J: 4, IN: 5 };
for (const s of 'F D I E UK L LUX NL S N DK CH B P FI PL CZ CSSR GR A H HU RO R EE LT LV BG BGR IE SI SK HR MC CYM I-ESA I-ESRO I-EU I-EUM I-EUT I-ELDO ESA EU'.split(' ')) NATION[s] = 3;
const EVENTS = [
  { id: 1, parent: 'S25730', from: '2007 Jan 11', to: '2007 Dec 31', tag: '1999-025' },
  { id: 2, parent: 'S22675', from: '2009 Feb 10', to: '2009 Dec 31', tag: '1993-036' },
  { id: 3, parent: 'S24946', from: '2009 Feb 10', to: '2009 Dec 31', tag: '1997-051' },
  { id: 4, parent: 'S13552', from: '2021 Nov 15', to: '2021 Dec 31', tag: '1982-092' },
].map((e) => ({ ...e, from: vagueDay(e.from), to: vagueDay(e.to) }));

const objs = [];
let skipped = 0;
for (const r of rows) {
  const id = +r.Satcat;
  const launch = vagueDay(r.LDate);
  let born = vagueDay(r.SDate) ?? launch;
  if (born === null) { skipped++; continue; }
  if (launch !== null && born < launch) born = launch;
  if (born > refDay) born = refDay;
  const live = gp.get(id);

  // The last phase decides whether it is still up. Docking or a rename is not an ending.
  const phases = [r, ...(later.get(r.JCAT) ?? [])];
  let last = r, lastStart = born;
  for (const p of phases) { const s = vagueDay(p.SDate) ?? 0; if (s >= lastStart) { last = p; lastStart = s; } }
  let died = vagueDay(last.DDate);
  if (live) died = null;
  if (died !== null && died < born) died = born;

  const kind = KIND[r.Type[0]] ?? 3;
  let orbit, real = 0;
  const c = ct.get(id);
  const starlink = /^Starlink/.test(r.PLName) || /^Starlink/.test(r.Name);
  if (live) { orbit = live; real = 1; } else {
    let peri = num(r.Perigee), apo = num(r.Apogee), inc = num(r.Inc);
    if (died === null && c && num(c.PERIGEE)) { peri = num(c.PERIGEE); apo = num(c.APOGEE); inc = num(c.INCLINATION); }
    // GCAT lists many Starlinks at their drop-off orbit; most then climbed to about 550 km.
    if (starlink && kind === 0 && peri < 450 && ((died ?? refDay) - born) > 120) peri = apo = 540 + hash(r.JCAT) * 15;
    if (!(apo > 0)) { peri = 200; apo = 220; inc ??= 51.6; }
    peri = Math.min(Math.max(peri, 140), 380000); apo = Math.min(Math.max(apo, peri), 400000);
    const a = RE + (peri + apo) / 2;
    orbit = { a, e: (apo - peri) / 2 / a, inc: (inc ?? 0) * deg, raan: null, argp: hash(r.JCAT + 'w') * TAU, ma: null };
  }
  const p = pay.get(r.JCAT);
  let opEnd = 0;
  if (kind === 0) {
    const t = p?.TDate ?? '-';
    opEnd = t === '*' ? null : vagueDay(t) ?? vagueDay(p?.TLast ?? '') ?? born;
  }
  const ev = EVENTS.find((e) => kind !== 0 && r.Launch_Tag === e.tag && born >= e.from && born < e.to + 1);
  const isEvent = born - (launch ?? born) > 3;
  objs.push({
    r, id, jcat: r.JCAT, born, died, opEnd, kind, real, starlink, orbit, last, p, ev: ev?.id ?? 0,
    parent: ev && isEvent ? ev.parent : r.Parent,
    group: ev ? `E:${ev.id}` : isEvent ? `E:${r.Parent}:${Math.floor(born)}` : `L:${r.Launch_Tag}`,
  });
}

// ---- birth planes: everything in a group starts together, then spreads ----
const byId = new Map(objs.map((o) => [o.jcat, o]));
const groups = new Map();
for (const o of objs) { if (!groups.has(o.group)) groups.set(o.group, []); groups.get(o.group).push(o); }
const planeOf = new Map();
function plane(key, members) {
  if (planeOf.has(key)) return planeOf.get(key);
  const parent = key[0] === 'E' ? byId.get(members[0].parent) : null;
  const lead = parent ?? members.find((m) => m.real && m.kind === 0) ?? members.find((m) => m.real) ?? members[0];
  const ns = members.map((m) => j2Rates(m.orbit.a, 0, 0).n).sort((x, y) => x - y);
  const res = {
    raan: lead.orbit.raan ?? hash(key[0] === 'E' ? 'L:' + members[0].r.Launch_Tag : key) * TAU,
    u: hash(key + 'u') * TAU, n: ns[ns.length >> 1], lead,
  };
  planeOf.set(key, res);
  return res;
}
for (const [key, members] of groups) {
  const g = plane(key, members);
  const gRate = j2Rates(g.lead.orbit.a, g.lead.orbit.e, g.lead.orbit.inc).raan;
  for (const m of members) {
    const o = m.orbit;
    const drift = j2Rates(o.a, o.e, o.inc).raan - gRate;
    const h = hash(m.jcat);
    if (o.raan === null) {
      const spread = m.kind === 3 || m.starlink ? h * TAU : h * 0.7;
      m.dRaan = Math.sign(drift || 1) * spread;
      o.raan = wrap(g.raan + m.dRaan);
      o.ma = hash(m.jcat + 'm') * TAU;
    } else {
      m.dRaan = drift >= 0 ? wrap(o.raan - g.raan) : wrap(o.raan - g.raan) - TAU;
      if (Math.abs(m.dRaan) > TAU - 0.12) m.dRaan = wrapPi(m.dRaan); // station-kept neighbours, not a full lap
    }
    m.dMa = wrapPi(o.argp + o.ma - g.u);
    const n = j2Rates(o.a, 0, 0).n;
    m.nVis = Math.abs(n / g.n - 1) < 0.15 ? g.n : n;
  }
}
objs.sort((x, y) => x.born - y.born || x.id - y.id);

// ---- pack ----
const N = objs.length;
const cols = {
  a: Float32Array, n: Float32Array,
  e: Uint16Array, inc: Uint16Array, raan: Uint16Array, argp: Uint16Array, ma: Uint16Array,
  dRaan: Int16Array, dMa: Int16Array, born: Uint16Array, died: Uint16Array, opEnd: Uint16Array,
  kind: Uint8Array, flags: Uint8Array, nation: Uint8Array,
};
const col = Object.fromEntries(Object.entries(cols).map(([k, T]) => [k, new T(N)]));
const u16 = (x) => Math.round((wrap(x) / TAU) * 65536) & 65535;
objs.forEach((o, i) => {
  col.a[i] = o.orbit.a / RE; col.n[i] = o.nVis;
  col.e[i] = Math.round(Math.min(o.orbit.e, 0.999) * 65535);
  col.inc[i] = Math.round((o.orbit.inc / Math.PI) * 65535);
  col.raan[i] = u16(o.orbit.raan); col.argp[i] = u16(o.orbit.argp); col.ma[i] = u16(o.orbit.ma);
  col.dRaan[i] = Math.round((o.dRaan / TAU) * 32767); col.dMa[i] = Math.round((o.dMa / TAU) * 32767);
  col.born[i] = Math.floor(o.born);
  col.died[i] = o.died === null ? NEVER : Math.floor(o.died);
  col.opEnd[i] = o.opEnd === null ? NEVER : Math.max(0, Math.floor(o.opEnd));
  col.nation[i] = NATION[o.r.State] ?? 6; col.kind[i] = o.kind; col.flags[i] = o.real | (o.starlink ? 2 : 0) | (o.ev << 4);
});
const layout = []; let offset = 0;
for (const [k, arr] of Object.entries(col)) { layout.push([k, cols[k].name, offset]); offset += arr.byteLength; }
const bin = Buffer.concat(Object.values(col).map((a) => Buffer.from(a.buffer)));

const tracked = objs.map((o, i) => [o, i]).filter(([o]) => o.real);
const M = tracked.length;
const gpEpoch = new Float64Array(M), gpIndex = new Uint32Array(M), gpEl = new Float32Array(M * 7);
tracked.forEach(([o, i], k) => { const g = gp.get(o.id); gpEpoch[k] = g.day; gpIndex[k] = i; gpEl.set(g.raw, k * 7); });
const gpBin = Buffer.concat([gpEpoch, gpIndex, gpEl].map((a) => Buffer.from(a.buffer)));

// ---- stories ----
const orgs = new Map(parseTsv(orgsT).map((r) => [r.Code, r]));
const sites = new Map(parseTsv(sitesT).map((r) => [r.Site, r]));
const pick = (...v) => v.find((x) => x && x !== '-') ?? '';
const STATES = { SU: 'Soviet Union', RU: 'Russia', US: 'United States', CN: 'China', F: 'France', J: 'Japan', IN: 'India', UK: 'United Kingdom', D: 'Germany', I: 'Italy', E: 'Spain', CA: 'Canada', AU: 'Australia', IL: 'Israel', KR: 'South Korea', NZ: 'New Zealand', L: 'Luxembourg', LUX: 'Luxembourg', 'I-ESA': 'European Space Agency', 'I-INT': 'Intelsat', IR: 'Iran', BR: 'Brazil', AR: 'Argentina', UAE: 'United Arab Emirates', TR: 'Turkey', FI: 'Finland', NL: 'Netherlands', S: 'Sweden', N: 'Norway', DK: 'Denmark', CH: 'Switzerland', KP: 'North Korea', KORS: 'South Korea', UA: 'Ukraine', KZ: 'Kazakhstan', B: 'Belgium', P: 'Portugal', T: 'Thailand', RI: 'Indonesia', MX: 'Mexico', SG: 'Singapore', TW: 'Taiwan', SA: 'Saudi Arabia', ESA: 'European Space Agency' };
const stateName = (s) => STATES[s] ?? pick(orgs.get(s)?.EName, orgs.get(s)?.Name, s);
const table = () => { const m = new Map(), v = []; return { v, add(k, make) { if (!m.has(k)) { m.set(k, v.length); v.push(make()); } return m.get(k); } }; };
const owners = table(), launches = table(), vehicles = table(), places = table(), parents = table(), cats = table(), ends = table();
const launchRows = new Map();
for (const r of parseTsv(launchT)) if (/^O/.test(r.LaunchCode)) launchRows.set(r.Launch_Tag, r);
// GCAT prefers native names; a few are far better known by another.
const KNOWN = { 1: 'Sputnik 1 rocket', 2: 'Sputnik 1', 3: 'Sputnik 2', 5: 'Vanguard 1', 25544: 'International Space Station (Zarya)' };
const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const D = { alt: [], name: [], id: [], owner: [], launch: [], parent: [], cat: [], end: [] };
for (const o of objs) {
  const { r } = o;
  const name = KNOWN[o.id] ?? pick(r.Name, r.PLName, 'Unnamed object').replace(/^deb (.+)$/i, '$1 fragment'), alt = ct.get(o.id)?.OBJECT_NAME ?? '';
  D.name.push(name);
  D.alt.push(alt && plain(alt) !== plain(name) ? alt : 0);
  D.id.push(o.id);
  D.owner.push(owners.add(r.Owner, () => { const g = orgs.get(r.Owner); return [pick(g?.EName, g?.Name, g?.ShortName, r.Owner), stateName(r.State)]; }));
  D.launch.push(launches.add(r.Launch_Tag, () => {
    const l = launchRows.get(r.Launch_Tag), s = l && sites.get(l.Launch_Site);
    return [r.Launch_Tag, Math.floor(vagueDay(r.LDate) ?? o.born), l ? vehicles.add(l.LV_Type, () => l.LV_Type) : -1,
      l ? places.add(l.Launch_Site, () => pick(s?.EName, s?.Name, s?.ShortName, l.Launch_Site)) : -1];
  }));
  const par = byId.get(o.parent);
  D.parent.push(par && o.kind === 3 ? parents.add(par.jcat, () => pick(par.r.Name, par.r.PLName)) : -1);
  D.cat.push(o.p ? cats.add(o.p.Category, () => o.p.Category) : -1);
  D.end.push(o.died === null ? -1 : ends.add(o.last.Status, () => o.last.Status));
}
const details = { ...D, owners: owners.v, launches: launches.v, vehicles: vehicles.v, places: places.v, parents: parents.v, cats: cats.v, ends: ends.v };

const launchDays = [...launchRows.values()].filter((r) => r.LaunchCode.startsWith('OS')).map((r) => Math.floor(vagueDay(r.Launch_Date))).filter((d) => d >= 0 && d <= refDay).sort((x, y) => x - y);
const up = (day) => objs.reduce((s, o) => s + (Math.floor(o.born) <= day && (o.died === null || Math.floor(o.died) > day)), 0);
const frag = (...ids) => { const f = objs.filter((o) => ids.includes(o.ev) && o.kind === 3); return { total: f.length, up: f.filter((o) => o.died === null).length }; };
const today = Math.floor(refDay);
const meta = {
  generated: new Date().toISOString(), refDay, today, count: N, layout, launchDays,
  fragments: { fengyun: frag(1), collision: frag(2, 3), cosmos1408: frag(4) },
  realToday: objs.filter((o) => o.real).length, upToday: up(today),
  index: { vanguard: objs.findIndex((o) => o.id === 5), sputnik: objs.findIndex((o) => o.id === 2) },
};

// ---- refuse to publish something implausible ----
const at = (s) => up(vagueDay(s));
const checks = {
  'two objects after Sputnik': at('1957 Oct 5') === 2,
  'Fengyun-1C fragments all dated 2007 or later': objs.filter((o) => o.ev === 1).length > 3000,
  '2007 jump visible': at('2007 Dec 31') - at('2006 Dec 31') > 2500,
  'today above 30,000': meta.upToday > 30000,
  'most of today has real elements': meta.realToday / meta.upToday > 0.8,
  'ISS, Hubble, Vanguard 1 still up': [25544, 20580, 5].every((id) => objs.find((o) => o.id === id)?.died === null),
};
for (const [k, ok] of Object.entries(checks)) console.log(ok ? 'ok  ' : 'FAIL', k);
if (Object.values(checks).includes(false)) { console.error('Nothing written; the previous data files are untouched.'); process.exit(1); }

await mkdir(OUT, { recursive: true });
for (const [name, body] of [['orbits.bin', gzipSync(bin, { level: 9 })], ['gp.bin', gzipSync(gpBin, { level: 9 })], ['details.json', JSON.stringify(details)], ['meta.json', JSON.stringify(meta)]]) {
  const tmp = new URL(name + '.part', OUT);
  await writeFile(tmp, body); await rename(tmp, new URL(name, OUT));
  console.log(name, (body.length / 1e6).toFixed(2), 'MB,', (gzipSync(body).length / 1e6).toFixed(2), 'MB gzipped');
}
console.log({ N, skipped, upToday: meta.upToday, realToday: meta.realToday, launches: launchDays.length, ...meta.fragments });
console.log('in orbit', Object.fromEntries([1957, 1960, 1970, 1980, 1990, 2000, 2006, 2007, 2009, 2019, 2021, 2024].map((y) => [y, at(`${y} Dec 31`)])));
const odd = {}; for (const o of objs) if (o.died !== null && !/^(R|D|L|AR|AL|DS|E|LF|S)/.test(o.last.Status)) odd[o.last.Status] = (odd[o.last.Status] ?? 0) + 1;
console.log('endings that are not re-entry or departure', odd);

export const MU = 398600.4418; // km^3/s^2
export const RE = 6378.137; // km
export const J2 = 1.08262668e-3;
export const TAU = Math.PI * 2;
export const NEVER = 65535;
export const EPOCH = Date.UTC(1957, 0, 1);

const MONTHS = 'JanFebMarAprMayJunJulAugSepOctNovDec';

/** GCAT vague date ("2007 Jan 11 2226?", "1962 Mar", "1970") to days since 1957-01-01, or null. */
export function vagueDay(s) {
  const m = /^(\d{4})(?:\s+([A-Z][a-z]{2}))?(?:\s+(\d{1,2}))?(?:\s+(\d{2})(\d{2}))?/.exec(s.trim());
  if (!m) return null;
  const mon = m[2] ? MONTHS.indexOf(m[2]) / 3 : 6;
  const day = m[3] ? +m[3] : m[2] ? 15 : 1;
  return (Date.UTC(+m[1], mon, day, +(m[4] ?? 0), +(m[5] ?? 0)) - EPOCH) / 864e5;
}

export function parseTsv(text) {
  const lines = text.split('\n');
  const head = lines[0].replace(/^#/, '').split('\t').map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i] || lines[i][0] === '#') continue;
    const cells = lines[i].split('\t');
    const row = {};
    for (let c = 0; c < head.length; c++) row[head[c]] = (cells[c] ?? '').trim();
    rows.push(row);
  }
  return rows;
}

export function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const split = (l) => (l.includes('"') ? [...l.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => m[1]?.replaceAll('""', '"') ?? m[2]) : l.split(','));
  const head = split(lines[0]);
  return lines.slice(1).map((l) => {
    const cells = split(l);
    return Object.fromEntries(head.map((h, i) => [h, cells[i] ?? '']));
  });
}

/** Deterministic 0..1 hash so invented angles are the same on every build. */
export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const wrap = (x) => ((x % TAU) + TAU) % TAU;
export const wrapPi = (x) => wrap(x + Math.PI) - Math.PI;

/** Secular J2 rates in rad/day for semi-major axis a (km). */
export function j2Rates(a, e, inc) {
  const n = Math.sqrt(MU / a ** 3) * 86400;
  const k = 1.5 * J2 * (RE / (a * (1 - e * e))) ** 2 * n;
  const c = Math.cos(inc);
  return { n, raan: -k * c, argp: k * (2.5 * c * c - 0.5) };
}

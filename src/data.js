const TYPES = { Float32Array, Uint16Array, Int16Array, Uint8Array };
export const NEVER = 65535;
export const EPOCH = Date.UTC(1957, 0, 1);
export const dayOf = (y, m = 1, d = 1) => (Date.UTC(y, m - 1, d) - EPOCH) / 864e5;
export const dateOf = (day) => new Date(EPOCH + day * 864e5);
const base = import.meta.env?.BASE_URL ?? '/';

export async function grab(name, kind) {
  const res = await fetch(`${base}data/${name}`);
  if (!res.ok) throw new Error(`${name} returned ${res.status}`);
  if (kind !== 'arrayBuffer') return res[kind]();
  const buf = await res.arrayBuffer(), head = new Uint8Array(buf, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buf; // the host already unpacked it
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export async function loadOrbits() {
  const [meta, buf] = await Promise.all([grab('meta.json', 'json'), grab('orbits.bin', 'arrayBuffer')]);
  const c = {};
  for (const [name, type, offset] of meta.layout) c[name] = new TYPES[type](buf, offset, meta.count);
  return { meta, c, counts: tally(c, meta) };
}
/** Names and owners. Downloading is cheap, but parsing 4 MB is not, so that waits for `calm`. */
export const loadDetails = async (calm) => { const text = await grab('details.json', 'text'); await calm; return JSON.parse(text); };
export const loadCities = () => grab('cities.json', 'json');

/** Running totals per day so the counters never scan the catalogue. */
export function tally(c, meta) {
  const len = meta.today + 2, all = new Int32Array(len), born = new Int32Array(len);
  for (let i = 0; i < meta.count; i++) {
    born[c.born[i]]++;
    if (c.died[i] <= c.born[i]) continue;
    all[c.born[i]]++; if (c.died[i] < len) all[c.died[i]]--;
  }
  for (const arr of [all, born]) for (let i = 1; i < len; i++) arr[i] += arr[i - 1];
  return { all, born };
}

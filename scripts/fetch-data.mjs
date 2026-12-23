// Downloads source catalogues into data-cache/. Each file is refetched at most
// once per TTL, and a failed download leaves the last good copy in place.
import { mkdir, stat, writeFile, rename } from 'node:fs/promises';

const DIR = new URL('../data-cache/', import.meta.url);
const HOUR = 3600e3;
const GCAT = 'https://planet4589.org/space/gcat/tsv/';
const GP = 'https://celestrak.org/NORAD/elements/gp.php?FORMAT=csv&';

const GCAT_FILES = {
  'satcat.tsv': 'cat/satcat.tsv',
  'satcat100k.tsv': 'cat/satcat100k.tsv',
  'psatcat.tsv': 'cat/psatcat.tsv',
  'psatcat100k.tsv': 'cat/psatcat100k.tsv',
  'ecat.tsv': 'cat/ecat.tsv',
  'launch.tsv': 'launch/launch.tsv',
  'orgs.tsv': 'tables/orgs.tsv',
  'sites.tsv': 'tables/sites.tsv',
};
const CELESTRAK_FILES = {
  'gp-active.csv': GP + 'GROUP=active',
  'gp-deb.csv': GP + 'NAME=DEB',
  'gp-rb.csv': GP + 'NAME=R/B',
  'gp-cosmos.csv': GP + 'NAME=COSMOS',
  'gp-vanguard.csv': GP + 'NAME=VANGUARD',
  'celestrak-satcat.csv': 'https://celestrak.org/pub/satcat.csv',
};

async function get(name, url, ttl) {
  const file = new URL(name, DIR);
  const age = await stat(file).then((s) => Date.now() - s.mtimeMs, () => Infinity);
  if (age < ttl) return console.log(`fresh    ${name}`);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(120e3) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length < 500 || body.subarray(0, 200).toString().includes('<html')) throw new Error('unexpected content');
    const tmp = new URL(name + '.part', DIR);
    await writeFile(tmp, body);
    await rename(tmp, file);
    console.log(`fetched  ${name} (${body.length} bytes)`);
  } catch (err) {
    if (age === Infinity) throw new Error(`${name}: ${err.message}, and there is no cached copy`);
    console.warn(`KEPT OLD ${name}: ${err.message} (cached copy is ${(age / HOUR).toFixed(1)} h old)`);
    return false;
  }
}

await mkdir(DIR, { recursive: true });
await Promise.all(Object.entries(GCAT_FILES).map(([n, p]) => get(n, GCAT + p, 20 * HOUR)));
// One at a time, and stop at the first refusal: CelesTrak asks that errors are never retried.
for (const [n, u] of Object.entries(CELESTRAK_FILES)) {
  if ((await get(n, u, 12 * HOUR)) === false) break;
}

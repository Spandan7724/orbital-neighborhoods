// Downloads source catalogues into data-cache/. Each file is refetched at most
// once per TTL, and a failed download leaves the last good copy in place.
import { mkdir, stat, writeFile, rename } from 'node:fs/promises';
import { CELESTRAK_FILES } from './celestrak.mjs';

const DIR = new URL('../data-cache/', import.meta.url);
const HOUR = 3600e3;
const GCAT = 'https://planet4589.org/space/gcat/tsv/';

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
// CelesTrak refused GitHub's servers, so there the files come from the storage that the refresh Worker
// fills once a day. On your own computer they come straight from CelesTrak.
const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, CATALOGUE_KV: store } = process.env;
const kept = (key) => `https://api.cloudflare.com/client/v4/accounts/${account}/storage/kv/namespaces/${store}/values/${key}`;
const auth = { headers: { Authorization: `Bearer ${token}` } };

async function get(name, url, ttl, options) {
  const file = new URL(name, DIR);
  const age = await stat(file).then((s) => Date.now() - s.mtimeMs, () => Infinity);
  if (age < ttl) return console.log(`fresh    ${name}`);
  try {
    const res = await fetch(url, { ...options, signal: AbortSignal.timeout(120e3) });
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
if (store) {
  const status = await fetch(kept('status'), auth).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Cloudflare storage: HTTP ${r.status}`))));
  const age = (Date.now() - Date.parse(status.at)) / HOUR;
  // A refused or missed refresh should reach a person, so it shows as a warning on the run.
  if (!status.ok || age > 36) console.log(`::warning::CelesTrak refresh ${status.ok ? `last ran ${age.toFixed(0)} h ago` : `stopped at ${status.failed}: ${status.why.replace(/\s+/g, ' ').slice(0, 600)}`}. Using the last good files.`);
  await Promise.all(Object.keys(CELESTRAK_FILES).map((n) => get(n, kept(n), 0, auth)));
} else {
  // One at a time, and stop at the first refusal: CelesTrak asks that errors are never retried.
  for (const [n, u] of Object.entries(CELESTRAK_FILES)) if ((await get(n, u, 12 * HOUR)) === false) break;
}

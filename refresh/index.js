import { CELESTRAK_FILES } from '../scripts/celestrak.mjs';

/**
 * Once a day, copies CelesTrak's files into KV for the build to read. It only moves bytes, because a free
 * Worker gets 10 ms of processing. CelesTrak asks that a refusal ends the run and reaches a person, so the
 * first one stops everything and its explanation is kept under "status". The last good files stay in place.
 */
export async function refresh(kv, get = fetch) {
  const at = new Date().toISOString(), done = [];
  for (const [name, url] of Object.entries(CELESTRAK_FILES)) {
    let why;
    try {
      const res = await get(url), body = await res.arrayBuffer(), start = new TextDecoder().decode(body.slice(0, 1500));
      if (!res.ok) why = `HTTP ${res.status}: ${start}`;
      else if (body.byteLength < 500 || start.trimStart().startsWith('<')) why = `unexpected content: ${start.slice(0, 300)}`;
      else { await kv.put(name, body, { metadata: { at } }); done.push(name); }
    } catch (err) { why = err.message; }
    if (why) { await kv.put('status', JSON.stringify({ ok: false, at, done, failed: name, why })); throw new Error(`${name}: ${why.slice(0, 300)}`); }
  }
  await kv.put('status', JSON.stringify({ ok: true, at, done }));
}

export default { scheduled: (event, env) => refresh(env.CATALOGUES) };

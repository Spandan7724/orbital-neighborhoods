import test from 'node:test';
import assert from 'node:assert/strict';
import { refresh } from '../refresh/index.js';
import { CELESTRAK_FILES } from '../scripts/celestrak.mjs';

const store = () => { const m = new Map(); return { m, put: async (k, v) => { m.set(k, v); } }; };
const csv = 'OBJECT_NAME,OBJECT_ID\n' + 'x'.repeat(600), names = Object.keys(CELESTRAK_FILES);

test('a good day stores every file', async () => {
  const kv = store(); await refresh(kv, async () => new Response(csv));
  assert.deepEqual([...kv.m.keys()], [...names, 'status']); assert.equal(JSON.parse(kv.m.get('status')).ok, true);
});
test('the first refusal ends the run, keeps the reason and leaves the old files alone', async () => {
  const kv = store(); let asked = 0; kv.m.set(names[1], 'old');
  await assert.rejects(refresh(kv, async () => (++asked === 2 ? new Response('Data has not updated since your last download', { status: 403 }) : new Response(csv))));
  const s = JSON.parse(kv.m.get('status')); assert.equal(asked, 2); assert.equal(kv.m.get(names[1]), 'old'); assert.equal(s.ok, false); assert.match(s.why, /403.*not updated/);
});
test('an error page is never stored as data', async () => {
  const kv = store(); await assert.rejects(refresh(kv, async () => new Response('<html>' + 'x'.repeat(600)))); assert.deepEqual([...kv.m.keys()], ['status']);
});

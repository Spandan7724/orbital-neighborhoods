import { json2satrec, sgp4 } from 'satellite.js';
import { EPOCH } from './data.js';
import { passes, RE } from './observe.js';

let recs = [], epochs, index;
const place = (k, ms) => {
  const r = recs[k] && sgp4(recs[k], (ms - EPOCH - epochs[k] * 864e5) / 6e4);
  return r?.position && Number.isFinite(r.position.x) ? r : null;
};
onmessage = ({ data: m }) => {
  if (m.type === 'init') {
    const M = m.buf.byteLength / 40;
    epochs = new Float64Array(m.buf, 0, M); index = new Uint32Array(m.buf, M * 8, M);
    const el = new Float32Array(m.buf, M * 12, M * 7);
    for (let k = 0; k < M; k++) {
      const [n, e, i, raan, argp, ma, bstar] = el.subarray(k * 7, k * 7 + 7);
      recs.push(json2satrec({ NORAD_CAT_ID: k, EPOCH: new Date(EPOCH + epochs[k] * 864e5).toISOString(), MEAN_MOTION: n, ECCENTRICITY: e, INCLINATION: i, RA_OF_ASC_NODE: raan, ARG_OF_PERICENTER: argp, MEAN_ANOMALY: ma, BSTAR: bstar, MEAN_MOTION_DOT: 0, MEAN_MOTION_DDOT: 0 }));
    }
    postMessage({ type: 'ready', index: index.slice() });
  } else if (m.type === 'at') {
    const M = recs.length, pos = new Float32Array(M * 3), vel = new Float32Array(M * 3);
    for (let k = 0; k < M; k++) {
      const r = place(k, m.ms); if (!r) continue;
      const { position: p, velocity: v } = r;
      pos[k * 3] = p.x / RE; pos[k * 3 + 1] = p.z / RE; pos[k * 3 + 2] = -p.y / RE;
      vel[k * 3] = v.x / RE; vel[k * 3 + 1] = v.z / RE; vel[k * 3 + 2] = -v.y / RE;
    }
    postMessage({ type: 'at', ms: m.ms, pos, vel }, [pos.buffer, vel.buffer]);
  } else if (m.type === 'passes') {
    const at = (ms) => { const r = place(m.k, ms); return r && [r.position.x / RE, r.position.z / RE, -r.position.y / RE]; };
    postMessage({ type: 'passes', id: m.id, list: passes(at, m.lat, m.lon, m.from) });
  }
};

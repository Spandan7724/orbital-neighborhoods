import { grab } from './data.js';

/** Runs SGP4 in a worker once a second; the shader fills in between with gravity. */
export class Live {
  constructor(count) { this.count = count; this.rate = 1; this.jobs = new Map(); this.busy = false; this.last = -1e9; this.base = Date.now(); this.wall = performance.now(); }
  get ms() { return this.base + (performance.now() - this.wall) * this.rate; }
  setRate(r) { this.base = r === 1 ? Date.now() : this.ms; this.wall = performance.now(); this.rate = r; this.last = -1e9; }

  load() {
    return (this.loading ??= (async () => {
      const buf = await grab('gp.bin', 'arrayBuffer');
      this.worker = new Worker(new URL('./live-worker.js', import.meta.url), { type: 'module' });
      return new Promise((ok, no) => {
        this.worker.onerror = () => no(new Error('The live tracker could not start.'));
        this.worker.onmessage = ({ data: m }) => {
          if (m.type === 'ready') {
            this.index = m.index; this.slot = new Int32Array(this.count).fill(-1);
            m.index.forEach((i, k) => { this.slot[i] = k; });
            this.ask(); this.first = ok;
          } else if (m.type === 'at') { this.busy = false; this.pos = m.pos; this.vel = m.vel; this.t0 = m.ms; this.fresh = true; this.first?.(); this.first = null; } else { this.jobs.get(m.id)?.(m.list); this.jobs.delete(m.id); }
        };
        this.worker.postMessage({ type: 'init', buf }, [buf]);
      });
    })().catch((e) => { this.loading = null; throw e; }));
  }
  ask() { if (this.busy) return; this.busy = true; this.last = performance.now(); this.worker.postMessage({ type: 'at', ms: this.ms }); }
  tick() { if (this.worker && this.slot && performance.now() - this.last > 1000) this.ask(); }
  passes(i, lat, lon) {
    const k = this.slot?.[i] ?? -1; if (k < 0) return Promise.resolve([]);
    const id = Math.random(); return new Promise((ok) => { this.jobs.set(id, ok); this.worker.postMessage({ type: 'passes', id, k, lat, lon, from: this.ms }); });
  }
  has(i) { const k = this.slot?.[i] ?? -1; return k >= 0 && this.pos[k * 3] !== 0; }
  at(i, out, ms = this.ms) {
    const k = this.slot[i] * 3, { pos: p, vel: v } = this, dt = (ms - this.t0) / 1000;
    const g = (-0.5 * MU * dt * dt) / Math.hypot(p[k], p[k + 1], p[k + 2]) ** 3;
    out.x = p[k] + v[k] * dt + p[k] * g; out.y = p[k + 1] + v[k + 1] * dt + p[k + 1] * g; out.z = p[k + 2] + v[k + 2] * dt + p[k + 2] * g;
    return out;
  }
}
export const MU = 398600.4418 / 6378.137 ** 3; // Earth radii cubed per second squared

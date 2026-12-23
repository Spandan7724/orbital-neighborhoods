import { NEVER } from './data.js';
const Y = 365.25, KM = 6378.137;

/** Each lens sorts every object into up to eight classes. `spans` reports which class it is in, and when. */
export const lenses = {
  status: {
    label: 'Status',
    classes: [['Working', '#6cbcff', 1], ['Retired', '#8b97b5', 0.62], ['Rocket stages', '#46d3a4', 0.66], ['Debris', '#ff4a72', 0.6]],
    at: (c, i, day) => (c.kind[i] === 0 ? (day < c.opEnd[i] ? 0 : 1) : c.kind[i] === 1 ? 2 : 3),
    spans(c, i, a, b, add) {
      if (c.kind[i]) return add(c.kind[i] === 1 ? 2 : 3, a, b);
      const w = Math.min(Math.max(c.opEnd[i], a), b); add(0, a, w); add(1, w, b);
    },
  },
  country: {
    label: 'Country',
    classes: [['United States', '#62aaff', 0.8], ['Russia and USSR', '#ff5068', 0.8], ['China', '#ffd640', 0.8], ['Europe', '#4fd6ae', 0.8], ['Japan', '#ffffff', 0.8], ['India', '#ff8fd0', 0.9], ['Everyone else', '#a78bff', 0.8]],
    at: (c, i) => c.nation[i],
    spans: (c, i, a, b, add) => add(c.nation[i], a, b),
  },
  age: {
    label: 'Age',
    classes: [['Under 1 year', '#ffffff', 1], ['1 to 5 years', '#86e0ff', 0.8], ['5 to 15 years', '#4f94ff', 0.8], ['15 to 30 years', '#9a6bff', 0.8], ['Over 30 years', '#ff4fae', 0.8]],
    cuts: [1, 5, 15, 30],
    at(c, i, day) { const y = (day - c.born[i]) / Y; let k = 0; while (k < 4 && y >= this.cuts[k]) k++; return k; },
    spans(c, i, a, b, add) { const e = [a, ...this.cuts.map((y) => Math.ceil(a + y * Y)), Infinity]; for (let k = 0; k < 5; k++) if (e[k] < b) add(k, e[k], Math.min(b, e[k + 1])); },
  },
  height: {
    label: 'Height',
    classes: [['Under 600 km', '#ff5c8f', 0.75], ['600 to 1,000 km', '#c86bff', 0.8], ['1,000 to 2,000 km', '#6f86ff', 0.8], ['2,000 to 34,000 km', '#4fd0e8', 0.85], ['Around 36,000 km', '#5fe6a4', 0.95], ['Farther out', '#ffffff', 0.9]],
    cuts: [600, 1000, 2000, 34000, 37500],
    at(c, i) { const h = (c.a[i] - 1) * KM; let k = 0; while (k < 5 && h >= this.cuts[k]) k++; return k; },
    spans(c, i, a, b, add) { add(this.at(c, i), a, b); },
  },
};
export const lensIds = Object.keys(lenses);

/** Objects in each class on every day, so the chart and the key never scan the catalogue. */
export function tallyLens(c, meta, lens) {
  const len = meta.today + 2, out = lens.classes.map(() => new Int32Array(len));
  const add = (k, a, b) => { if (b <= a) return; if (a < len) out[k][a]++; if (b < len) out[k][b]--; };
  for (let i = 0; i < meta.count; i++) if (c.died[i] > c.born[i]) lens.spans(c, i, c.born[i], c.died[i] === NEVER ? Infinity : c.died[i], add);
  for (const arr of out) for (let d = 1; d < len; d++) arr[d] += arr[d - 1];
  return out;
}

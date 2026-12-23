import { dayOf, dateOf } from './data.js';

/** The scrubber is the history itself: a stacked chart of what was in orbit, by class. */
export class Timeline {
  constructor(canvas, today) { this.canvas = canvas; this.today = today; this.first = dayOf(1957, 7, 1); }
  layout(left, width, height) { Object.assign(this, { left, width, height }); this.draw(); }
  x(day) { return this.left + ((day - this.first) / (this.today - this.first)) * this.width; }
  day(x) { return Math.min(this.today, Math.max(this.first, this.first + ((x - this.left) / this.width) * (this.today - this.first))); }
  setData(layers, colors, mask) { Object.assign(this, { layers, colors, mask }); if (this.width) this.draw(); }

  draw() {
    const { canvas, width: w, height: h, layers, colors, mask, today } = this, dpr = Math.min(devicePixelRatio || 1, 2), axis = 24;
    if (!layers) return;
    canvas.width = w * dpr; canvas.height = (h + axis) * dpr; canvas.style.width = w + 'px'; canvas.style.height = h + axis + 'px';
    const g = canvas.getContext('2d'); g.scale(dpr, dpr);
    let max = 1; for (let d = 0; d <= today; d += 30) { let s = 0; for (const l of layers) s += l[d]; max = Math.max(max, s); }
    let s = 0; for (const l of layers) s += l[today]; max = Math.max(max, s);
    const n = Math.ceil(w), base = new Float32Array(n + 1);
    layers.forEach((l, k) => {
      if (!mask[k]) return;
      const top = base.map((b, i) => b + (l[Math.floor(this.first + (i / n) * (today - this.first))] / max) * (h - 16)); // leaves a clear lane for the moment markers
      g.beginPath(); g.moveTo(0, h - base[0]);
      for (let i = 0; i <= n; i++) g.lineTo(i, h - top[i]);
      for (let i = n; i >= 0; i--) g.lineTo(i, h - base[i]);
      g.closePath(); g.fillStyle = colors[k]; g.globalAlpha = 0.5; g.fill(); g.globalAlpha = 1;
      g.beginPath(); for (let i = 0, on = false; i <= n; i++) { const some = top[i] - base[i] > 0.3; if (some) g[on ? 'lineTo' : 'moveTo'](i, h - top[i]); on = some; }
      g.strokeStyle = colors[k]; g.lineWidth = 1.25; g.stroke();
      base.set(top);
    });
    g.fillStyle = '#2a3440'; g.fillRect(0, h, w, 1);
    g.font = "500 13px 'Mona Sans Variable', sans-serif"; g.textBaseline = 'middle';
    const step = w < 700 ? 10 : 5;
    for (let y = 1960; y <= dateOf(today).getUTCFullYear(); y++) {
      const x = this.x(dayOf(y)) - this.left, major = y % step === 0;
      g.fillStyle = major ? '#7d8b9b' : '#2f3a46'; g.fillRect(Math.round(x), h, 1, major ? 6 : 4);
      if (major) { g.fillStyle = '#9ba9b8'; g.textAlign = x > w - 20 ? 'right' : 'center'; g.fillText(y, x, h + 16); }
    }
  }
}

import { dateOf, dayOf } from './data.js';
import { lenses } from './lenses.js';
const FONT = "'Mona Sans Variable', sans-serif";
const fmt = (n) => n.toLocaleString('en-GB');
const long = (d) => dateOf(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const span = (days) => { const y = Math.floor(days / 365.25), m = Math.floor(days / 30.44); return y >= 1 ? `${y} year${y > 1 ? 's' : ''}` : m >= 1 ? `${m} month${m > 1 ? 's' : ''}` : `${days} day${days === 1 ? '' : 's'}`; };

/** Draws the finished poster, 3:4, at any width. */
export function drawPoster(out, w, { sky, data, details, tallies, day, name, style, lens }) {
  const { c, counts, meta } = data, h = Math.round((w * 4) / 3), s = w / 1200, g = out.getContext('2d');
  out.width = w; out.height = h;
  const shot = sky.still(Math.min(1600, w), Math.round((Math.min(1600, w) * 4) / 3), Math.max(day, -1), style === 'threads', lens);
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(shot, 0, 0, w, h);
  const shade = g.createLinearGradient(0, h * 0.6, 0, h * 0.76); shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, '#000');
  g.fillStyle = shade; g.fillRect(0, h * 0.6, w, h * 0.4);

  const x = 76 * s, wide = w - x * 2, up = day < 0 ? 0 : counts.all[day];
  const type = (weight, size, stretch = 'normal') => { g.font = `${stretch} ${weight} ${size * s}px ${FONT}`; };
  const line = (text, y, max = wide) => { g.save(); const m = g.measureText(text).width; if (m > max) { g.translate(x, y); g.scale(max / m, max / m); g.fillText(text, 0, 0); } else g.fillText(text, x, y); g.restore(); };
  g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = '#fff';
  type(660, 46, 'semi-expanded'); line(long(day), 108 * s);
  type(760, 236, 'expanded'); g.letterSpacing = `${-9 * s}px`; line(fmt(up), 1240 * s); g.letterSpacing = '0px';
  type(560, 40);
  const who = name ? `the day ${name} was born` : 'the day you were born';
  line(up === 0 ? `objects in orbit on ${who}. The sky was still empty.` : `object${up === 1 ? ' was' : 's were'} circling Earth on ${who}.`, 1328 * s);

  // The newest satellite in the sky that day
  let newest = -1; const n = day < 0 ? 0 : counts.born[day];
  for (let i = n - 1; i >= 0; i--) if (c.kind[i] === 0 && c.died[i] > day) { newest = i; break; }
  type(450, 27); g.fillStyle = '#b4c0cc';
  const wait = dayOf(1957, 10, 4) - day;
  const fact = wait > 0 ? `Sputnik, the first satellite, came ${span(wait)} later.`
    : newest >= 0 && details ? `The newest satellite was ${details.name[newest]}, ${c.born[newest] === day ? 'put into orbit that same day' : `in orbit for ${span(day - c.born[newest])}`}.` : '';
  line(`${fact} Today there are ${fmt(counts.all[meta.today])}.`, 1378 * s);

  if (up) { // colour key, wrapped over two rows if needed
    let kx = x, ky = 1442 * s; type(560, 25);
    lenses[lens].classes.forEach(([label, color], k) => {
      const v = tallies[lens][k][day]; if (!v) return;
      const text = `${label} ${fmt(v)}`, tw = g.measureText(text).width + 27 * s;
      if (kx + tw > x + wide) { kx = x; ky += 40 * s; }
      g.fillStyle = color; g.beginPath(); g.arc(kx + 8 * s, ky - 9 * s, 8 * s, 0, 7); g.fill();
      g.fillStyle = '#e8eef4'; g.fillText(text, kx + 27 * s, ky); kx += tw + 34 * s;
    });
  }
  type(450, 18); g.fillStyle = '#8c99a7';
  line('Orbital Neighborhoods. Past positions are approximate. Data: GCAT, J. McDowell (CC BY 4.0, adapted), and CelesTrak. Earth: NASA.', 1546 * s);
}

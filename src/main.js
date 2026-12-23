import './style.css';
import { loadOrbits, loadDetails, loadCities, dateOf, dayOf, EPOCH, NEVER } from './data.js';
import { advance, sunDir } from './orbit.js';
import { Sky } from './sky.js';
import { Live } from './live.js';
import { Timeline } from './timeline.js';
import { lenses, lensIds, tallyLens } from './lenses.js';
import { observer, look, compass, sunlit, sunHeight, dayOfMs } from './observe.js';
import { drawPoster } from './poster.js';
import { moments as makeMoments } from './moments.js';

const $ = (s) => document.querySelector(s);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = (x) => Math.round(x).toLocaleString('en-GB');
const longDate = (day) => dateOf(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortDate = (day) => dateOf(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const clock = (ms, secs) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(secs && { second: '2-digit' }) });
const el = (tag, text, cls) => { const x = document.createElement(tag); if (text !== undefined && text !== '') x.textContent = text; if (cls) x.className = cls; return x; };
const press = (box, on) => { for (const b of box.children) b.setAttribute('aria-pressed', b === on); slide(box); };
/** Moves a segmented control's highlight under its pressed button. The first placement does not animate. */
const slide = (box) => {
  const b = box.querySelector('[aria-pressed=true]'); if (!b?.offsetWidth) return;
  box.style.setProperty('--x', `${b.offsetLeft}px`); box.style.setProperty('--w', `${b.offsetWidth}px`);
  if (!box.classList.contains('set')) requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('set')));
};
const X = '<svg class="ico" viewBox="0 0 20 20"><path d="M5 5l10 10M15 5L5 15"/></svg>';

async function start() {
  const data = await loadOrbits();
  const { meta, c, counts } = data;
  meta.now = (Date.now() - EPOCH) / 864e5;
  advance(c, meta, meta.now);
  await Promise.all([document.fonts.load("500 13px 'Mona Sans Variable'"), document.fonts.load("expanded 700 40px 'Mona Sans Variable'")]).catch(() => {});

  // Each lens is tallied when first needed, and the rest are filled in once the page is idle.
  const tallies = {}, made = {};
  for (const k of lensIds) Object.defineProperty(tallies, k, { get: () => (made[k] ??= tallyLens(c, meta, lenses[k])) });
  const sky = new Sky($('#sky'), data, { calm });
  const line = new Timeline($('#chart'), meta.today);
  const live = new Live(meta.count);
  const moments = makeMoments(meta.fragments);
  const first = dayOf(1957, 10, 1);
  const st = { mode: 'history', day: meta.today, goal: meta.today, vis: 0, pace: 1, drift: 1, speed: 0, playing: false, drag: false, hold: null, seek: null, focus: 0, event: [0, 0], shown: null, sel: -1, lens: 'status', mask: [], touched: false, place: null };
  let details = null, over = -1;
  // Names are parsed after the opening move, or at once if someone reaches for them.
  let settle; const settled = new Promise((ok) => { settle = ok; }), idle = window.requestIdleCallback ?? ((f) => setTimeout(f, 50));
  for (const t of ['pointerdown', 'keydown', 'focusin']) addEventListener(t, () => settle(), { once: true });
  const detailsReady = loadDetails(settled).then((d) => (details = d)); detailsReady.catch(() => {});

  // ---- layout ----
  const head = $('#head'), flag = $('#flag'), future = $('#future');
  const pins = moments.map((m) => {
    const b = el('button'); b.append(el('span', m.title)); b.setAttribute('aria-label', `${m.title}, ${m.when}`);
    b.onclick = () => visit(m); $('#pins').append(b); return b;
  });
  const layout = () => {
    const w = innerWidth, h = innerHeight, small = w < 760, pad = small ? 14 : 28, dock = small ? 172 : 178;
    line.layout(0, w - pad * 2, 64);
    sky.resize(w, h, small ? 40 : Math.round(dock * 0.33));
    let prev = -99;
    pins.forEach((b, i) => {
      let x = line.x(moments[i].day); if (x - prev < 17) x = prev + 17; prev = x;
      b.style.transform = `translateX(${x}px)`; b.classList.toggle('l', x < 90); b.classList.toggle('r', x > w - pad * 2 - 170);
    });
    shownDay = -1;
  };

  // ---- readouts ----
  let shownDay = -1, shownClock = '';
  const label = () => { const text = st.playing ? 'Pause' : st.day >= meta.today - 1 || st.day < first + 1 ? 'Play from 1957' : 'Play'; if ($('#play').getAttribute('aria-label') !== text) { $('#play').setAttribute('aria-label', text); $('#play').title = text; } };
  const keyCount = () => { const d = Math.floor(st.day); $('#key').querySelectorAll('.n').forEach((n, k) => { n.textContent = fmt(st.mode === 'live' ? liveCounts[k] ?? 0 : tallies[st.lens][k][d]); }); };
  let liveCounts = [];
  const readout = () => {
    if (st.mode === 'live') {
      const t = clock(live.ms, true); if (t !== shownClock) { shownClock = t; $('#date').replaceChildren(t, el('small', new Date(live.ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }))); }
      return;
    }
    const x = line.x(st.day); head.style.transform = `translateX(${x}px)`; future.style.left = `${x}px`;
    const d = Math.floor(st.day); if (d === shownDay) return; shownDay = d; label();
    $('#date').textContent = shortDate(d); $('#count b').textContent = fmt(counts.all[d]); keyCount();
    if (st.touched) flag.textContent = dateOf(d).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    flag.classList.toggle('r', x > line.width / 2);
    head.setAttribute('aria-valuenow', dateOf(d).getUTCFullYear()); head.setAttribute('aria-valuetext', `${longDate(d)}, ${fmt(counts.all[d])} objects in orbit`);
  };
  head.setAttribute('aria-valuemin', 1957); head.setAttribute('aria-valuemax', dateOf(meta.today).getUTCFullYear());

  // ---- colour lens ----
  const paint = () => line.setData(tallies[st.lens], lenses[st.lens].classes.map((k) => k[1]), st.mask);
  function setLens(id) {
    st.lens = id; sky.setLens(id); st.mask = lenses[id].classes.map(() => true);
    press($('#lens-tabs'), $(`#lens-tabs [data-v=${id}]`));
    $('#key').replaceChildren(...lenses[id].classes.map(([name, color], k) => {
      const li = el('li'), b = el('button'), dot = el('span', '', 'dot'); dot.style.setProperty('--c', color);
      b.append(dot, el('span', name), el('span', '', 'n')); b.setAttribute('aria-pressed', 'true'); b.title = `Show or hide ${name.toLowerCase()}`;
      b.onclick = () => { st.mask[k] = !st.mask[k]; sky.setMask(k, st.mask[k]); b.setAttribute('aria-pressed', st.mask[k]); paint(); };
      li.append(b); return li;
    }));
    paint(); countLive(); keyCount(); if (st.sel >= 0 && details && !$('#card').hidden) story(st.sel);
  }
  for (const id of lensIds) { const b = el('button', lenses[id].label); b.dataset.v = id; b.onclick = () => setLens(id); $('#lens-tabs').append(b); }
  const countLive = () => { if (!live.index || st.mode !== 'live') return; liveCounts = lenses[st.lens].classes.map(() => 0); for (const i of live.index) if (live.has(i)) liveCounts[lenses[st.lens].at(c, i, meta.today)]++; $('#count b').textContent = fmt(liveCounts.reduce((a, b) => a + b, 0)); };

  // ---- satellite speed ----
  const PACES = { history: [['Freeze', 0], ['Slow', 0.1], ['Normal', 1]], live: [['Freeze', 0], ['Real time', 1], ['10×', 10], ['60×', 60]] };
  function buildSpeed() {
    const box = $('#speed .seg'), now = st.mode === 'live' ? live.rate : st.pace;
    box.replaceChildren(...PACES[st.mode].map(([name, v]) => { const b = el('button', name); b.setAttribute('aria-pressed', v === now); b.onclick = () => { press(box, b); if (st.mode === 'live') live.setRate(v); else st.pace = v; }; return b; })); slide(box);
  }

  // ---- history and live ----
  async function setMode(mode) {
    if (mode === st.mode) return true;
    if (mode === 'live') {
      const b = $('#m-live'); b.textContent = 'Loading'; b.disabled = true;
      try { await live.load(); } catch (e) { console.error(e); say('Live tracking did not load. Check your connection and try again.'); return false; } finally { b.textContent = 'Live'; b.disabled = false; }
      stop(); show(null); st.mode = 'live'; st.day = st.goal = meta.today; readoutHead(); live.setRate(1); sky.startLive(live);
      $('#count span').replaceChildren(el('i', 'tracked '), 'live'); countLive(); flag.classList.add('off');
    } else {
      st.mode = 'history'; sky.stopLive(); shownDay = -1; $('#count span').textContent = 'in orbit'; if (!$('#above').hidden) panel(null);
    }
    press($('.seg[aria-label=View]'), $(`#m-${mode}`)); shownClock = ''; buildSpeed(); keyCount();
    if (st.sel >= 0 && details && !$('#card').hidden) story(st.sel);
    return true;
  }
  const readoutHead = () => { const x = line.x(meta.today); head.style.transform = `translateX(${x}px)`; future.style.left = `${x}px`; };
  const past = () => { if (st.mode === 'live') setMode('history'); };
  $('#m-history').onclick = () => setMode('history'); $('#m-live').onclick = () => setMode('live');
  let sayT; const say = (text) => { const t = $('#lit'); t.hidden = false; t.dataset.kind = 'note'; t.querySelector('span').textContent = text; clearTimeout(sayT); sayT = setTimeout(() => { if (t.dataset.kind === 'note') t.hidden = true; }, 6000); };

  // ---- moving through time ----
  const touch = () => { if (!st.touched) { st.touched = true; flag.classList.add('off'); $('#hint').classList.add('off'); $('#track').classList.add('used'); } };
  const setPlaying = (on) => { st.playing = on; $('#play').classList.toggle('on', on); label(); };
  const stop = () => { st.hold = st.seek = null; setPlaying(false); };
  const go = (day) => { touch(); past(); stop(); st.goal = Math.min(meta.today, Math.max(line.first, day)); };
  const seek = (to, then, secs = 2.4) => { st.seek = { from: st.day, to, t: 0, secs: calm ? 0.01 : secs, then }; };
  const show = (m) => {
    if (st.shown === m) return;
    st.shown = m; const box = $('#moment'); if (!m) return box.classList.add('away');
    box.querySelector('h2').textContent = m.title; box.querySelector('.when').textContent = m.when; box.querySelector('.what').textContent = m.text; box.classList.remove('away');
  };
  /** Look at a group's orbit from well above its plane, so a ring reads as a ring. */
  const frame = (m) => {
    let i = -1;
    if (m.group === 'first') i = meta.index.sputnik; else if (m.group === 'vanguard') i = meta.index.vanguard;
    else if (m.group) i = c.flags.findIndex((f, k) => f >> 4 === m.group && c.kind[k] === 3);
    if (i < 0) return sky.flyTo(sky.camera.position.toArray(), m.dist);
    const raan = (c.raan[i] / 65535 - c.dRaan[i] / 32767) * 2 * Math.PI, inc = (c.inc[i] / 65535) * Math.PI;
    const nrm = [Math.sin(raan) * Math.sin(inc), Math.cos(inc), Math.cos(raan) * Math.sin(inc)], node = [Math.cos(raan), 0, -Math.sin(raan)], s = nrm[1] < 0 ? -1 : 1;
    // Of the two slanted views, take the one nearer the night side.
    const views = [0.78, -0.78].map((q) => nrm.map((x, k) => x * s * 0.62 + node[k] * q)), toSun = (v) => v[0] * sky.sun.x + v[1] * sky.sun.y + v[2] * sky.sun.z;
    sky.flyTo(toSun(views[0]) < toSun(views[1]) ? views[0] : views[1], m.dist);
  };
  const enter = (m, then) => { st.hold = { m, t: 0, then }; show(m); if (m.event) st.event = m.event; sky.follow = -1; frame(m); };
  function visit(m) { touch(); past(); stop(); select(-1); seek(m.day - 0.5, () => enter(m, 'stay')); }
  const play = () => { touch(); past(); if (st.playing) return stop(); setPlaying(true); if (st.day >= meta.today - 1 || st.day < first) seek(first, null, 4.2); };

  function tick(dt) {
    if (st.mode === 'live') { live.tick(); st.speed = 0; return; }
    const before = st.day;
    if (st.seek) {
      const s = st.seek; s.t = Math.min(1, s.t + dt / s.secs);
      st.day = st.goal = s.from + (s.to - s.from) * (s.t < 0.5 ? 4 * s.t ** 3 : 1 - (-2 * s.t + 2) ** 3 / 2);
      if (s.t >= 1) { st.seek = null; s.then?.(); }
    } else if (st.hold) {
      const h = st.hold; h.t += dt; st.day = st.goal = Math.min(meta.today, st.day + dt * h.m.rate * Math.min(1, h.t / 1.2));
      if (h.t > h.m.hold) { st.hold = null; if (h.then !== 'stay') show(null); }
    } else if (st.playing) {
      const next = moments.find((m) => m.day > st.day + 0.01), gap = next ? next.day - st.day : 1e9, step = dt * Math.min(400, 12 + gap * 1.6);
      if (gap <= step) { st.day = next.day; enter(next); } else st.day = Math.min(meta.today, st.day + step);
      st.goal = st.day; if (st.day >= meta.today) { stop(); show(null); }
    } else {
      st.day += (st.goal - st.day) * (calm ? 1 : 1 - Math.exp(-dt * 9)); if (Math.abs(st.goal - st.day) < 0.02) st.day = st.goal;
    }
    const moved = st.day - before, now = dt ? Math.abs(moved) / dt : 0;
    st.speed += (now - st.speed) * (1 - Math.exp(-dt * (now > st.speed ? 9 : 3.2)));
    if (st.shown && !st.hold && Math.abs(st.day - st.shown.day) > 500) show(null);
    st.focus += ((st.shown?.event && st.day >= st.shown.day - 1 ? 1 : 0) - st.focus) * (1 - Math.exp(-dt * 2.5));
    // Satellites brake while the pointer is on one, so it can be clicked.
    st.drift += ((over >= 0 ? Math.min(st.pace, 0.06) : st.pace) - st.drift) * (1 - Math.exp(-dt * 8));
    st.vis += (calm ? 0 : dt * 1.15 * st.drift) + moved * 0.05;
  }

  // ---- timeline input ----
  const track = $('#track'), dragTo = (e) => { st.goal = line.day(e.clientX - track.getBoundingClientRect().left); };
  track.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#pins')) return;
    touch(); past(); stop(); st.drag = true; ghost.hidden = true; head.classList.add('held'); flag.classList.remove('off'); track.setPointerCapture(e.pointerId); dragTo(e); head.focus({ preventScroll: true, focusVisible: false }); e.preventDefault();
  });
  const ghost = $('#ghost');
  track.addEventListener('pointermove', (e) => {
    if (st.drag) dragTo(e);
    const x = e.clientX - track.getBoundingClientRect().left, on = !st.drag && e.pointerType === 'mouse' && !e.target.closest('#pins, #head') && x >= 0 && x <= line.width;
    ghost.hidden = !on; if (!on) return;
    const d = Math.floor(line.day(x)); ghost.style.transform = `translateX(${x}px)`; ghost.classList.toggle('r', x > line.width - 220);
    ghost.firstChild.textContent = `${dateOf(d).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })}, ${fmt(counts.all[d])} in orbit`;
  });
  track.addEventListener('pointerleave', () => { ghost.hidden = true; });
  setTimeout(() => { if (!st.touched) flag.classList.add('off'); }, 12000);
  for (const t of ['pointerup', 'pointercancel']) track.addEventListener(t, () => { if (!st.drag) return; st.drag = false; head.classList.remove('held'); flag.classList.add('off'); label(); });
  head.addEventListener('keydown', (e) => {
    const big = e.shiftKey ? 365.25 : 30.44;
    const to = { ArrowLeft: st.goal - big, ArrowDown: st.goal - big, ArrowRight: st.goal + big, ArrowUp: st.goal + big, PageDown: st.goal - 3652.5, PageUp: st.goal + 3652.5, Home: first, End: meta.today }[e.key];
    if (to !== undefined) { e.preventDefault(); go(to); }
  });
  $('#play').onclick = play;

  // ---- panels ----
  function panel(name) {
    for (const p of ['above', 'about']) { const on = p === name; $(`#${p}`).hidden = !on; $(`#b-${p}`).setAttribute('aria-expanded', on); }
    $('#card').hidden = !!name || st.sel < 0; if (name) { sky.follow = -1; }
    sky.setObserver(name === 'above' ? st.place : null);
  }
  $('#b-about').onclick = () => { const open = $('#about').hidden; panel(open ? 'about' : null); if (open) $('#about').focus(); };
  $('#about .close').onclick = () => { panel(null); $('#b-about').focus(); };
  $('#above .close').onclick = () => { panel(null); $('#b-above').focus(); };
  $('#about-live').textContent = `Of the ${fmt(counts.all[meta.today])} objects up on ${longDate(meta.today)}, ${fmt(meta.realToday)} have public tracking. The rest use approximate orbits and are left out of the Live view.`;

  const CAT = { COM: 'Communications', NAV: 'Navigation', IMG: 'Imaging', 'IMG-R': 'Radar imaging', SIG: 'Signals intelligence', MET: 'Weather', METRO: 'Weather', TECH: 'Technology test', SCI: 'Science', AST: 'Astronomy', EOSCI: 'Earth science', GEOD: 'Geodesy', EW: 'Missile warning', SS: 'Space station', BIO: 'Biology', CAL: 'Calibration target', WEAPON: 'Weapon test', TARG: 'Target', INF: 'Inflatable test' };
  const KIND = ['Satellite', 'Rocket stage', 'Discarded part', 'Fragment'];
  const span = (days) => { const y = Math.floor(days / 365.25); if (y >= 1) return `${y} year${y > 1 ? 's' : ''}`; const d = Math.max(1, Math.round(days)); return d > 60 ? `${Math.round(d / 30.4)} months` : `${d} day${d > 1 ? 's' : ''}`; };
  const colorOf = (i) => lenses[st.lens].classes[lenses[st.lens].at(c, i, Math.max(c.born[i], Math.min(Math.floor(st.day), c.died[i] - 1)))][1];
  const ns = 'http://www.w3.org/2000/svg', svg = (tag, at) => { const x = document.createElementNS(ns, tag); for (const k in at) x.setAttribute(k, at[k]); return x; };

  /** Earth and the orbit at the same scale, seen side-on to the ellipse. */
  function diagram(i) {
    const a = c.a[i], e = c.e[i] / 65535, b = a * Math.sqrt(1 - e * e), W = 348, H = 164;
    const left = Math.min(-1, -a * (1 + e)), right = Math.max(1, a * (1 - e)), k = Math.min((W - 44) / (right - left), (H - 32) / (2 * Math.max(1, b))), cx = W / 2 - ((left + right) / 2) * k;
    const s = svg('svg', { class: 'orbit', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'The orbit and Earth, drawn to the same scale' }), R = Math.max(1.5, k), y = H / 2, col = colorOf(i);
    const glow = svg('radialGradient', { id: 'globe', cx: 0.32, cy: 0.28, r: 0.85 }); for (const [offset, color] of [[0, '#5d9fd4'], [0.4, '#28557f'], [0.8, '#0f2438'], [1, '#0a1826']]) glow.append(svg('stop', { offset, 'stop-color': color }));
    const ring = { cx: cx - a * e * k, cy: y, rx: a * k, ry: b * k, fill: 'none', stroke: col };
    s.append(glow, svg('circle', { cx, cy: y, r: R, fill: 'url(#globe)' }));
    if (R > 24) { // a faint graticule, once Earth is big enough to carry it
      const grid = svg('g', { fill: 'none', stroke: '#cfe6fa', 'stroke-opacity': 0.16 });
      for (const q of [0.38, 0.76]) grid.append(svg('ellipse', { cx, cy: y, rx: R * q, ry: R }));
      for (const q of [-0.5, 0, 0.5]) { const half = R * Math.sqrt(1 - q * q); grid.append(svg('path', { d: `M${cx - half} ${y + q * R}H${cx + half}` })); }
      grid.append(svg('path', { d: `M${cx} ${y - R}V${y + R}` })); s.append(grid);
    }
    s.append(svg('ellipse', { ...ring, 'stroke-width': 6, 'stroke-opacity': 0.16 }), svg('ellipse', { ...ring, 'stroke-width': 1.75 }));
    const cap = svg('text', { x: W - 22, y: H - 10, 'text-anchor': 'end' }); cap.textContent = 'To scale'; s.append(cap);
    return s;
  }
  function story(i) {
    const d = details, card = $('#card'); card.replaceChildren();
    const x = el('button', '', 'close'); x.setAttribute('aria-label', 'Close'); x.innerHTML = X; x.onclick = () => select(-1);
    const [owner, state] = d.owners[d.owner[i]], [, lday, veh, site] = d.launches[d.launch[i]], born = c.born[i], died = c.died[i], kind = c.kind[i], up = died === NEVER, broke = kind === 3 && born - lday > 3;
    const cat = CAT[d.cats[d.cat[i]]], what = kind === 0 && cat ? `${cat} satellite`.replace('station satellite', 'station').replace(/(test|target) satellite/i, '$1') : KIND[kind];
    const fate = !up ? (/^DS/.test(d.ends[d.end[i]]) ? 'left Earth orbit' : /^L|^AL/.test(d.ends[d.end[i]]) ? 'landed' : 'no longer in orbit') : kind ? 'still in orbit' : c.opEnd[i] === NEVER ? 'working' : c.opEnd[i] > born ? `retired in ${dateOf(c.opEnd[i]).getUTCFullYear()}` : 'not working';
    const top = el('div', '', 'head'), lead = el('p', `${what}, ${fate}`, 'lead'); lead.style.setProperty('--c', colorOf(i)); card.style.setProperty('--c', colorOf(i));
    top.append(el('h2', d.name[i]), lead, x); card.append(top, diagram(i));
    const life = el('div', '', 'life'), bar = el('div', '', 'bar'), seg = el('i'), at = (v) => ((v - line.first) / (meta.today - line.first)) * 100;
    seg.style.left = `${at(born)}%`; seg.style.width = `${at(up ? meta.today : died) - at(born)}%`; bar.append(seg);
    const ends = el('div', '', 'ends'); ends.append(el('span', '1957'), el('span', up ? `Up for ${span(meta.today - born)}` : `Up for ${span(died - born)}, until ${shortDate(died)}`), el('span', 'Today')); life.append(bar, ends); card.append(life);
    const dl = el('dl'), row = (k, v) => { if (!v) return; const r = el('div'); r.append(el('dt', k), el('dd', v)); dl.append(r); };
    if (d.parent[i] >= 0) row(broke ? 'Broke off' : 'Shed by', broke ? `${d.parents[d.parent[i]]}, ${longDate(born)}` : d.parents[d.parent[i]]);
    row('Owner', state && !owner.includes(state) ? `${owner}, ${state}` : owner);
    row('Launched', `${longDate(lday)}${veh >= 0 ? ` on ${d.vehicles[veh]}` : ''}`); if (site >= 0) row('From', d.places[site]);
    const a = c.a[i] * 6378.137, e = c.e[i] / 65535, lo = a * (1 - e) - 6378, hi = a * (1 + e) - 6378; row('Height', hi - lo < 25 ? `${fmt((lo + hi) / 2)} km` : `${fmt(lo)} to ${fmt(hi)} km`);
    row('Tilt', `${((c.inc[i] / 65535) * 180).toFixed(1)}° to the equator`); if (d.alt[i]) row('Tracked as', d.alt[i]); card.append(dl);
    if (st.mode === 'live' && st.place) { row('Next pass', '…'); const dd = dl.lastChild.lastChild; live.passes(i, st.place.lat, st.place.lon).then((l) => { dd.textContent = l[0] ? `${passText(l[0])}, over ${st.place.name}` : `None over ${st.place.name} in the next two days`; }); }
    const acts = el('div', '', 'acts'), f = el('button', 'Follow', 'line'), b = el('button', broke ? 'See it break off' : 'See its launch', 'ink');
    f.setAttribute('aria-pressed', sky.follow === i); f.onclick = () => { const on = sky.follow !== i; sky.follow = on ? i : -1; sky.flight = null; f.setAttribute('aria-pressed', on); }; sky.onrelease = () => f.setAttribute('aria-pressed', false);
    b.onclick = () => { touch(); past(); stop(); show(null); seek(born + 0.5); }; acts.append(f, b);
    card.append(el('p', st.mode === 'live' ? 'Position from public tracking.' : c.flags[i] & 1 ? 'Today’s position comes from tracking. Earlier positions are estimated.' : 'Height and tilt come from the catalogue. Its place along the orbit is estimated.', 'sub note'), acts);
    card.hidden = false; card.scrollTop = 0;
  }
  async function select(i) {
    st.sel = i; sky.follow = -1;
    if (i < 0) { $('#card').hidden = true; sky.showRing(-1); return; }
    panel(null); $('#card').hidden = true;
    try { await detailsReady; if (st.sel === i) story(i); } catch { $('#card').replaceChildren(el('h2', 'Details did not load'), el('p', 'Check your connection, then reload the page.')); $('#card').hidden = false; }
  }
  const lookAt = (i) => { const o = {}; if (sky.where(i, st.day, st.vis, o)) sky.flyTo([o.x, o.y, o.z], Math.min(30, Math.max(5, c.a[i] * 3)), 1.8); };
  async function goTo(i) {
    if (st.mode === 'live' && !live.has(i)) await setMode('history');
    if (st.mode === 'history' && (st.day < c.born[i] || st.day >= c.died[i])) { touch(); stop(); show(null); seek(c.died[i] === NEVER ? meta.today : (c.born[i] + c.died[i]) / 2, () => lookAt(i)); } else lookAt(i);
    select(i);
  }

  // ---- search ----
  const q = $('#q'), results = $('#results'), hits = $('#hits'), light = $('#light'); let index = null, found = [], cursor = -1;
  const plain = (s) => s.toLowerCase().replace(/[-\s/]+/g, ' ').trim();
  const ALIAS = { iss: 25544, 'international space station': 25544, 'space station': 25544, sputnik: 2, 'sputnik 1': 2, hubble: 20580, tiangong: 48274, vanguard: 5 };
  const list = (ids, note, total) => {
    found = ids; cursor = ids.length ? 0 : -1; $('#results-note').textContent = note; light.hidden = !(total > 1); light.textContent = total > 1 ? `Highlight all ${fmt(total)} in the sky` : '';
    hits.replaceChildren(...ids.map((i, k) => {
      const li = el('li'), dot = el('span', '', 'dot'), y = dateOf(c.born[i]).getUTCFullYear(); dot.style.setProperty('--c', lenses.status.classes[lenses.status.at(c, i, Math.min(meta.today, c.died[i] - 1))][1]);
      const [owner, state] = details.owners[details.owner[i]];
      li.append(dot, el('b', details.name[i]), el('time', c.died[i] === NEVER ? `since ${y}` : `${y} to ${dateOf(c.died[i]).getUTCFullYear()}`), el('small', `${details.alt[i] || KIND[c.kind[i]]}, ${state || owner}`), el('small', details.id[i] > 0 ? `No. ${details.id[i]}` : '', 'no'));
      li.id = `hit-${k}`; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', k === cursor); li.onpointerdown = (e) => { e.preventDefault(); choose(i); }; li.onpointermove = () => move(k); return li;
    }));
    results.hidden = false; q.setAttribute('aria-expanded', 'true'); q.setAttribute('aria-activedescendant', cursor >= 0 ? 'hit-0' : '');
  };
  const move = (k) => { if (k === cursor) return; cursor = k; [...hits.children].forEach((li, j) => li.setAttribute('aria-selected', j === k)); q.setAttribute('aria-activedescendant', `hit-${k}`); hits.children[k]?.scrollIntoView({ block: 'nearest' }); };
  const shut = () => { results.hidden = true; q.setAttribute('aria-expanded', 'false'); };
  const choose = (i) => { q.value = details.name[i]; $('#q-clear').hidden = false; shut(); q.blur(); goTo(i); };
  let matches = [];
  async function search() {
    const raw = q.value.trim(), want = plain(raw); $('#q-clear').hidden = !raw;
    if (!details) { $('#results-note').textContent = 'Loading the catalogue'; hits.replaceChildren(); light.hidden = true; results.hidden = false; try { await detailsReady; } catch { $('#results-note').textContent = 'The catalogue did not load. Reload to try again.'; return; } if (document.activeElement !== q || plain(q.value) !== want) return; }
    index ??= details.name.map((n, i) => [plain(n), details.alt[i] ? plain(details.alt[i]) : '']);
    if (want.length < 2) return list([25544, 20580, 48274, 5, 2, 900].map((id) => details.id.indexOf(id)).filter((i) => i >= 0), 'Well known, or type any name, country code or catalogue number');
    const alias = ALIAS[want], id = /^\d+$/.test(want) ? +want : -1, scored = [];
    for (let i = 0; i < index.length; i++) {
      const [a, b] = index[i]; let s = a, at = a.indexOf(want); if (at < 0 && b) { s = b; at = b.indexOf(want); }
      const direct = details.id[i] === alias || details.id[i] === id; if (at < 0 && !direct) continue;
      scored.push([(direct ? -9 : 0) + (s === want ? 0 : 2) + (at === 0 ? 0 : 1) + (c.kind[i] ? 3 : 0) + (c.died[i] === NEVER ? 0 : 0.5), i]);
    }
    scored.sort((x, y) => x[0] - y[0] || x[1] - y[1]); matches = scored.map((s) => s[1]);
    list(matches.slice(0, 7), matches.length ? (matches.length > 7 ? `Best 7 of ${fmt(matches.length)} matches` : `${matches.length} match${matches.length > 1 ? 'es' : ''}`) : `Nothing in the catalogue matches “${raw}”`, matches.length);
  }
  q.oninput = search; q.onfocus = () => { q.select(); search(); }; q.onblur = () => setTimeout(() => { if (!$('#search').contains(document.activeElement)) shut(); }, 0);
  q.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (found.length) move((cursor + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length); }
    if (e.key === 'Enter' && found[cursor] !== undefined) { e.preventDefault(); choose(found[cursor]); }
    if (e.key === 'Escape') { e.stopPropagation(); shut(); q.blur(); }
  };
  $('#q-clear').onclick = () => { q.value = ''; unlight(); q.focus(); };
  const unlight = () => { sky.setPick(null); $('#lit').hidden = true; };
  light.onclick = () => { const word = q.value.trim(); sky.setPick(matches); select(-1); shut(); const t = $('#lit'); t.hidden = false; t.dataset.kind = 'pick'; t.querySelector('span').textContent = `Highlighting ${fmt(matches.length)} matches for “${word}”`; };
  $('#lit button').onclick = unlight;

  // ---- above me ----
  const city = $('#city'); let domeDots = [], isStation = -1, cities = null;
  const getCities = () => (cities ??= loadCities().catch(() => { cities = null; return []; }));
  const bare = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  /** Turns an input and a list into a city picker. Everything happens in the browser. */
  function cityPicker(input, box, take) {
    let near = [], at = 0;
    const close = () => { box.hidden = true; input.setAttribute('aria-expanded', 'false'); };
    const choose = (p) => { input.value = p[0]; close(); take({ name: p[0], lat: p[2], lon: p[3] }); };
    const draw = () => {
      box.replaceChildren(...near.map((p, k) => { const li = el('li', `${p[0]} `); li.append(el('small', p[1])); li.setAttribute('role', 'option'); li.setAttribute('aria-selected', k === at); li.onpointerdown = (e) => { e.preventDefault(); choose(p); }; return li; }));
      if (!near.length) box.append(el('li', 'No city by that name. Try a larger one nearby.')); box.hidden = false; input.setAttribute('aria-expanded', 'true');
    };
    input.onfocus = getCities; input.onblur = close;
    input.oninput = async () => { const w = bare(input.value.trim()); if (!w) take(null); if (w.length < 2) return close(); const all = await getCities(); if (bare(input.value.trim()) !== w) return; near = all.filter((p) => bare(p[0]).startsWith(w) || (p[4] && bare(p[4]).startsWith(w))).slice(0, 6); at = 0; draw(); };
    input.onkeydown = (e) => { if (e.key === 'Enter') e.preventDefault(); if (box.hidden || !near.length) return; if (/^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + near.length) % near.length; draw(); } if (e.key === 'Enter') choose(near[at]); if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  }
  cityPicker(city, $('#cities'), (p) => { if (p) setPlace(p); });
  const passText = (p) => { const today = new Date(live.ms).toDateString() === new Date(p.peak).toDateString(); return `${today ? 'Today' : new Date(p.peak).toLocaleDateString('en-GB', { weekday: 'long' })} ${clock(p.peak)}, ${Math.round(p.top)}° up in the ${compass(p.az)}`; };
  $('#b-above').onclick = async () => {
    if (!$('#above').hidden) return panel(null);
    if (!(await setMode('live'))) return; st.sel = -1; panel('above'); if (st.place) setPlace(st.place); else city.focus();
  };
  $('#locate').onclick = () => {
    const note = $('#place-note'); if (!navigator.geolocation) return (note.textContent = 'This browser cannot share a location. Type a city instead.');
    note.textContent = 'Finding you…';
    navigator.geolocation.getCurrentPosition((p) => { note.textContent = 'Your location stays in this browser.'; city.value = ''; setPlace({ name: 'You are here', lat: p.coords.latitude, lon: p.coords.longitude }); }, (e) => { note.textContent = e.code === 1 ? 'Location is blocked for this site. Type a city instead.' : 'Your location could not be found. Type a city instead.'; }, { timeout: 10000 });
  };
  async function setPlace(p) {
    st.place = p; sky.setObserver(p); $('#overhead').hidden = false; const o = observer(p.lat, p.lon, live.ms); sky.flyTo(o.up, 4.6, 2); overhead();
    await detailsReady.catch(() => {}); isStation = details ? details.id.indexOf(25544) : -1;
    const box = $('#iss-list'), l = isStation < 0 ? [] : await live.passes(isStation, p.lat, p.lon); if (st.place !== p) return;
    box.replaceChildren(...l.slice(0, 4).map((x) => { const li = el('li'); li.append(el('b', passText(x)), el('span', !x.dark ? 'Daylight' : x.lit ? 'Visible' : 'In shadow')); return li; })); if (!l.length) box.append(el('li', 'None in the next two days.'));
  }
  function overhead() {
    if (!st.place || $('#above').hidden || st.mode !== 'live') return;
    const ms = live.ms, o = observer(st.place.lat, st.place.lon, ms), sun = sunDir(dayOfMs(ms)), dark = sunHeight(o, ms) < -6, p = {}; domeDots = []; let lit = 0;
    for (const i of live.index) { if (!live.has(i)) continue; live.at(i, p, ms); if (p.x * o.up[0] + p.y * o.up[1] + p.z * o.up[2] < 1) continue; const l = look(o, p.x, p.y, p.z); if (l.el < 10) continue; const s = sunlit(p.x, p.y, p.z, sun); lit += s; domeDots.push({ i, ...l, s }); }
    domeDots.sort((a, b) => b.el - a.el);
    $('#over-count').textContent = `${fmt(domeDots.length)} objects are at least 10° above your horizon. ${dark ? `Your sky is dark and ${fmt(lit)} of them are in sunlight, so the brightest may be visible.` : 'Your sky is too bright to see them right now.'}`;
    drawDome();
    if (details) $('#over-list').replaceChildren(...domeDots.slice(0, 5).map((d) => { const li = el('li'), b = el('button'); b.append(el('b', details.name[d.i]), el('span', `${Math.round(d.el)}° up, ${fmt(d.km)} km`)); b.onclick = () => goTo(d.i); li.append(b); return li; }));
  }
  const DOME = 110, dome = $('#dome'), onDome = (d, r, cx, cy) => { const k = ((90 - d.el) / 80) * r, a = (d.az * Math.PI) / 180; return [cx - Math.sin(a) * k, cy - Math.cos(a) * k]; };
  function drawDome(hot) {
    const w = dome.clientWidth, h = 268, dpr = Math.min(devicePixelRatio || 1, 2), g = dome.getContext('2d'), cx = w / 2, cy = h / 2, r = DOME; dome.width = w * dpr; dome.height = h * dpr; g.scale(dpr, dpr);
    const sky0 = g.createRadialGradient(cx, cy, 0, cx, cy, r); sky0.addColorStop(0, '#101c2a'); sky0.addColorStop(1, '#070c12'); g.fillStyle = sky0; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    g.strokeStyle = '#2b3743'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx - r, cy); g.lineTo(cx + r, cy); g.moveTo(cx, cy - r); g.lineTo(cx, cy + r); g.stroke(); for (const q of [1, 5 / 8, 2 / 8]) { g.beginPath(); g.arc(cx, cy, r * q, 0, 7); g.stroke(); }
    g.fillStyle = '#b4c0cc'; g.font = "600 13px 'Mona Sans Variable'"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', cx, cy - r - 12); g.fillText('S', cx, cy + r + 12); g.fillText('E', cx - r - 13, cy); g.fillText('W', cx + r + 13, cy);
    for (const d of domeDots) { const [x, y] = onDome(d, r, cx, cy); g.globalAlpha = d.s ? 1 : 0.5; g.fillStyle = colorOf(d.i); g.beginPath(); g.arc(x, y, d.i === hot ? 5 : d.i === isStation ? 5 : 1.5, 0, 7); g.fill(); if (d.i === isStation) { g.globalAlpha = 1; g.fillStyle = '#fff'; g.strokeStyle = '#05080c'; g.lineWidth = 4; g.lineJoin = 'round'; g.strokeText('Space Station', x, y - 14); g.fillText('Space Station', x, y - 14); } } g.globalAlpha = 1;
  }
  const nearDome = (e) => { const b = dome.getBoundingClientRect(); let best = null, bd = 196; for (const d of domeDots) { const [x, y] = onDome(d, DOME, b.width / 2, 134), q = (x - e.clientX + b.left) ** 2 + (y - e.clientY + b.top) ** 2; if (q < bd) { bd = q; best = d; } } return best; };
  $('#dome-name').textContent = 'Looking straight up. Point at a dot for its name.';
  dome.onpointermove = (e) => { const d = nearDome(e); $('#dome-name').textContent = d && details ? `${details.name[d.i]}, ${Math.round(d.el)}° up in the ${compass(d.az)}` : 'Looking straight up. Point at a dot for its name.'; drawDome(d?.i); };
  dome.onclick = (e) => { const d = nearDome(e); if (d) goTo(d.i); };

  // ---- birthday poster ----
  const dlg = $('#poster'), pd = $('#p-date'), note = $('#p-note'), poster = { style: 'threads', lens: 'status' };
  const READY = '2400 by 3200 pixels, prints well up to about 12 by 16 inches.', two = (v) => String(v).padStart(2, '0');
  /** Reads DD/MM/YYYY. Returns a day number, or the reason it cannot be used. */
  const birth = () => {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(pd.value.trim()); if (!m) return 'Type the date as DD/MM/YYYY, for example 14/08/1995.';
    const [d, mo, y] = [+m[1], +m[2], +m[3]], day = dayOf(y, mo, d), real = dateOf(day);
    if (real.getUTCDate() !== d || real.getUTCMonth() !== mo - 1) return 'That date does not exist. The day comes first, then the month.';
    return y < 1900 || day > meta.today ? `Choose a date between 01/01/1900 and ${dmy(meta.today)}.` : day;
  };
  const dmy = (day) => { const t = dateOf(day); return `${two(t.getUTCDate())}/${two(t.getUTCMonth() + 1)}/${t.getUTCFullYear()}`; }, iso = (day) => dateOf(day).toISOString().slice(0, 10);
  pd.addEventListener('input', (e) => { // add the slashes while typing, but leave corrections alone
    if (e.inputType?.startsWith('delete') || pd.selectionStart !== pd.value.length) return;
    const parts = pd.value.split(/[^\d]+/), typed = parts.map((p, k) => (k < parts.length - 1 && k < 2 ? p.padStart(2, '0') : p)).join('').slice(0, 8);
    pd.value = typed.length > 4 ? `${typed.slice(0, 2)}/${typed.slice(2, 4)}/${typed.slice(4)}` : typed.length > 2 ? `${typed.slice(0, 2)}/${typed.slice(2)}` : typed;
    if (typed.length === 2 || typed.length === 4) pd.value += '/';
  });
  const compose = (canvas, w) => { const day = birth(); if (typeof day === 'string') return false; drawPoster(canvas, w, { sky, data, details, tallies, day, name: $('#p-name').value.trim(), ...poster }); return true; };
  let wait; const refresh = () => { clearTimeout(wait); wait = setTimeout(() => { if (!dlg.open) return; const ok = compose($('#preview'), 1080); $('#p-save').disabled = $('#p-share').disabled = !ok; pd.setAttribute('aria-invalid', !ok); const err = $('#p-err'); err.hidden = ok; err.textContent = ok ? '' : birth(); note.textContent = READY; }, 120); };
  const openPoster = (day) => { stop(); if (day !== undefined || !pd.value) pd.value = dmy(day ?? dayOf(1990, 6, 15)); dlg.showModal(); if (day === undefined) pd.select(); refresh(); detailsReady.then(refresh, () => {}); sky.ready.then(refresh); };
  $('#b-poster').onclick = () => openPoster(); pd.addEventListener('input', refresh); $('#p-name').oninput = refresh;
  for (const id of lensIds) { const b = el('button', lenses[id].label); b.type = 'button'; b.dataset.v = id; b.setAttribute('aria-pressed', id === 'status'); $('#p-lens').append(b); }
  for (const [box, k] of [['#p-style', 'style'], ['#p-lens', 'lens']]) $(box).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; press($(box), b); poster[k] = b.dataset.v; refresh(); };
  dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
  dlg.querySelector('form').onsubmit = (e) => { if (e.submitter?.className !== 'close') e.preventDefault(); };
  $('#p-save').onclick = () => {
    const big = document.createElement('canvas'); note.textContent = 'Drawing the full-size poster…';
    setTimeout(() => { if (!compose(big, 2400)) return; const file = `sky-${iso(birth())}.jpg`; big.toBlob((blob) => { if (!blob) return (note.textContent = 'This device ran out of memory for the full-size poster.'); const a = el('a'); a.href = URL.createObjectURL(blob); a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); note.textContent = `Saved as ${file}`; }, 'image/jpeg', 0.93); }, 30);
  };
  $('#p-share').onclick = async () => { const u = new URL(location.href); u.search = ''; u.searchParams.set('born', iso(birth())); try { await navigator.clipboard.writeText(u.href); note.textContent = 'Link copied. It contains the date but not the name.'; } catch { note.textContent = u.href; } };

  // ---- pointer over the sky ----
  const canvas = $('#sky'), tag = $('#tag'), mark = $('#mark'), here = $('#here'), pt = {}; let mouse = null, down = null, stale = 0, slowTick = 0;
  canvas.addEventListener('pointermove', (e) => { mouse = e.pointerType === 'mouse' && !e.buttons ? [e.clientX, e.clientY] : null; if (e.buttons) { tag.hidden = true; over = -1; } });
  canvas.addEventListener('pointerleave', () => { mouse = null; tag.hidden = true; over = -1; });
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; if (document.activeElement === q) q.blur(); });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const i = over >= 0 && e.pointerType === 'mouse' ? over : sky.pick(e.clientX, e.clientY, st.day, st.vis, e.pointerType === 'mouse' ? 16 : 24);
    if (i >= 0) { if (st.playing) stop(); select(i); } else if ($('#above').hidden) { panel(null); select(-1); }
  });
  addEventListener('keydown', (e) => {
    if (dlg.open) return; const typing = /INPUT/.test(e.target.tagName);
    if (e.key === '/' && !typing) { e.preventDefault(); q.focus(); }
    if (e.key === ' ' && !typing && !/BUTTON|A/.test(e.target.tagName)) { e.preventDefault(); play(); }
    if (e.key === 'Escape') { const back = ['above', 'about'].find((p) => $(`#${p}`).contains(document.activeElement)); panel(null); select(-1); if (back) $(`#b-${back}`).focus(); }
  });
  const hover = (dt) => {
    stale += dt; if (stale < 0.09) return; stale = 0;
    over = mouse && details && st.speed < 60 ? sky.pick(...mouse, st.day, st.vis, 14) : -1;
    canvas.classList.toggle('over', over >= 0); tag.hidden = over < 0; if (over >= 0) { tag.textContent = details.name[over]; tag.style.setProperty('--c', colorOf(over)); }
  };
  const follow = (dt) => {
    if (over >= 0) { sky.project(over, st.day, st.vis, pt); tag.style.transform = `translate(${Math.min(pt.x + 14, innerWidth - tag.offsetWidth - 8)}px, ${pt.y - 36}px)`; }
    const i = st.sel, there = i >= 0 && !!sky.where(i, st.day, st.vis, pt); sky.showRing(there ? i : -1, st.day, st.vis);
    if (there) { sky.project(i, st.day, st.vis, pt); mark.style.transform = `translate(${pt.x}px, ${pt.y}px)`; } mark.hidden = !there || pt.hidden;
    const showHere = st.mode === 'live' && st.place && !$('#above').hidden;
    if (showHere) { const o = observer(st.place.lat, st.place.lon, live.ms); sky.v.set(...o.pos).multiplyScalar(1.002); sky.toScreen(sky.v, pt); here.style.transform = `translate(${pt.x}px, ${pt.y}px)`; if (here.textContent !== st.place.name) here.textContent = st.place.name; } here.hidden = !showHere || pt.hidden;
    slowTick += dt; if (slowTick > 1) { slowTick = 0; overhead(); }
  };

  // ---- go ----
  const segs = new ResizeObserver((l) => l.forEach((x) => slide(x.target))); document.querySelectorAll('.seg').forEach((x) => segs.observe(x));
  addEventListener('resize', layout); setLens('status'); layout(); buildSpeed(); setPlaying(false); readout();
  const born = new URLSearchParams(location.search).get('born'), asked = /^(\d{4})-(\d\d)-(\d\d)$/.exec(born ?? '');
  if (!asked && !calm) { const c0 = sky.camera.position, near = c0.length(), dir = c0.toArray(); c0.multiplyScalar(2.1); sky.flyTo(dir, near, 3.4); } // arrive from far out
  await sky.warm(st);
  let prev = performance.now();
  const loop = (t) => {
    const dt = Math.min(0.1, Math.max(0, t - prev) / 1000); prev = t;
    if (!dlg.open) { tick(dt); readout(); hover(dt); sky.render(dt, st); follow(dt); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame((t) => { prev = t; loop(t); $('#veil').classList.add('gone'); });
  setTimeout(() => { settle(); const next = () => { const k = lensIds.find((x) => !made[x]); if (k) idle(() => { tallies[k]; next(); }); }; next(); }, calm ? 300 : 3600);
  if (asked) { settle(); openPoster(dayOf(+asked[1], +asked[2], +asked[3])); }
  if (import.meta.env.DEV) window.__on = { st, sky, line, live, data, visit, moments, select, go, goTo, setMode, setPlace, setLens, get details() { return details; } };
}

start().catch((err) => {
  console.error(err);
  const b = document.createElement('button'); b.className = 'ink';
  $('#veil').classList.remove('gone'); $('#veil i').hidden = true;
  $('#veil p').textContent = /webgl/i.test(err.message) ? 'This browser could not start WebGL, which draws the sky. Try a current desktop browser.' : 'The catalogue did not load. Check your connection and try again.';
  b.textContent = 'Try again'; b.onclick = () => location.reload(); $('#veil').append(b);
});

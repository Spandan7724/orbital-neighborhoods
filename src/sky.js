import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { orbitGLSL, orbitPos, gmst, sunDir } from './orbit.js';
import { MU } from './live.js';
import { lenses, lensIds } from './lenses.js';
import { dayOfMs, observer } from './observe.js';

const SEG = 24;
// One vertex preamble for dots and threads, in both the historical and the live view.
const common = /* glsl */ `
  attribute vec3 iOrbit; attribute vec4 iShape; attribute vec2 iSpread; attribute vec4 iLife; attribute vec4 iKind;
  uniform float uTime, uWindow, uFocus, uFlicker, uRush, uCam, uLens, uPick, uObs;
  uniform vec2 uEvent; uniform vec3 uObsPos, uObsUp; uniform vec4 uClass[8]; uniform float uMask[8];
  varying vec4 vCol;
  ${orbitGLSL}
  #ifdef LIVE
    attribute vec3 iPos, iVel; uniform float uLiveDt;
    vec3 place(float back) {
      float dt = uLiveDt - back, r = length(iPos);
      return iPos + iVel * dt - iPos * (${(MU / 2).toExponential(8)} * dt * dt / (r * r * r));
    }
    bool gone() { return dot(iPos, iPos) < 0.5; }
  #else
    vec3 place(float back) { return orbitPos(iOrbit, iShape, iSpread, iLife, back); }
    bool gone() { return uDay < iLife.x || uDay >= iLife.y; }
  #endif
  // Objects drifting past the lens would scratch across the frame, so they fade out.
  float clearLens(float z) { return smoothstep(0.12, 0.62, z / uCam); }
  int classOf() {
    if (uLens < 0.5) return iKind.x < 0.5 ? (uDay < iLife.z ? 0 : 1) : iKind.x < 1.5 ? 2 : 3;
    if (uLens < 1.5) return int(iKind.z + 0.5);
    if (uLens < 2.5) { float y = (uDay - iLife.x) / 365.25; return y < 1.0 ? 0 : y < 5.0 ? 1 : y < 15.0 ? 2 : y < 30.0 ? 3 : 4; }
    float h = (iOrbit.x - 1.0) * 6378.137;
    return h < 600.0 ? 0 : h < 1000.0 ? 1 : h < 2000.0 ? 2 : h < 34000.0 ? 3 : h < 37500.0 ? 4 : 5;
  }
  vec4 look(vec3 p) {
    int k = classOf();
    vec3 col = uClass[k].rgb; float lum = uClass[k].a, seed = iOrbit.z;
    if (iKind.x > 0.5) { // tumbling junk catches the light unevenly
      float f = sin(uTime * (0.7 + seed * 3.1) + seed * 80.0);
      lum *= mix(1.0, 0.6 + 1.0 * f * f * f * f, uFlicker);
    }
    #ifndef LIVE
      float fresh = (1.0 - smoothstep(0.0, uWindow, uDay - iLife.x)) * (1.0 - 0.85 * uRush);
      float dying = iLife.y < 65535.0 ? (1.0 - smoothstep(0.0, uWindow * 0.8, iLife.y - uDay)) * (1.0 - 0.7 * uRush) : 0.0;
      col = mix(col, vec3(1.0), fresh * 0.65); col = mix(col, vec3(1.0, 0.12, 0.25), dying);
      lum *= 1.0 + fresh * 1.6 + dying * 1.2;
    #endif
    float ev = floor(iKind.y / 16.0);
    float mine = (ev > 0.5 && (abs(ev - uEvent.x) < 0.5 || abs(ev - uEvent.y) < 0.5)) ? 1.0 : 0.0;
    lum *= mix(1.0, mix(0.2, 1.8, mine), uFocus);
    lum *= mix(1.0, iKind.w > 0.5 ? 2.4 : 0.1, uPick);
    if (uObs > 0.0) { vec3 d = p - uObsPos; lum *= mix(1.0, dot(d, uObsUp) > 0.1736 * length(d) ? 3.0 : 0.14, uObs); }
    return vec4(col, lum * uMask[k]);
  }`;

const pointVert = /* glsl */ `
  uniform float uDpr, uSize, uGain;
  ${common}
  void main() {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vCol = vec4(0.0);
    if (gone()) return;
    vec3 p = place(0.0);
    vec4 c = look(p); if (c.a <= 0.0) return;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float px = uSize * (0.75 + 0.5 * iOrbit.z) * sqrt(4.0 / -mv.z) * (0.85 + 0.25 * min(c.a, 3.0));
    gl_PointSize = max(px, 1.25) * uDpr;
    vCol = vec4(c.rgb * c.a * uGain * min(1.0, px / 1.25) * clearLens(-mv.z), 1.0);
  }`;
const pointFrag = /* glsl */ `
  varying vec4 vCol;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = exp(-d * d * 3.2) * step(d, 1.0);
    gl_FragColor = vec4(vCol.rgb * a, a);
  }`;
const threadVert = /* glsl */ `
  uniform float uArc, uThread, uKeep;
  ${common}
  void main() {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec4(0.0);
    if (gone() || fract(iOrbit.z * 7.31) > uKeep) return;
    float k = position.x;
    #ifdef LIVE
      vec3 p = place(k * 75.0);
    #else
      vec3 p = place(k * uArc * (0.6 + 0.8 * iOrbit.z) * mix(min(1.0, 1.1 / iOrbit.x), 1.0, uRush));
    #endif
    vec4 c = look(p); if (c.a <= 0.0) return;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    vCol = vec4(c.rgb * c.a * uThread * pow(1.0 - k, 1.6) * clearLens(-mv.z), 1.0);
  }`;

const earthVert = /* glsl */ `
  varying vec2 vUv; varying vec3 vN, vW;
  void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
const earthFrag = /* glsl */ `
  uniform sampler2D uNight, uDayMap; uniform vec3 uSun; uniform float uReady;
  varying vec2 vUv; varying vec3 vN, vW;
  void main() {
    vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
    float s = dot(n, uSun), lit = smoothstep(-0.12, 0.55, s);
    vec3 night = pow(texture2D(uNight, vUv).rgb, vec3(2.2));
    vec3 day = pow(texture2D(uDayMap, vUv).rgb, vec3(2.2));
    float city = max(night.r - night.b * 0.9, 0.0);
    vec3 ground = vec3(dot(night, vec3(0.3, 0.4, 0.3))) * vec3(0.42, 0.55, 0.72) * 1.7;
    vec3 col = ground + city * vec3(1.0, 0.72, 0.44) * 1.1 * (1.0 - lit);
    vec3 grey = vec3(dot(day, vec3(0.3, 0.6, 0.1)));
    col += mix(grey, day, 0.45) * vec3(0.62, 0.78, 1.0) * lit * 0.17;
    float rim = pow(1.0 - max(dot(n, v), 0.0), 3.4);
    col += rim * vec3(0.16, 0.30, 0.46) * (0.10 + 0.95 * smoothstep(-0.35, 0.5, s));
    gl_FragColor = vec4(col * uReady + vec3(0.0015, 0.0025, 0.004), 1.0);
  }`;
const airFrag = /* glsl */ `
  uniform vec3 uSun; varying vec3 vN, vW; varying vec2 vUv;
  void main() {
    vec3 v = normalize(cameraPosition - vW);
    float h = max(-dot(normalize(vN), v), 0.0);
    float a = pow(h, 5.0) * 2.4 * (0.10 + 0.9 * smoothstep(-0.45, 0.5, dot(normalize(vN), uSun)));
    gl_FragColor = vec4(vec3(0.20, 0.42, 0.66) * a, a);
  }`;

const filmShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uGrain; varying vec2 vUv;
    float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec2 q = vUv - vec2(0.5, 0.56);
      c += vec3(0.0010, 0.0016, 0.0025) * (1.0 - dot(q, q) * 1.3);
      float l = max(max(c.r, c.g), c.b); // roll highlights off by brightness, so gold stays gold
      c *= (1.0 - exp(-l * 1.35)) / max(l, 1e-4);
      c = mix(c, vec3(dot(c, vec3(0.33))), smoothstep(0.75, 1.0, dot(c, vec3(0.33))) * 0.35);
      c *= 1.0 - dot(q, q) * 0.75;
      c = pow(max(c, 0.0), vec3(1.0 / 2.2));
      c += (rnd(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.028 * uGrain;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export class Sky {
  constructor(canvas, data, { calm = false } = {}) {
    this.data = data; this.calm = calm;
    const { c, meta } = data, N = meta.count;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the film pass encodes sRGB itself
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0, 0, 0);
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.05, 400);
    // Open on the night side, with the Sun just past the edge of the globe.
    const [sx, , sz] = sunDir(meta.refDay), az = Math.atan2(sz, sx) + Math.PI * 0.72;
    this.camera.position.set(Math.cos(az) * 5.45, 1.75, Math.sin(az) * 5.45);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.06, enablePan: false, minDistance: 1.6, maxDistance: 40, rotateSpeed: 0.55, zoomSpeed: 0.7 });
    this.controls.addEventListener('start', () => { this.flight = null; this.follow = -1; this.onrelease?.(); });

    const f3 = new Float32Array(N * 3), shape = new Uint16Array(N * 4), spread = new Int16Array(N * 2), life = new Uint16Array(N * 4), kind = new Uint8Array(N * 4);
    let s = 1234567;
    const rand = () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x7fffffff; };
    for (let i = 0; i < N; i++) {
      const p = i * 3, q = i * 4;
      f3[p] = c.a[i]; f3[p + 1] = c.n[i]; f3[p + 2] = rand();
      shape[q] = c.e[i]; shape[q + 1] = c.inc[i]; shape[q + 2] = c.raan[i]; shape[q + 3] = c.argp[i];
      spread[i * 2] = c.dRaan[i]; spread[i * 2 + 1] = c.dMa[i];
      life[q] = c.born[i]; life[q + 1] = c.died[i]; life[q + 2] = c.opEnd[i]; life[q + 3] = c.ma[i];
      kind[q] = c.kind[i]; kind[q + 1] = c.flags[i]; kind[q + 2] = c.nation[i];
    }
    this.u = Object.fromEntries(Object.entries({
      uDay: meta.today, uToday: meta.today, uVis: 0, uTime: 0, uWindow: 12, uFocus: 0, uFlicker: calm ? 0 : 1,
      uEvent: new THREE.Vector2(), uDpr: 1, uSize: 2.1, uGain: 1, uArc: 0.1, uThread: 0.1, uKeep: 1, uRush: 0, uCam: 5, uLens: 0, uPick: 0, uObs: 0, uLiveDt: 0,
      uObsPos: new THREE.Vector3(), uObsUp: new THREE.Vector3(), uClass: Array.from({ length: 8 }, () => new THREE.Vector4()), uMask: new Array(8).fill(1),
    }).map(([k, value]) => [k, { value }]));
    const blend = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation };

    const src = { iOrbit: [f3, 3], iShape: [shape, 4, true], iSpread: [spread, 2, true], iLife: [life, 4], iKind: [kind, 4] };
    const pick = (arr, size, ids) => {
      if (!ids) return arr;
      const out = new arr.constructor(ids.length * size);
      for (let k = 0, o = 0; k < ids.length; k++) for (let j = 0, from = ids[k] * size; j < size; j++) out[o++] = arr[from + j];
      return out;
    };
    this.kinds = []; // every copy of the kind attribute, so search highlights reach them all
    const fill = (g, Attr, ids) => {
      for (const [name, [arr, size, norm]] of Object.entries(src)) {
        const at = new Attr(pick(arr, size, ids), size, !!norm); g.setAttribute(name, at);
        if (name === 'iKind') this.kinds.push([at, ids]);
      }
    };
    this.dots = (ids, defines = {}) => {
      const g = new THREE.BufferGeometry(); fill(g, THREE.BufferAttribute, ids); g.setAttribute('position', g.attributes.iOrbit);
      return new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.u, defines, vertexShader: pointVert, fragmentShader: pointFrag, ...blend }));
    };
    this.lines = (seg, ids, defines = {}) => {
      const g = new THREE.InstancedBufferGeometry(), k = new Float32Array((seg + 1) * 3);
      for (let i = 0; i <= seg; i++) k[i * 3] = i / seg;
      g.setAttribute('position', new THREE.BufferAttribute(k, 3)); fill(g, THREE.InstancedBufferAttribute, ids);
      return new THREE.Line(g, new THREE.ShaderMaterial({ uniforms: this.u, defines, vertexShader: threadVert, fragmentShader: 'varying vec4 vCol; void main(){ gl_FragColor = vCol; }', ...blend }));
    };
    this.points = this.dots();
    // Silk is drawn from every early object but only a quarter of the later crowd:
    // separate strands read better than a haze, and laptops keep up.
    this.silk = [];
    for (let i = 0; i < N; i++) if (i < 1500 || f3[i * 3 + 2] < 0.25) this.silk.push(i);
    this.silkBorn = new Int32Array(meta.today + 2);
    for (const i of this.silk) this.silkBorn[c.born[i]]++;
    for (let d = 1; d < this.silkBorn.length; d++) this.silkBorn[d] += this.silkBorn[d - 1];
    this.short = this.lines(3); this.long = this.lines(SEG, this.silk);
    for (const m of [this.points, this.short, this.long]) { m.frustumCulled = false; this.scene.add(m); }

    this.sun = new THREE.Vector3(...sunDir(meta.refDay)).normalize();
    const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); blank.needsUpdate = true;
    this.earthU = { uNight: { value: blank }, uDayMap: { value: blank }, uSun: { value: this.sun }, uReady: { value: 0 } };
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 96), new THREE.ShaderMaterial({ uniforms: this.earthU, vertexShader: earthVert, fragmentShader: earthFrag }));
    const air = new THREE.Mesh(new THREE.SphereGeometry(1.055, 128, 64), new THREE.ShaderMaterial({ uniforms: { uSun: { value: this.sun } }, vertexShader: earthVert, fragmentShader: airFrag, side: THREE.BackSide, ...blend }));
    this.scene.add(this.earth, air, this.stars(rand));
    // Decoded off the main thread, then handed to the GPU before the first frame when they arrive in time.
    const map = async (name) => {
      const res = await fetch(`${import.meta.env.BASE_URL}img/${name}`); if (!res.ok) throw new Error(`${name} returned ${res.status}`);
      const t = new THREE.Texture(await createImageBitmap(await res.blob(), { imageOrientation: 'flipY', colorSpaceConversion: 'none' }));
      t.flipY = false; t.anisotropy = 8; t.needsUpdate = true; return t;
    };
    this.ready = Promise.all([map('earth-night.jpg'), map('earth-day.jpg')]).then(async ([night, day]) => {
      for (const t of [night, day]) { this.renderer.initTexture(t); t.image.close?.(); await new Promise((ok) => setTimeout(ok, 0)); }
      this.earthU.uNight.value = night; this.earthU.uDayMap.value = day; this.dawn = true;
    }).catch(() => { this.dawn = true; });

    this.ring = new THREE.LineLoop(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(256 * 3), 3)),
      new THREE.LineBasicMaterial({ color: new THREE.Color(1.1, 1.25, 1.5), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.ring.frustumCulled = false; this.ring.visible = false; this.scene.add(this.ring);

    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.34, 0.55, 0.55);
    this.film = new ShaderPass(filmShader);
    this.composer.addPass(this.bloom); this.composer.addPass(this.film);
    this.v = new THREE.Vector3(); this.w = new THREE.Vector3();
    this.slow = 0; this.scale = 1; this.fine = 0; this.follow = -1; this.now = meta.now;
    this.setLens('status');
  }

  stars(rand) {
    const n = 2600, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const z = rand() * 2 - 1, a = rand() * 6.2832, r = Math.sqrt(1 - z * z), m = 0.05 + 0.55 * rand() ** 7, t = rand();
      pos.set([r * Math.cos(a) * 200, z * 200, r * Math.sin(a) * 200], i * 3);
      col.set([m * (0.8 + 0.2 * t), m * 0.88, m * (1.08 - 0.3 * t)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.starMat = new THREE.PointsMaterial({ size: 1.5, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    return new THREE.Points(g, this.starMat);
  }

  /** Multisampling costs integrated graphics five times the frame, so only posters and fast cards get it. */
  smooth(n) {
    for (const t of [this.composer.renderTarget1, this.composer.renderTarget2]) if (t.samples !== n) { t.samples = n; t.dispose(); }
  }

  /** Compile, upload and draw once behind the loading screen, and settle on a sharpness this machine can hold. */
  async warm(state) {
    await this.renderer.compileAsync(this.scene, this.camera);
    await Promise.race([this.ready, new Promise((ok) => setTimeout(ok, 1500))]);
    const gl = this.renderer.getContext(), px = new Uint8Array(4), time = () => { const t = performance.now(); this.render(0, state); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
    time(); await new Promise((ok) => setTimeout(ok, 0));
    const ms = Math.min(time(), time(), time());
    if (ms > 19) { this.scale = Math.max(0.6, Math.round(Math.sqrt(17 / ms) * 20) / 20); this.resize(this.w_, this.h_, this.lift); time(); }
    else if (ms < 4) { this.smooth(this.fine = 2); time(); if (Math.min(time(), time()) > 8) this.smooth(this.fine = 0); }
    this.slow = -40;
  }

  resize(w, h, lift) {
    this.w_ = w; this.h_ = h; this.lift = lift;
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * this.scale;
    this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr); this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    // Portrait screens need a wider lens to keep the whole shell in frame.
    this.camera.fov = w / h < 1 ? 34 + (1 - w / h) * 34 : 34;
    this.camera.setViewOffset(w, h, 0, lift, w, h);
    this.u.uDpr.value = dpr; this.starMat.size = 1.5 * dpr;
  }

  /** Swing the camera so a group's orbit is seen at a slant. Any drag cancels it. */
  flyTo(dir, dist, secs = 2.6) {
    const to = new THREE.Spherical().setFromVector3(new THREE.Vector3(...dir)); to.radius = dist;
    const from = new THREE.Spherical().setFromVector3(this.camera.position);
    while (to.theta - from.theta > Math.PI) to.theta -= 2 * Math.PI;
    while (to.theta - from.theta < -Math.PI) to.theta += 2 * Math.PI;
    to.makeSafe();
    this.flight = { from, to, t: this.calm ? 1 : 0, secs };
  }

  setLens(id) {
    this.lens = lenses[id]; this.u.uLens.value = lensIds.indexOf(id); this.u.uMask.value.fill(1);
    this.lens.classes.forEach(([, hex, lum], k) => { const c = new THREE.Color().setStyle(hex); this.u.uClass.value[k].set(c.r, c.g, c.b, lum); });
  }
  setMask(k, on) { this.u.uMask.value[k] = on ? 1 : 0; }
  /** Light up a set of objects and dim the rest. Pass null to clear. */
  setPick(ids) {
    const on = ids && new Uint8Array(this.data.meta.count); if (ids) for (const i of ids) on[i] = 1;
    this.picked = on; this.u.uPick.value = ids ? 1 : 0;
    if (ids) for (const [at, map] of this.kinds) { for (let k = 0; k < at.count; k++) at.array[k * 4 + 3] = on[map ? map[k] : k]; at.needsUpdate = true; }
  }
  setObserver(place) { this.place = place; }

  startLive(live) {
    this.live = live;
    if (!this.liveDots) {
      const ids = live.index, M = ids.length;
      this.liveDots = this.dots(ids, { LIVE: 1 }); this.liveLines = this.lines(4, ids, { LIVE: 1 });
      for (const [m, Attr] of [[this.liveDots, THREE.BufferAttribute], [this.liveLines, THREE.InstancedBufferAttribute]]) {
        for (const n of ['iPos', 'iVel']) m.geometry.setAttribute(n, new Attr(new Float32Array(M * 3), 3).setUsage(THREE.DynamicDrawUsage));
        m.frustumCulled = false; this.scene.add(m);
      }
      this.liveLines.geometry.instanceCount = M; this.liveDots.geometry.setDrawRange(0, M);
      if (this.picked) this.setPick([...this.picked.keys()].filter((i) => this.picked[i]));
    }
    live.fresh = true;
  }
  stopLive() { this.live = null; }

  /** Where object i is now, in whichever view is showing. Null when it is not there. */
  where(i, day, vis, out) {
    const { c, meta } = this.data;
    if (this.live) return this.live.has(i) ? this.live.at(i, out) : null;
    return c.born[i] <= day && c.died[i] > day ? orbitPos(c, i, day, meta.today, vis, 0, out) : null;
  }
  project(i, day, vis, out) {
    if (!this.where(i, day, vis, this.v)) { out.hidden = true; return out; }
    return this.toScreen(this.v, out);
  }
  toScreen(p, out) {
    const cam = this.camera.position, d = this.w.copy(p).sub(cam), len = d.length();
    d.divideScalar(len);
    const b = cam.dot(d), disc = b * b - (cam.lengthSq() - 1);
    out.hidden = disc > 0 && -b - Math.sqrt(disc) < len && -b - Math.sqrt(disc) > 0;
    d.copy(p).project(this.camera);
    out.x = (d.x * 0.5 + 0.5) * this.w_; out.y = (0.5 - d.y * 0.5) * this.h_;
    if (d.z > 1) out.hidden = true;
    return out;
  }
  pick(mx, my, day, vis, radius = 11) {
    const { c, counts } = this.data, n = counts.born[Math.floor(day)] ?? 0, out = {}, mask = this.u.uMask.value;
    let best = -1, bd = radius * radius;
    for (let i = 0; i < n; i++) {
      if (c.died[i] <= day || (this.picked && !this.picked[i])) continue;
      this.project(i, day, vis, out);
      if (out.hidden) continue;
      const d = (out.x - mx) ** 2 + (out.y - my) ** 2;
      if (d < bd && mask[this.lens.at(c, i, day)]) { bd = d; best = i; }
    }
    return best;
  }
  showRing(i, day, vis) {
    const on = i >= 0 && this.where(i, day, vis, this.v); this.ring.visible = !!on;
    if (!on) return;
    const arr = this.ring.geometry.attributes.position;
    if (this.live) { // trace the osculating orbit from position and velocity
      const k = this.live.slot[i] * 3, r = new THREE.Vector3(this.v.x, this.v.y, this.v.z), dt = (this.live.ms - this.live.t0) / 1000, g = (-MU * dt) / r.length() ** 3;
      const vel = new THREE.Vector3().fromArray(this.live.vel, k).addScaledVector(r, g), h = r.clone().cross(vel);
      const ecc = vel.clone().cross(h).divideScalar(MU).sub(r.clone().normalize()), e = Math.min(ecc.length(), 0.98), P = e > 1e-6 ? ecc.normalize() : r.clone().normalize();
      const Q = h.clone().normalize().cross(P), semi = h.lengthSq() / MU;
      for (let j = 0; j < 256; j++) { const t = (j / 256) * Math.PI * 2, rad = semi / (1 + e * Math.cos(t)), x = rad * Math.cos(t), y = rad * Math.sin(t); arr.setXYZ(j, P.x * x + Q.x * y, P.y * x + Q.y * y, P.z * x + Q.z * y); }
    } else for (let k = 0; k < 256; k++) { orbitPos(this.data.c, i, day, this.data.meta.today, vis, (k / 256) * Math.PI * 2, this.v); arr.setXYZ(k, this.v.x, this.v.y, this.v.z); }
    arr.needsUpdate = true;
  }

  /** Set every date-dependent uniform and choose which layers to draw. */
  expose(day, vis, speed) {
    const u = this.u, { counts, meta } = this.data, live = this.live;
    const d = Math.min(Math.floor(day), meta.today), born = counts.born[d] ?? 0, up = counts.all[d] ?? 0, rush = Math.min(1, speed / 900);
    u.uDay.value = day; u.uVis.value = vis;
    u.uRush.value = rush; u.uCam.value = this.camera.position.length();
    this.bloom.strength = 0.32 - 0.22 * rush;
    u.uWindow.value = Math.max(10, speed * 0.45);
    // Expose for the crowd: a lone Sputnik burns bright, today's swarm is held back.
    const crowd = Math.pow(900 / Math.max(up, 900), 0.2);
    u.uGain.value = (up < 60 ? 2.6 : 2.5) * crowd * (1 - 0.55 * rush);
    u.uSize.value = up < 60 ? 5 : 2.25 + 1.7 * Math.pow(60 / up, 0.3);
    u.uArc.value = 0.055 + 2.3 * rush * rush * (3 - 2 * rush) + (up < 60 ? 0.35 : 0);
    u.uThread.value = 0.34 * Math.pow(900 / Math.max(up, 300), 0.42) * (1 - 0.45 * rush);
    this.points.geometry.setDrawRange(0, born);
    this.short.geometry.instanceCount = born; this.long.geometry.instanceCount = this.silkBorn[d] ?? 0;
    const isLong = u.uArc.value > 0.3, past = !live && born > 0;
    this.points.visible = past; this.short.visible = past && !isLong; this.long.visible = past && isLong;
    if (this.liveDots) this.liveDots.visible = this.liveLines.visible = !!live;
  }

  /** One still frame of a past day, for posters. Everything it changes is put back by the next frame. */
  still(w, h, day, silk, lens) {
    const keep = { live: this.live, pos: this.camera.position.clone(), mask: [...this.u.uMask.value], lens: lensIds.find((k) => lenses[k] === this.lens), ring: this.ring.visible, grain: this.film.uniforms.uGrain.value };
    const u = this.u, pick = u.uPick.value, obs = u.uObs.value, focus = u.uFocus.value, spin = this.earth.rotation.y, lit = this.earthU.uReady.value, sun = this.sun.clone();
    try {
      this.smooth(2);
      this.live = null; this.ring.visible = false; u.uPick.value = u.uObs.value = u.uFocus.value = 0; this.film.uniforms.uGrain.value = 0.6;
      this.earthU.uReady.value = this.dawn ? 1 : 0; this.earth.rotation.y = gmst(this.now);
      this.setLens(lens); this.sun.set(...sunDir(this.data.meta.refDay));
      const az = Math.atan2(this.sun.z, this.sun.x) + Math.PI * 0.72;
      this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false); this.composer.setPixelRatio(1); this.composer.setSize(w, h);
      this.camera.position.set(Math.cos(az) * 5.8, 1.9, Math.sin(az) * 5.8); this.camera.lookAt(0, 0, 0);
      this.camera.aspect = w / h; this.camera.fov = 41; this.camera.setViewOffset(w, h, 0, h * 0.135, w, h);
      u.uDpr.value = w / 820; this.starMat.size = w / 700;
      this.expose(day, 0, silk ? 620 : 0); this.composer.render(0);
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(this.renderer.domElement, 0, 0);
      return c;
    } finally {
      this.smooth(this.fine);
      this.live = keep.live; this.setLens(keep.lens); keep.mask.forEach((m, k) => { u.uMask.value[k] = m; });
      u.uPick.value = pick; u.uObs.value = obs; u.uFocus.value = focus; this.ring.visible = keep.ring; this.film.uniforms.uGrain.value = keep.grain;
      this.earth.rotation.y = spin; this.earthU.uReady.value = lit; this.sun.copy(sun);
      this.camera.position.copy(keep.pos); this.camera.lookAt(0, 0, 0); this.resize(this.w_, this.h_, this.lift);
    }
  }

  render(dt, { day, vis, speed, focus, event }) {
    const u = this.u, { live } = this;
    u.uTime.value += dt; u.uFocus.value = live ? 0 : focus; u.uEvent.value.set(event[0], event[1]);
    this.expose(day, vis, live ? 0 : speed);
    const ms = live?.ms;
    if (live) {
      if (live.fresh) {
        live.fresh = false;
        for (const m of [this.liveDots, this.liveLines]) for (const [n, arr] of [['iPos', live.pos], ['iVel', live.vel]]) { const at = m.geometry.attributes[n]; at.array.set(arr); at.needsUpdate = true; }
      }
      u.uLiveDt.value = (ms - live.t0) / 1000;
    }
    this.sun.set(...sunDir(live ? dayOfMs(ms) : this.now));
    const seen = live && this.place ? 1 : 0; u.uObs.value += (seen - u.uObs.value) * (1 - Math.exp(-dt * 4)); if (u.uObs.value < 0.01) u.uObs.value = 0;
    if (seen) { const o = observer(this.place.lat, this.place.lon, ms); u.uObsPos.value.set(...o.pos); u.uObsUp.value.set(...o.up); }

    if (this.flight) {
      const f = this.flight; f.t = Math.min(1, f.t + dt / f.secs);
      const k = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2, s = new THREE.Spherical(
        f.from.radius + (f.to.radius - f.from.radius) * k, f.from.phi + (f.to.phi - f.from.phi) * k, f.from.theta + (f.to.theta - f.from.theta) * k);
      this.camera.position.setFromSpherical(s);
      if (f.t >= 1) this.flight = null;
    }
    if (this.follow >= 0 && !this.flight && this.where(this.follow, day, vis, this.v)) {
      const r = this.camera.position.length(), dir = this.v.normalize();
      this.camera.position.normalize().lerp(dir, 1 - Math.exp(-dt * 3)).setLength(r);
    }
    this.controls.update(dt);
    this.earth.rotation.y = live ? gmst(dayOfMs(ms)) : gmst(this.now) + vis * 0.0043752695;
    if (this.dawn) this.earthU.uReady.value = Math.min(1, this.earthU.uReady.value + dt * 1.5);
    this.film.uniforms.uTime.value = this.calm ? 0 : (this.film.uniforms.uTime.value + dt) % 1000;
    this.composer.render(dt);

    // Trade sharpness, then thread count, for a steady frame rate on weaker machines.
    this.slow = dt > 0.03 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow > 24) {
      this.slow = 0;
      if (this.fine) this.smooth(this.fine = 0); else if (this.scale > 0.6) { this.scale = Math.max(0.6, this.scale - 0.2); this.resize(this.w_, this.h_, this.lift); } else u.uKeep.value = Math.max(0.2, u.uKeep.value * 0.6);
    }
  }
}

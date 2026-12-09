/* Apex Rush 3D - procedural 3D racing, peer-to-peer multiplayer (PeerJS), no build step.
   Uses three.js (MIT) and PeerJS (MIT). */
(() => {
'use strict';
const $ = id => document.getElementById(id);
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const isTouch = (window.matchMedia && matchMedia('(pointer:coarse)').matches) || 'ontouchstart' in window;
const params = new URLSearchParams(location.search);
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rnd = mulberry(1234);

// ---------- constants ----------
const HALF_W = 9, CURB_W = 1.6, RUNOFF = 6.5, BARRIER = HALF_W + CURB_W + RUNOFF + 0.4;
const MAXV = 72, ACC = 12.5, GRIP_MAX = 32;
const PALETTE = ['#b3121b', '#3a5db0', '#c9a21c', '#3f9a52', '#c9531a', '#cfcdbf', '#34323a', '#7b3fb3'];
const BOT_NAMES = ['Vega', 'Kimura', 'Rossi', 'Novak'];

// ---------- renderer ----------
const canvas = $('c');
let renderer;
window.__glerr = [];
{
  const tries = [
    { antialias: !isTouch, powerPreference: 'high-performance' },
    { antialias: false },
    { antialias: false, precision: 'mediump', powerPreference: 'default', failIfMajorPerformanceCaveat: false },
    { antialias: false, precision: 'lowp', alpha: false, stencil: false, depth: true }
  ];
  for (const o of tries) {
    try {
      const c = (renderer === undefined && tries.indexOf(o) === 0) ? canvas : canvas.cloneNode(false);
      renderer = new THREE.WebGLRenderer(Object.assign({ canvas: c }, o));
      if (c !== canvas) { canvas.replaceWith(c); c.id = 'c'; }
      break;
    } catch (e) { window.__glerr.push(String(e && e.message || e)); renderer = undefined; }
  }
  if (!renderer) {
    const n = $('nogl'); n.style.display = 'flex';
    n.insertAdjacentHTML('beforeend', '<small style="display:block;margin-top:12px;opacity:.6">' + window.__glerr.join(' | ').slice(0, 300) + '</small>');
    $('loading').classList.add('hidden'); return;
  }
}
let pixelRatio = Math.min(window.devicePixelRatio || 1, isTouch ? 2 : 2);
renderer.setPixelRatio(pixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.6;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const FOG = 0x2a1c2c;
scene.fog = new THREE.Fog(FOG, 25, 520);
const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 6000);
scene.add(camera);
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  $('rotate').classList.toggle('hidden', !(isTouch && h > w && !$('hud').classList.contains('hidden')));
}
window.addEventListener('resize', resize);

// ---------- texture helpers ----------
function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (opts.repeat) t.repeat.set(opts.repeat[0], opts.repeat[1]);
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}
function speckle(g, w, h, n, base, amt) {
  for (let i = 0; i < n; i++) {
    const v = Math.floor(base + (rnd() - 0.5) * amt);
    g.fillStyle = `rgba(${v},${v},${v},${0.25 + rnd() * 0.5})`;
    g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
  }
}

// ---------- sky ----------
const sunDir = new THREE.Vector3(0.55, 0.38, 0.45).normalize();
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { sun: { value: sunDir } },
  vertexShader: 'varying vec3 vP; void main(){ vP=position; vec4 p=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*p; }',
  fragmentShader: `varying vec3 vP; uniform vec3 sun;
    void main(){
      vec3 d=normalize(vP); float h=d.y;
      vec3 hor=vec3(0.20,0.10,0.14), zen=vec3(0.02,0.015,0.05), low=vec3(0.05,0.03,0.05);
      vec3 col=mix(hor,zen,pow(clamp(h,0.0,1.0),0.45));
      col=mix(col,low,smoothstep(0.0,-0.25,h));
      float s=max(dot(d,normalize(sun)),0.0);
      col+=vec3(0.75,0.12,0.10)*(pow(s,500.0)*8.0+pow(s,24.0)*0.35+pow(s,4.0)*0.10);
      col=mix(col,hor,exp(-abs(h)*14.0)*0.35);
      gl_FragColor=vec4(col,1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 16), skyMat);
sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
{
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat.clone()));
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.6;
}
const hemi = new THREE.HemisphereLight(0x8a84b8, 0x2a1a20, 1.5); scene.add(hemi);
const sunLight = new THREE.DirectionalLight(0xa9b4ff, 2.6);
sunLight.castShadow = true;
{
  const s = isTouch ? 1024 : 2048; sunLight.shadow.mapSize.set(s, s);
  const sc = sunLight.shadow.camera; sc.left = -55; sc.right = 55; sc.top = 55; sc.bottom = -55; sc.near = 10; sc.far = 400;
  sunLight.shadow.bias = -0.0004; sunLight.shadow.normalBias = 0.06;
}
scene.add(sunLight); scene.add(sunLight.target);

// ---------- track ----------
const TR = {};
(function buildTrackData() {
  const S = 1.35;
  const P = [[0, 0], [170, 0], [320, -15], [410, -90], [410, -190], [340, -250], [250, -230], [210, -290], [130, -340], [20, -340], [-70, -390], [-190, -360], [-230, -270], [-170, -200], [-90, -170], [-60, -100], [-130, -40], [-110, 30]]
    .map(p => new THREE.Vector3(p[0] * S, 0, p[1] * S));
  const curve = new THREE.CatmullRomCurve3(P, true, 'centripetal');
  const N = 1200;
  const pts = curve.getSpacedPoints(N); pts.pop();
  TR.N = N; TR.pts = pts;
  TR.L = curve.getLength();
  TR.ds = TR.L / N;
  TR.tan = []; TR.right = []; TR.ang = [];
  for (let i = 0; i < N; i++) {
    const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N];
    const t = new THREE.Vector3().subVectors(b, a).setY(0).normalize();
    TR.tan.push(t); TR.right.push(new THREE.Vector3(-t.z, 0, t.x)); TR.ang.push(Math.atan2(t.x, t.z));
  }
  // curvature (smoothed)
  const k = new Float32Array(N);
  for (let i = 0; i < N; i++) { k[i] = Math.abs(angDiff(TR.ang[(i - 6 + N) % N], TR.ang[(i + 6) % N])) / (12 * TR.ds); }
  const ks = new Float32Array(N);
  for (let i = 0; i < N; i++) { let m = 0; for (let j = -8; j <= 8; j++) m = Math.max(m, k[(i + j + N) % N]); ks[i] = m; }
  TR.curv = ks;
  // speed limit profile for bots
  const ALAT = 27, B = 21;
  const vl = new Float32Array(N);
  for (let i = 0; i < N; i++) vl[i] = Math.min(MAXV * 0.97, Math.sqrt(ALAT / Math.max(ks[i], 1e-4)));
  for (let r = 0; r < 3; r++) for (let i = N * 2 - 1; i >= 0; i--) { const a = i % N, b = (i + 1) % N; vl[a] = Math.min(vl[a], Math.sqrt(vl[b] * vl[b] + 2 * B * TR.ds)); }
  TR.vlim = vl;
})();
function trackInfo(x, z, hint) {
  const N = TR.N, pts = TR.pts;
  let best = -1, bd = 1e18;
  if (hint == null || hint < 0) { for (let i = 0; i < N; i += 3) { const dx = x - pts[i].x, dz = z - pts[i].z, d = dx * dx + dz * dz; if (d < bd) { bd = d; best = i; } } hint = best; bd = 1e18; }
  for (let j = -25; j <= 25; j++) {
    const i = (hint + j + N) % N, dx = x - pts[i].x, dz = z - pts[i].z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = i; }
  }
  const p = pts[best], r = TR.right[best], t = TR.tan[best];
  const dx = x - p.x, dz = z - p.z;
  return { idx: best, lat: dx * r.x + dz * r.z, along: dx * t.x + dz * t.z };
}
function gridPose(s, lat) {
  const N = TR.N; let f = ((s / TR.L) % 1 + 1) % 1 * N; const i = Math.floor(f) % N, fr = f - Math.floor(f), j = (i + 1) % N;
  const x = lerp(TR.pts[i].x, TR.pts[j].x, fr), z = lerp(TR.pts[i].z, TR.pts[j].z, fr);
  const r = TR.right[i];
  return { x: x + r.x * lat, z: z + r.z * lat, h: TR.ang[i], idx: i };
}

// ribbons
function ribbon(latA, latB, y, vlen, mat, opt = {}) {
  const N = TR.N, pos = [], uv = [], nor = [], idx = [];
  let s = 0;
  for (let i = 0; i <= N; i++) {
    const k = i % N, p = TR.pts[k], r = TR.right[k];
    pos.push(p.x + r.x * latA, y, p.z + r.z * latA, p.x + r.x * latB, y, p.z + r.z * latB);
    nor.push(0, 1, 0, 0, 1, 0);
    uv.push(0, s / vlen, 1, s / vlen);
    s += TR.ds;
    if (i < N) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m); return m;
}
function wall(lat, h, vlen, mat) {
  const N = TR.N, pos = [], uv = [], nor = [], idx = [];
  let s = 0;
  for (let i = 0; i <= N; i++) {
    const k = i % N, p = TR.pts[k], r = TR.right[k];
    const x = p.x + r.x * lat, z = p.z + r.z * lat;
    pos.push(x, 0.12, z, x, 0.12 + h, z);
    const sd = Math.sign(lat); nor.push(-r.x * sd, 0, -r.z * sd, -r.x * sd, 0, -r.z * sd);
    uv.push(s / vlen, 0, s / vlen, 1); s += TR.ds;
    if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m;
}
(function buildWorld() {
  // ground
  const grass = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#2b3022'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const l = 12 + rnd() * 16, hh = 60 + rnd() * 30; g.fillStyle = `hsla(${hh},25%,${l}%,${0.2 + rnd() * 0.4})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 2 + rnd() * 5); }
  }, { repeat: [700, 700] });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000), new THREE.MeshStandardMaterial({ map: grass, roughness: 1, color: 0xb8c0b0 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.04; ground.receiveShadow = true; scene.add(ground);
  // darker runoff strip
  const run = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#3a3226'; g.fillRect(0, 0, w, h); for (let i = 0; i < 5000; i++) { g.fillStyle = `hsla(${60 + rnd() * 30},30%,${35 + rnd() * 20}%,0.5)`; g.fillRect(rnd() * w, rnd() * h, 2, 2 + rnd() * 3); } }, {});
  ribbon(-(HALF_W + CURB_W + RUNOFF), HALF_W + CURB_W + RUNOFF, 0.0, 16, new THREE.MeshStandardMaterial({ map: run, roughness: 1, side: THREE.DoubleSide }));
  // asphalt
  const VL = 26;
  const asph = canvasTex(512, 1024, (g, w, h) => {
    g.fillStyle = '#252328'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 90000, 70, 70);
    // darker racing groove
    const grd = g.createLinearGradient(0, 0, w, 0);
    grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(0.28, 'rgba(0,0,0,0)'); grd.addColorStop(0.36, 'rgba(0,0,0,.22)'); grd.addColorStop(0.44, 'rgba(0,0,0,0)');
    grd.addColorStop(0.56, 'rgba(0,0,0,0)'); grd.addColorStop(0.64, 'rgba(0,0,0,.22)'); grd.addColorStop(0.72, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    // patches
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${rnd() < .5 ? 0 : 255},${rnd() < .5 ? 0 : 255},${rnd() < .5 ? 0 : 255},0.025)`; g.fillRect(rnd() * w, rnd() * h, 40 + rnd() * 200, 40 + rnd() * 200); }
    // edge lines
    g.fillStyle = '#b9b2a2'; g.fillRect(w * 0.025, 0, 7, h); g.fillRect(w * 0.975 - 7, 0, 7, h);
    for (let i = 0; i < 26; i++) { const x = rnd() * w, y = rnd() * h, r = 6 + rnd() * 30; g.fillStyle = `rgba(${90 + rnd() * 40},5,8,${0.35 + rnd() * 0.4})`; g.beginPath(); g.ellipse(x, y, r, r * (0.5 + rnd()), rnd() * 3, 0, TAU); g.fill(); for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(x + (rnd() - .5) * r * 3, y + (rnd() - .5) * r * 3, 1 + rnd() * 3, 0, TAU); g.fill(); } }
    // cracks
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1;
    for (let i = 0; i < 12; i++) { g.beginPath(); let x = rnd() * w, y = rnd() * h; g.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (rnd() - .5) * 30; y += rnd() * 30; g.lineTo(x, y); } g.stroke(); }
  });
  ribbon(-HALF_W, HALF_W, 0.03, VL, new THREE.MeshStandardMaterial({ map: asph, roughness: 0.88, metalness: 0.0, side: THREE.DoubleSide }));
  // curbs
  const curbTex = canvasTex(64, 128, (g, w, h) => { g.fillStyle = '#7a0d12'; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#c9c3b0'; g.fillRect(0, h / 2, w, h / 2); speckle(g, w, h, 600, 128, 60); });
  const curbMat = new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.7, side: THREE.DoubleSide });
  ribbon(HALF_W, HALF_W + CURB_W, 0.045, 2.4, curbMat);
  ribbon(-HALF_W - CURB_W, -HALF_W, 0.045, 2.4, curbMat);
  // barriers
  const armco = canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = '#4a3b38'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 8) { g.fillStyle = y % 16 ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.25)'; g.fillRect(0, y, w, 4); }
    g.fillStyle = '#5b6068'; g.fillRect(0, 0, 8, h); g.fillRect(w - 1, 0, 1, h);
    speckle(g, w, h, 800, 150, 80);
  });
  const armMat = new THREE.MeshStandardMaterial({ map: armco, metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide });
  wall(BARRIER, 0.85, 8, armMat); wall(-BARRIER, 0.85, 8, armMat);
  // tyre/ad boards alternating colours behind barrier
  const adTex = canvasTex(512, 64, (g, w, h) => {
    const cols = ['#3a0b10', '#1d1a2a', '#2b2b2b', '#4a1a0a'], txt = ['TURN BACK', 'NO EXIT', 'REPENT', 'THEY WATCH'];
    for (let i = 0; i < 4; i++) { g.fillStyle = cols[i]; g.fillRect(i * 128, 0, 128, h); g.fillStyle = '#b8a890'; g.font = 'bold italic 22px Georgia'; g.textAlign = 'center'; g.fillText(txt[i], i * 128 + 64, 40); }
  });
  const adMat = new THREE.MeshStandardMaterial({ map: adTex, roughness: 0.6, side: THREE.DoubleSide });
  wall(BARRIER + 0.7, 1.3, 30, adMat); wall(-BARRIER - 0.7, 1.3, 30, adMat);

  // start line
  const chk = canvasTex(128, 32, (g, w, h) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#fff'; g.fillRect(x * 8, y * 8, 8, 8); } });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2, 2.2), new THREE.MeshStandardMaterial({ map: chk, roughness: 0.8 }));
  const p0 = gridPose(0, 0);
  line.rotation.x = -Math.PI / 2; line.rotation.z = -p0.h + Math.PI / 2 * 0; line.position.set(p0.x, 0.06, p0.z);
  line.rotation.set(-Math.PI / 2, 0, 0); line.rotation.order = 'YXZ'; line.rotation.y = p0.h; line.rotation.x = -Math.PI / 2;
  scene.add(line);
  // grid boxes
  const boxMat = new THREE.MeshBasicMaterial({ color: 0xeeeeee });
  for (let i = 0; i < 4; i++) {
    const pp = gridPose(-8 - Math.floor(i / 2) * 9, (i % 2 ? 1 : -1) * 3.2);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.12), boxMat);
    m.rotation.order = 'YXZ'; m.rotation.x = -Math.PI / 2; m.rotation.y = pp.h; m.position.set(pp.x, 0.055, pp.z); scene.add(m);
  }
  // gantry
  const gan = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x1c1a1e, metalness: 0.4, roughness: 0.6 });
  const pw = HALF_W + CURB_W + 2;
  for (const sd of [-1, 1]) { const m = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9, 1.2), steel); m.position.set(sd * pw, 4.5, 0); m.castShadow = true; gan.add(m); }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(pw * 2 + 1.2, 2.6, 1.4), steel); beam.position.y = 9; beam.castShadow = true; gan.add(beam);
  const banner = canvasTex(1024, 128, (g, w, h) => {
    g.fillStyle = '#0d0f14'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < 64; x++) for (let y = 0; y < 3; y++) { g.fillStyle = (x + y) % 2 ? '#fff' : '#111'; if (x < 6 || x > 57) g.fillRect(x * 16, y * 43, 16, 43); }
    g.fillStyle = '#c4161f'; g.font = 'bold italic 80px Georgia'; g.textAlign = 'center'; g.fillText('DREAD RUSH', w / 2, 92);
  });
  const bm = new THREE.MeshStandardMaterial({ map: banner, emissive: 0xffffff, emissiveMap: banner, emissiveIntensity: 0.25, roughness: 0.6 });
  for (const sz of [-0.72, 0.72]) { const b = new THREE.Mesh(new THREE.PlaneGeometry(pw * 2, 2.2), bm); b.position.set(0, 9, sz); if (sz < 0) b.rotation.y = Math.PI; gan.add(b); }
  gan.position.set(p0.x, 0, p0.z); gan.rotation.y = p0.h; scene.add(gan);

  // grandstand
  function grandstand(s, side) {
    const pp = gridPose(s, side * (BARRIER + 10));
    const grp = new THREE.Group();
    const crowd = canvasTex(512, 128, (g, w, h) => {
      g.fillStyle = '#0d0b10'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 500; i++) { const x = rnd() * w, y = rnd() * h; g.fillStyle = '#17131c'; g.fillRect(x - 3, y - 2, 8, 12); g.fillStyle = rnd() < .5 ? '#ff2a1a' : '#ffc23a'; g.fillRect(x - 1, y, 1.6, 1.6); g.fillRect(x + 2, y, 1.6, 1.6); }
    });
    const stepsMat = new THREE.MeshStandardMaterial({ color: 0x3a3836, roughness: 0.9 });
    for (let r = 0; r < 6; r++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(70, 1.2, 2.2), stepsMat); st.position.set(0, 0.6 + r * 1.2, side * (r * 2.2)); st.receiveShadow = true; st.castShadow = true; grp.add(st);
      const cr = new THREE.Mesh(new THREE.PlaneGeometry(70, 1.1), new THREE.MeshStandardMaterial({ map: crowd, roughness: 0.9 }));
      cr.position.set(0, 1.9 + r * 1.2, side * (r * 2.2) - side * 1.09); cr.rotation.y = side > 0 ? Math.PI : 0; grp.add(cr);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(72, 0.4, 16), new THREE.MeshStandardMaterial({ color: 0x2a2224, roughness: 0.7, metalness: 0.1 })); roof.position.set(0, 11, side * 6); roof.castShadow = true; grp.add(roof);
    for (const x of [-34, 0, 34]) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.6, 11, 0.6), steel); c.position.set(x, 5.5, side * 0.5); grp.add(c); }
    grp.position.set(pp.x, 0, pp.z); grp.rotation.y = pp.h + Math.PI / 2; grp.rotation.y = pp.h + Math.PI / 2; scene.add(grp);
  }
  grandstand(40, 1); grandstand(-60, -1);

  // trees
  const N = TR.N;
  function farFromTrack(x, z, minD) { for (let i = 0; i < N; i += 4) { const dx = x - TR.pts[i].x, dz = z - TR.pts[i].z; if (dx * dx + dz * dz < minD * minD) return false; } return true; }
  const items = [];
  const R = mulberry(99);
  while (items.length < (isTouch ? 380 : 700)) {
    const x = (R() - 0.5) * 1800 + 60, z = (R() - 0.5) * 1700 - 250;
    if (!farFromTrack(x, z, BARRIER + 14)) continue;
    items.push({ x, z, s: 0.7 + R() * 0.9, pine: R() < 0.6, c: R() });
  }
  const dummy = new THREE.Object3D();
  const deadMat = new THREE.MeshToonMaterial({ color: 0x241a1c });
  const nT = items.length;
  const trunkG = new THREE.CylinderGeometry(0.25, 0.7, 9, 6); trunkG.translate(0, 4.5, 0);
  const brG = new THREE.CylinderGeometry(0.05, 0.28, 5, 5); brG.translate(0, 2.5, 0);
  const trunkI = new THREE.InstancedMesh(trunkG, deadMat, nT);
  const brI = [0, 1, 2, 3].map(() => new THREE.InstancedMesh(brG, deadMat, nT));
  const M = new THREE.Matrix4(), B = new THREE.Matrix4(), E = new THREE.Euler();
  items.forEach((t, i) => {
    const ry = R() * 6, sc = t.s * 1.2;
    dummy.position.set(t.x, 0, t.z); dummy.rotation.set((R() - .5) * 0.15, ry, (R() - .5) * 0.15); dummy.scale.set(sc, sc * (0.8 + R() * 0.6), sc); dummy.updateMatrix(); M.copy(dummy.matrix); trunkI.setMatrixAt(i, M);
    for (let k = 0; k < 4; k++) {
      const hy = 3 + k * 1.6 + R();
      E.set((0.6 + R() * 0.7) * (k % 2 ? 1 : -1), k * 1.7 + R(), (R() - .5) * 0.8);
      B.makeRotationFromEuler(E); B.setPosition(0, hy, 0); B.scale(new THREE.Vector3(0.8 - k * 0.12, 0.8 - k * 0.12, 0.8 - k * 0.12));
      brI[k].setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(M, B));
    }
  });
  for (const m of [trunkI, ...brI]) { m.castShadow = false; m.frustumCulled = false; scene.add(m); }
  // gravestones along the track
  const stones = isTouch ? 160 : 320;
  const gsG = new THREE.BoxGeometry(1.5, 2.2, 0.45); gsG.translate(0, 1.1, 0);
  const gsI = new THREE.InstancedMesh(gsG, new THREE.MeshToonMaterial({ color: 0x6c6a66 }), stones);
  const gR = mulberry(31);
  for (let i = 0; i < stones; i++) {
    const idx = Math.floor(gR() * TR.N), sd = gR() < 0.5 ? -1 : 1, off = BARRIER + 3 + gR() * 14;
    const p = TR.pts[idx], rt = TR.right[idx];
    dummy.position.set(p.x + rt.x * sd * off, 0, p.z + rt.z * sd * off); dummy.rotation.set((gR() - .5) * 0.3, TR.ang[idx] + (gR() - .5) * 0.8, (gR() - .5) * 0.35);
    const k = 0.7 + gR() * 0.9; dummy.scale.set(k, k * (0.8 + gR() * 0.6), k); dummy.updateMatrix(); gsI.setMatrixAt(i, dummy.matrix);
  }
  gsI.frustumCulled = false; scene.add(gsI);
  // lantern posts with glowing orbs (no real lights, emissive only)
  const lanN = 70;
  const postG = new THREE.CylinderGeometry(0.1, 0.14, 4.2, 5); postG.translate(0, 2.1, 0);
  const postI = new THREE.InstancedMesh(postG, deadMat, lanN);
  const orbI = new THREE.InstancedMesh(new THREE.SphereGeometry(0.45, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff7a2a, fog: false }), lanN);
  for (let i = 0; i < lanN; i++) {
    const idx = Math.floor(i / lanN * TR.N), sd = i % 2 ? -1 : 1, off = BARRIER + 2.2;
    const p = TR.pts[idx], rt = TR.right[idx];
    dummy.position.set(p.x + rt.x * sd * off, 0, p.z + rt.z * sd * off); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); postI.setMatrixAt(i, dummy.matrix);
    dummy.position.y = 4.3; dummy.updateMatrix(); orbI.setMatrixAt(i, dummy.matrix);
  }
  postI.frustumCulled = false; orbI.frustumCulled = false; scene.add(postI); scene.add(orbI);
  window.__orbs = orbI;

  // mountains
  const mR = mulberry(5);
  for (let i = 0; i < 46; i++) {
    const a = i / 46 * TAU + mR() * 0.1, d = 2000 + mR() * 500, h = 220 + mR() * 520, w = 380 + mR() * 520;
    const geo = new THREE.ConeGeometry(w, h, 7 + Math.floor(mR() * 4), 3);
    const p = geo.attributes.position;
    for (let k = 0; k < p.count; k++) { if (p.getY(k) < h / 2 - 1) { p.setX(k, p.getX(k) + (mR() - .5) * 70); p.setZ(k, p.getZ(k) + (mR() - .5) * 70); p.setY(k, p.getY(k) + (mR() - .5) * 40); } }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(0.75, 0.15, 0.07 + mR() * 0.05), roughness: 1, flatShading: true }));
    m.position.set(100 + Math.cos(a) * d, h / 2 - 20, -300 + Math.sin(a) * d); scene.add(m);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(w * 0.3, h * 0.3, 7), new THREE.MeshStandardMaterial({ color: 0x2a2530, roughness: 1, flatShading: true }));
    cap.position.set(m.position.x, m.position.y + h * 0.35, m.position.z); scene.add(cap);
  }
  // clouds
  const cloudTex = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  const cR = mulberry(7);
  for (let i = 0; i < 40; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.5, fog: false, depthWrite: false, color: 0x4a2a38 }));
    const a = cR() * TAU, d = 800 + cR() * 2400; sp.position.set(Math.cos(a) * d, 500 + cR() * 500, Math.sin(a) * d - 300);
    sp.scale.set(500 + cR() * 600, 120 + cR() * 100, 1); scene.add(sp);
  }
  // roadside ad billboards
  const bbTex = canvasTex(512, 256, (g, w, h) => { g.fillStyle = '#1a0c10'; g.fillRect(0, 0, w, h); g.fillStyle = '#7a0d12'; g.fillRect(0, h - 40, w, 40); g.fillStyle = '#d8cdb8'; g.font = 'bold italic 80px Georgia'; g.textAlign = 'center'; g.fillText('ABANDON', w / 2, 120); g.font = 'bold 36px Arial'; g.fillStyle = '#0b3d91'; g.fillText('FASTER EVERY LAP', w / 2, h - 10); });
  for (const [s, sd] of [[500, 1], [1300, -1], [1900, 1], [2600, -1]]) {
    const pp = gridPose(s, sd * (BARRIER + 8));
    const g = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(14, 7, 0.4), new THREE.MeshStandardMaterial({ map: bbTex, roughness: 0.6 })); board.position.y = 8; board.castShadow = true; g.add(board);
    for (const x of [-5, 5]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 5, 0.5), steel); l.position.set(x, 2.5, 0); g.add(l); }
    g.position.set(pp.x, 0, pp.z); g.rotation.y = pp.h - sd * 0.35 + (sd > 0 ? Math.PI : 0) + Math.PI / 2 * 0; scene.add(g);
  }
})();

// ---------- car model ----------
const TOON_GRAD = (() => { const d = new Uint8Array([60, 60, 60, 255, 140, 140, 140, 255, 255, 255, 255, 255]); const t = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
const OUTLINE_MAT = new THREE.MeshBasicMaterial({ color: 0x050305, side: THREE.BackSide });
function outline(mesh, k = 1.07) { const o = new THREE.Mesh(mesh.geometry, OUTLINE_MAT); o.scale.setScalar(k); mesh.add(o); return mesh; }
function makeCarProc(colorHex, name) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const col = new THREE.Color(colorHex);
  let pi = PALETTE.findIndex(p => new THREE.Color(p).getHex() === col.getHex()); if (pi < 0) pi = 0;
  const T = c => new THREE.MeshToonMaterial({ color: c, gradientMap: TOON_GRAD });
  const paint = T(col), dark = T(0x151217), bone = T(0xd8d2bc), blood = T(0x7a0c10);
  const eyeGlow = new THREE.MeshBasicMaterial({ color: [0xff2a1a, 0xffcc22, 0x66ff55, 0xff6a1a, 0xaa66ff, 0x44ddff, 0xff2a1a, 0xffee66][pi] });
  const add = (m, par = body) => { par.add(m); return m; };
  const mesh = (g, m, x, y, z, o = true) => { const me = new THREE.Mesh(g, m); me.position.set(x, y, z); me.castShadow = true; if (o) outline(me); return me; };
  // chunky lower body
  const lb = add(mesh(new THREE.BoxGeometry(1.9, 0.75, 4.1, 1, 1, 1), paint, 0, 0.78, 0)); lb.scale.set(1, 1, 1);
  const hood = add(mesh(new THREE.BoxGeometry(1.8, 0.5, 1.5), paint, 0, 0.97, 1.35));
  hood.rotation.x = 0.12;
  const tailb = add(mesh(new THREE.BoxGeometry(1.8, 0.55, 1.1), paint, 0, 1.0, -1.7));
  // cabin / head
  const cab = add(mesh(new THREE.BoxGeometry(1.55, 0.78, 1.7), paint, 0, 1.52, -0.05));
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.5, 1.58), T(0x0a0810)); glass.position.set(0, 1.55, -0.02); body.add(glass);
  // glowing eyes on the windscreen (angry, slanted)
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), eyeGlow); eye.scale.set(1, 0.8, 0.4); eye.position.set(sx * 0.42, 1.62, 0.82); body.add(eye);
    const pup = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.05), dark); pup.position.set(sx * 0.42, 1.62, 0.9); body.add(pup);
    const brow = mesh(new THREE.BoxGeometry(0.56, 0.12, 0.12), dark, sx * 0.42, 1.88, 0.86, false); brow.rotation.z = sx * -0.45; body.add(brow);
  }
  // mouth + fangs on the nose
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.3, 0.14), T(0x050205)); mouth.position.set(0, 0.62, 2.1); body.add(mouth);
  const fg = new THREE.ConeGeometry(0.075, 0.3, 5); fg.rotateX(Math.PI);
  for (let i = 0; i < 7; i++) { const f = new THREE.Mesh(fg, bone); f.position.set(-0.62 + i * 0.207, 0.58, 2.2); f.scale.y = i % 2 ? 0.8 : 1.15; body.add(f); }
  for (let i = 0; i < 6; i++) { const f = new THREE.Mesh(fg, bone); f.rotation.x = Math.PI; f.position.set(-0.52 + i * 0.207, 0.7, 2.2); f.scale.y = 0.6; body.add(f); }
  for (const x of [-0.3, 0.25]) { const d = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.35 + Math.abs(x) * 0.5, 0.05), blood); d.position.set(x, 0.38, 2.22); body.add(d); }
  // blood splashes on the hood / sides
  for (const [x, y, z, sx, sz] of [[-0.4, 1.23, 1.5, 0.5, 0.35], [0.5, 1.22, 1.0, 0.3, 0.45], [0.96, 0.85, 0.2, 0.05, 0.6], [-0.96, 0.9, -0.8, 0.05, 0.5]]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(Math.max(sx, 0.05), 0.02 + (sx < 0.1 ? sz : 0), sx < 0.1 ? sz : sz), blood); sp.position.set(x, y, z); body.add(sp); }
  // tail lights (brake glow)
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff1010, emissiveIntensity: 1.0 });
  for (const sx of [-1, 1]) { const tl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.1), tailMat); tl.position.set(sx * 0.6, 1.06, -2.26); body.add(tl); }
  // accessory per character
  const kind = pi % 6;
  if (kind === 0) for (const sx of [-1, 1]) { const h = mesh(new THREE.ConeGeometry(0.17, 0.9, 6), bone, sx * 0.6, 2.2, 0.1); h.rotation.z = -sx * 0.35; body.add(h); }
  else if (kind === 1) for (let i = 0; i < 5; i++) { const sp = mesh(new THREE.ConeGeometry(0.16, 0.55 - i * 0.04, 5), bone, 0, 2.05, 0.5 - i * 0.55); body.add(sp); }
  else if (kind === 2) { const st = mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 5), dark, 0, 2.5, 0.5, false); st.rotation.x = -0.5; body.add(st); const orb = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), eyeGlow); orb.position.set(0, 3.0, 1.0); body.add(orb); }
  else if (kind === 3) { const sk = mesh(new THREE.SphereGeometry(0.33, 10, 8), bone, 0, 2.2, -0.2); body.add(sk); for (const sx of [-1, 1]) { const ey = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), dark); ey.position.set(sx * 0.12, 2.22, 0.07); body.add(ey); } const jw = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.2), bone); jw.position.set(0, 2.0, 0.0); body.add(jw); }
  else if (kind === 4) for (const sx of [-1, 1]) { const ear = mesh(new THREE.ConeGeometry(0.28, 0.8, 4), paint, sx * 0.62, 2.12, -0.3); ear.rotation.z = -sx * 0.25; body.add(ear); }
  else for (let i = 0; i < 5; i++) { const sp = mesh(new THREE.ConeGeometry(0.12, 0.5, 4), bone, -0.5 + i * 0.25, 2.0, 0.2); sp.rotation.x = 0; body.add(sp); }
  // rear spoiler as "spine"
  const sp = mesh(new THREE.BoxGeometry(1.7, 0.1, 0.4), dark, 0, 1.55, -2.1); body.add(sp);
  // wheels: chunky with studs
  const tireMat = T(0x0b090c), rimMat = new THREE.MeshToonMaterial({ color: 0x8a8478, gradientMap: TOON_GRAD });
  const wheels = [];
  const tg = new THREE.CylinderGeometry(0.5, 0.5, 0.46, 14); tg.rotateZ(Math.PI / 2);
  const rg = new THREE.CylinderGeometry(0.28, 0.28, 0.5, 8); rg.rotateZ(Math.PI / 2);
  const stud = new THREE.ConeGeometry(0.06, 0.2, 4);
  for (const [x, z, front] of [[-0.98, 1.38, 1], [0.98, 1.38, 1], [-0.98, -1.32, 0], [0.98, -1.32, 0]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, 0.5, z);
    const spin = new THREE.Group(); pivot.add(spin);
    const t = new THREE.Mesh(tg, tireMat); t.castShadow = true; outline(t, 1.08); spin.add(t);
    spin.add(new THREE.Mesh(rg, rimMat));
    for (let k = 0; k < 6; k++) { const st = new THREE.Mesh(stud, bone); const an = k / 6 * TAU; st.position.set(Math.sign(x) * 0.26, Math.cos(an) * 0.52, Math.sin(an) * 0.52); st.rotation.x = an - Math.PI / 2 + Math.PI; st.rotation.x = -an; st.rotation.z = -Math.sign(x) * Math.PI / 2 * 0; spin.add(st); }
    root.add(pivot); wheels.push({ pivot, spin, front });
  }
  const tag = makeTag(name); if (tag) { tag.position.y = 3.4; root.add(tag); }
  root.userData = { body, wheels, tailMat, tag };
  return root;
}
function makeTag(name) {
  if (!name) return null;
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.roundRect(8, 8, 240, 48, 14); g.fill();
  g.fillStyle = '#fff'; g.font = 'bold 30px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 128, 34);
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, depthWrite: false, fog: false }));
  tag.scale.set(3, 0.75, 1); tag.position.y = 2.4; return tag;
}
// ---------- realistic car model (Ferrari 458, CC-BY, three.js examples) ----------
let CAR_TPL = null, CAR_S = 1;
function loadCarModel() {
  if (!window.GLTFLoader || !window.DRACOLoader) { window.__carerr = 'no loader'; return; }
  try {
    const d = new DRACOLoader(); d.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/gltf/');
    const l = new GLTFLoader(); l.setDRACOLoader(d);
    l.load('https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/models/gltf/ferrari.glb', g => {
      try {
        const tpl = g.scene;
        tpl.traverse(o => {
          if (o.isMesh) { o.castShadow = true; const m = o.material; if (m && m.name === 'Glass_Gray') { o.material = new THREE.MeshPhysicalMaterial({ color: 0x0d141c, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.42, depthWrite: false, envMapIntensity: 1.6 }); o.castShadow = false; } else if (m && /Projector_Glass|Taillight/.test(m.name)) { m.envMapIntensity = 1.4; } else if (m && /metal_chrome|metal_gray/.test(m.name)) { m.envMapIntensity = 1.5; } }
        });
        const bb = new THREE.Box3().setFromObject(tpl); CAR_S = 4.4 / (bb.max.z - bb.min.z);
        CAR_TPL = tpl; refreshCars();
      } catch (e) { window.__carerr = String(e); CAR_TPL = null; }
    }, undefined, e => { window.__carerr = String(e && e.message || e); });
  } catch (e) { window.__carerr = String(e); }
}
function makeFerrari(colorHex, name) {
  const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const m = CAR_TPL.clone(true);
  const paint = new THREE.MeshPhysicalMaterial({ color: colorHex, metalness: 0.75, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.1 });
  let tailMat = null;
  m.traverse(o => { if (o.isMesh && o.material) { const n = o.material.name; if (n === 'Body_Color') o.material = paint; else if (n === 'Taillight_Glass') { if (!tailMat) { tailMat = o.material.clone(); tailMat.emissive = new THREE.Color(0xff1010); tailMat.emissiveIntensity = 0.9; } o.material = tailMat; } } });
  if (!tailMat) tailMat = new THREE.MeshBasicMaterial();
  const wheels = [];
  for (const [nm, front] of [['wheel_fl', 1], ['wheel_fr', 1], ['wheel_rl', 0], ['wheel_rr', 0]]) {
    const node = m.getObjectByName(nm); if (!node) continue;
    const p = node.position.clone(); node.parent.remove(node);
    node.position.set(0, 0, 0); node.quaternion.identity();
    const pivot = new THREE.Group(); pivot.position.set(-p.x * CAR_S, p.y * CAR_S, -p.z * CAR_S); pivot.scale.setScalar(CAR_S);
    const spin = new THREE.Group(); const flip = new THREE.Group(); flip.rotation.y = Math.PI;
    flip.add(node); spin.add(flip); pivot.add(spin); root.add(pivot); wheels.push({ pivot, spin, front });
  }
  const flipB = new THREE.Group(); flipB.rotation.y = Math.PI; flipB.scale.setScalar(CAR_S); flipB.add(m); body.add(flipB);
  const tag = makeTag(name); if (tag) root.add(tag);
  root.userData = { body, wheels, tailMat, tag };
  return root;
}
function makeCar(colorHex, name) { return makeCarProc(colorHex, name); }
function refreshCars() {
  for (const r of racers) {
    const old = r.mesh; scene.remove(old);
    r.mesh = makeCar(new THREE.Color(r.color), (r.remote || r.bot) ? r.name : null);
    r.mesh.position.copy(old.position); r.mesh.rotation.copy(old.rotation); scene.add(r.mesh);
  }
}
// ---------- racers ----------
const racers = [];
let localRacer = null;
function newRacer(o) {
  const r = Object.assign({ id: 0, name: 'Driver', color: PALETTE[0], x: 0, z: 0, h: 0, vx: 0, vz: 0, steer: 0, idx: -1, lat: 0, total: -8, lap: 0, lapStart: 0, best: 0,
    finished: false, time: 0, local: false, bot: false, remote: false, impact: 0, slip: 0, spin: 0, brake: false, thr: 0, laneOff: 0, skill: 1, tx: 0, tz: 0, th: 0, tvx: 0, tvz: 0, tpr: -8, tst: 0, last: 0, roll: 0, pitch: 0, vF: 0, accF: 0, stuck: 0 }, o);
  r.mesh = makeCar(new THREE.Color(r.color), (r.remote || r.bot) ? r.name : null);
  scene.add(r.mesh);
  racers.push(r); return r;
}
function clearRacers() { for (const r of racers) scene.remove(r.mesh); racers.length = 0; localRacer = null; }
function placeOnGrid(r, slot) {
  const s = -8 - Math.floor(slot / 2) * 9, lat = (slot % 2 ? 1 : -1) * 3.2;
  const p = gridPose(s, lat);
  Object.assign(r, { x: p.x, z: p.z, h: p.h, vx: 0, vz: 0, steer: 0, idx: p.idx, total: s, lap: 0, lapStart: 0, best: 0, finished: false, time: 0, impact: 0, tx: p.x, tz: p.z, th: p.h, tvx: 0, tvz: 0, tpr: s, slip: 0, vF: 0, stuck: 0 });
}

// ---------- physics ----------
function stepCar(c, inp, dt) {
  let sh = Math.sin(c.h), ch = Math.cos(c.h);
  let vF = c.vx * sh + c.vz * ch;
  const info = trackInfo(c.x, c.z, c.idx);
  c.idx = info.idx; c.lat = info.lat;
  const alat = Math.abs(info.lat);
  const off = alat > HALF_W + CURB_W + 0.4;
  // steering
  const tgt = inp.steer;
  const rate = Math.abs(tgt) > Math.abs(c.steer) || Math.sign(tgt) !== Math.sign(c.steer) ? 5.5 : 8;
  c.steer += clamp(tgt - c.steer, -rate * dt, rate * dt);
  const sa = c.steer * 0.5 / (1 + Math.pow(Math.abs(vF) / 22, 2));
  let yaw = vF * sa / 2.7 * (inp.hb ? 1.5 : 1);
  yaw = clamp(yaw, -2.3, 2.3);
  const amax = (off ? 14 : GRIP_MAX) * (inp.hb ? 0.6 : 1);
  const lac = Math.abs(yaw * vF);
  if (lac > amax) yaw *= amax / lac;
  c.h -= yaw * dt;
  c.yaw = yaw;
  sh = Math.sin(c.h); ch = Math.cos(c.h);
  const rx = -ch, rz = sh;
  vF = c.vx * sh + c.vz * ch;
  let vL = c.vx * rx + c.vz * rz;
  // longitudinal
  const maxV = MAXV * (off ? 0.45 : 1);
  let a = 0;
  if (inp.thr > 0) { a += inp.thr * ACC * (1 - Math.pow(Math.max(vF, 0) / maxV, 2)); if (vF < -0.5) a += 25; if (off && vF > maxV) a -= 12; }
  if (inp.brk > 0) { if (vF > 0.8) a -= inp.brk * 34; else a -= inp.brk * 11; }
  if (inp.thr <= 0 && inp.brk <= 0) a -= Math.sign(vF) * Math.min(3.0, Math.abs(vF) / dt);
  if (off) a -= Math.sign(vF) * (7 + Math.abs(vF) * 0.22);
  a -= Math.sign(vF) * 0.00045 * vF * vF; // drag
  a -= Math.sign(vF) * Math.abs(yaw) * Math.abs(vF) * 0.035; // cornering scrub
  const prevVF = vF;
  vF += a * dt;
  if (vF < -13) vF = -13;
  if (inp.thr <= 0 && inp.brk <= 0 && Math.sign(prevVF) !== Math.sign(vF) && Math.abs(prevVF) < 1) vF = 0;
  c.accF = a;
  // lateral grip
  const grip = (off ? 3.2 : 9.5) * (inp.hb ? 0.3 : 1);
  vL *= Math.exp(-grip * dt);
  c.slip = Math.abs(vL);
  c.vx = sh * vF + rx * vL; c.vz = ch * vF + rz * vL;
  c.x += c.vx * dt; c.z += c.vz * dt;
  c.vF = vF; c.thr = inp.thr; c.brake = inp.brk > 0 && vF > 0.5;
  // barrier
  const inf2 = trackInfo(c.x, c.z, c.idx);
  c.idx = inf2.idx; c.lat = inf2.lat;
  if (Math.abs(inf2.lat) > BARRIER - 1.0) {
    const sg = Math.sign(inf2.lat), r = TR.right[inf2.idx];
    const pen = Math.abs(inf2.lat) - (BARRIER - 1.0);
    c.x -= r.x * sg * pen; c.z -= r.z * sg * pen;
    const vn = (c.vx * r.x + c.vz * r.z) * sg;
    if (vn > 0) {
      c.vx -= r.x * sg * vn * 1.25; c.vz -= r.z * sg * vn * 1.25;
      const k = 1 - clamp(vn * 0.025, 0, 0.5); c.vx *= k; c.vz *= k;
      c.impact = Math.max(c.impact, vn);
      // nudge heading along wall
      const tdir = Math.atan2(c.vx, c.vz); if (Math.hypot(c.vx, c.vz) > 6) c.h += angDiff(c.h, tdir) * 0.35;
    }
  }
  // progress
  let ds = inf2.idx * TR.ds + inf2.along - ((c.sPrev == null) ? (inf2.idx * TR.ds + inf2.along) : c.sPrev);
  const S = inf2.idx * TR.ds + inf2.along;
  if (c.sPrev == null) { ds = 0; }
  if (ds > TR.L / 2) ds -= TR.L; if (ds < -TR.L / 2) ds += TR.L;
  c.sPrev = S; c.total += ds;
  c.spin += vF / 0.37 * dt;
}
function botInput(c) {
  const N = TR.N, ds = TR.ds;
  const sp = Math.hypot(c.vx, c.vz);
  const look = Math.max(4, Math.round((9 + sp * 0.5) / ds));
  const ti = (c.idx + look) % N;
  const tr = TR.right[ti];
  const tx = TR.pts[ti].x + tr.x * c.laneOff, tz = TR.pts[ti].z + tr.z * c.laneOff;
  const desired = Math.atan2(tx - c.x, tz - c.z);
  const dh = angDiff(c.h, desired);
  const steer = clamp(-dh * 2.6, -1, 1);
  const la = Math.round((6 + sp * 0.35) / ds);
  const tv = TR.vlim[(c.idx + la) % N] * c.skill;
  const thr = sp < tv ? 1 : 0, brk = sp > tv + 2.5 ? clamp((sp - tv) / 8, 0.3, 1) : 0;
  return { steer, thr: brk ? 0 : thr, brk, hb: false };
}

// ---------- input ----------
const keys = {};
const touch = { l: false, r: false, gas: false, brk: false };
window.addEventListener('keydown', e => { keys[e.code] = true; if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault(); if (e.code === 'KeyC') cycleCam(); if (e.code === 'KeyR') resetCar(); if (e.code === 'KeyM') toggleMute(); });
window.addEventListener('keyup', e => { keys[e.code] = false; });
function bindBtn(id, key) {
  const el = $(id);
  const on = e => { e.preventDefault(); touch[key] = true; el.classList.add('on'); try { el.setPointerCapture(e.pointerId); } catch (_) {} };
  const off = e => { e.preventDefault(); touch[key] = false; el.classList.remove('on'); };
  el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('lostpointercapture', off);
  el.addEventListener('contextmenu', e => e.preventDefault());
}
bindBtn('tGas', 'gas'); bindBtn('tBrake', 'brk');
// ---- steering wheel (drag to rotate, springs back) ----
touch.wheel = 0; touch.tilt = 0;
(function wheelInit() {
  const el = $('wheel'), rim = $('wheelRim'); if (!el) return;
  let pid = null, a0 = 0, rot0 = 0, rot = 0, spring = 0;
  const ang = e => { const r = el.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)); };
  const MAXR = 1.75; // radians of wheel turn for full lock (~100 deg)
  const apply = () => { rim.style.transform = `rotate(${rot}rad)`; touch.wheel = clamp(rot / MAXR, -1, 1); };
  el.addEventListener('pointerdown', e => { if (pid !== null) return; e.preventDefault(); pid = e.pointerId; a0 = ang(e); rot0 = rot; cancelAnimationFrame(spring); try { el.setPointerCapture(pid); } catch (_) {} });
  el.addEventListener('pointermove', e => { if (e.pointerId !== pid) return; e.preventDefault(); let d = ang(e) - a0; d = Math.atan2(Math.sin(d), Math.cos(d)); rot = clamp(rot0 + d, -MAXR * 1.15, MAXR * 1.15); apply(); });
  const up = e => { if (e.pointerId !== pid) return; pid = null; const t0 = performance.now(), r0 = rot; const step = t => { const k = Math.min(1, (t - t0) / 260); rot = r0 * (1 - k * k * (3 - 2 * k)); apply(); if (k < 1) spring = requestAnimationFrame(step); }; spring = requestAnimationFrame(step); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', e => e.preventDefault());
})();
// ---- optional tilt steering (phone held like a wheel) ----
(function tiltInit() {
  const btn = $('btnTilt'); if (!btn || !isTouch || !window.DeviceMotionEvent) return;
  btn.classList.remove('hidden'); let on = false;
  const hnd = e => { const g = e.accelerationIncludingGravity; if (!g) return; const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 90; const sgn = (ang === 270 || ang === -90) ? -1 : 1; touch.tilt = clamp(sgn * (g.y || 0) / 5.5, -1, 1); };
  btn.addEventListener('click', async () => {
    if (!on) {
      try { if (typeof DeviceMotionEvent.requestPermission === 'function') { const r = await DeviceMotionEvent.requestPermission(); if (r !== 'granted') { toast('Tilt permission denied', 1400); return; } } } catch (_) { return; }
      window.addEventListener('devicemotion', hnd); on = true; btn.style.opacity = 1; btn.style.background = 'rgba(196,22,31,.7)'; toast('Tilt steering on: hold the phone like a wheel', 1800);
    } else { window.removeEventListener('devicemotion', hnd); on = false; touch.tilt = 0; btn.style.background = ''; toast('Tilt steering off', 1000); }
  });
})();
function readInput() {
  const l = keys.ArrowLeft || keys.KeyA || touch.l, r = keys.ArrowRight || keys.KeyD || touch.r;
  const gas = keys.ArrowUp || keys.KeyW || touch.gas, brk = keys.ArrowDown || keys.KeyS || touch.brk;
  const an = Math.abs(touch.wheel) > 0.02 ? touch.wheel : touch.tilt; const dig = (r ? 1 : 0) - (l ? 1 : 0); const st = dig !== 0 ? dig : (Math.abs(an) < 0.06 ? 0 : Math.sign(an) * Math.pow((Math.abs(an) - 0.06) / 0.94, 1.15));
  return { steer: st, thr: gas ? 1 : 0, brk: brk ? 1 : 0, hb: !!keys.Space };
}
window.__input = null; // test hook override

// ---------- audio ----------
let ac = null, au = null, muted = false;
function initAudio() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    const master = ac.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ac.destination);
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 800; f.Q.value = 2;
    const g = ac.createGain(); g.gain.value = 0.0; f.connect(g); g.connect(master);
    const o1 = ac.createOscillator(); o1.type = 'sawtooth'; const o2 = ac.createOscillator(); o2.type = 'square';
    const g2 = ac.createGain(); g2.gain.value = 0.35; o1.connect(f); o2.connect(g2); g2.connect(f); o1.start(); o2.start();
    const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ns = ac.createBufferSource(); ns.buffer = buf; ns.loop = true;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.8;
    const ng = ac.createGain(); ng.gain.value = 0; ns.connect(bp); bp.connect(ng); ng.connect(master); ns.start();
    const wn = ac.createGain(); wn.gain.value = 0; const bp2 = ac.createBiquadFilter(); bp2.type = 'highpass'; bp2.frequency.value = 900; ns.connect(bp2); bp2.connect(wn); wn.connect(master);
    // dread ambience: sub drone + wind
    const dr = ac.createGain(); dr.gain.value = 0.07; dr.connect(master);
    for (const fq of [41, 43.3, 61.5]) { const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = fq; o.connect(dr); o.start(); }
    const wf = ac.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 380; const wg = ac.createGain(); wg.gain.value = 0.05; ns.connect(wf); wf.connect(wg); wg.connect(master);
    const lfo = ac.createOscillator(); lfo.frequency.value = 0.13; const lg = ac.createGain(); lg.gain.value = 0.04; lfo.connect(lg); lg.connect(wg.gain); lfo.start();
    au = { master, o1, o2, f, g, ng, wn };
  } catch (e) { ac = null; }
}
function beep(freq, dur, vol = 0.25) {
  if (!ac || muted) return;
  const o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; o.frequency.value = freq; g.gain.value = vol;
  o.connect(g); g.connect(ac.destination); const t = ac.currentTime; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.start(t); o.stop(t + dur + 0.02);
}
function thud(v) {
  if (!ac || muted) return;
  const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.value = 90;
  o.connect(g); g.connect(ac.destination); const t = ac.currentTime; g.gain.setValueAtTime(clamp(v / 30, 0.1, 0.6), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.frequency.exponentialRampToValueAtTime(40, t + 0.3); o.start(t); o.stop(t + 0.35);
}
const GEARS = [0, 16, 30, 44, 58, 80];
function updateAudio(c, running) {
  if (!au) return;
  const v = Math.abs(c.vF || 0);
  let gi = 1; while (gi < GEARS.length - 1 && v > GEARS[gi]) gi++;
  const ratio = clamp((v - GEARS[gi - 1]) / (GEARS[gi] - GEARS[gi - 1]), 0, 1);
  const rpm = 0.2 + 0.8 * ratio * (0.6 + 0.4 * (c.thr || 0)) + 0.1 * (c.thr || 0);
  const fr = 30 + rpm * 105;
  const t = ac.currentTime;
  au.o1.frequency.setTargetAtTime(fr, t, 0.05); au.o2.frequency.setTargetAtTime(fr * 1.5, t, 0.05);
  au.f.frequency.setTargetAtTime(350 + rpm * 1800, t, 0.05);
  au.g.gain.setTargetAtTime(running ? 0.10 + 0.10 * (c.thr || 0) : 0.05, t, 0.08);
  const skid = clamp((c.slip - 3) / 8, 0, 1) * (Math.abs(c.lat) < HALF_W + CURB_W ? 1 : 0.4);
  au.ng.gain.setTargetAtTime(skid * 0.18, t, 0.05);
  au.wn.gain.setTargetAtTime(clamp(v / 80, 0, 1) * 0.07, t, 0.1);
}
function toggleMute() { muted = !muted; if (au) au.master.gain.value = muted ? 0 : 0.5; $('btnMute').style.opacity = muted ? 0.45 : 1; }

// ---------- particles ----------
const puffTex = canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
const puffs = [];
for (let i = 0; i < 70; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0 })); s.visible = false; scene.add(s); puffs.push({ s, life: 0, max: 1, vy: 0, vx: 0, vz: 0, size: 1 }); }
let puffI = 0;
function spawnPuff(x, y, z, color, size, op, vx, vz) {
  const p = puffs[puffI++ % puffs.length]; p.s.visible = true; p.s.position.set(x, y, z); p.s.material.color.set(color); p.life = p.max = 0.8 + Math.random() * 0.6; p.size = size; p.op = op; p.vx = vx * 0.2 + (Math.random() - .5); p.vz = vz * 0.2 + (Math.random() - .5); p.vy = 0.8 + Math.random();
}
function updatePuffs(dt) {
  for (const p of puffs) { if (p.life <= 0) { p.s.visible = false; continue; } p.life -= dt; const k = 1 - p.life / p.max; p.s.position.x += p.vx * dt; p.s.position.z += p.vz * dt; p.s.position.y += p.vy * dt * (1 - k); p.s.scale.setScalar(p.size * (0.6 + k * 2.2)); p.s.material.opacity = p.op * (1 - k) * Math.min(1, k * 8); }
}
function emitFor(r, dt) {
  if (r.finished && r.local) { /* still fine */ }
  const off = Math.abs(r.lat) > HALF_W + CURB_W + 0.4, sp = Math.hypot(r.vx, r.vz);
  const slide = r.slip > 4.5 && sp > 8;
  if ((off && sp > 8) || slide) {
    r.puffT = (r.puffT || 0) - dt; if (r.puffT > 0) return; r.puffT = 0.035;
    const sh = Math.sin(r.h), ch = Math.cos(r.h);
    for (const sd of [-0.85, 0.85]) {
      const px = r.x - sh * 1.3 + (-ch) * sd, pz = r.z - ch * 1.3 + sh * sd;
      if (off) spawnPuff(px, 0.2, pz, 0x8a7a55, 1.6, 0.55, -r.vx, -r.vz); else spawnPuff(px, 0.25, pz, 0xeeeeee, 1.5, 0.45, -r.vx, -r.vz);
    }
  }
}

// ---------- camera ----------
let camMode = 0, camH = 0, camInit = false, shake = 0;
function cycleCam() { camMode = (camMode + 1) % 3; toast(['Chase cam', 'Close cam', 'Hood cam'][camMode], 900); }
function updateCamera(dt, r) {
  const sp = Math.hypot(r.vx, r.vz);
  let target = r.h;
  if (sp > 12) { const vd = Math.atan2(r.vx, r.vz); if (Math.abs(angDiff(r.h, vd)) < 1.2) target = r.h + angDiff(r.h, vd) * 0.35; }
  if (!camInit) { camH = target; camInit = true; }
  camH += angDiff(camH, target) * (1 - Math.exp(-(camMode === 2 ? 14 : 5) * dt));
  const sh = Math.sin(camH), ch = Math.cos(camH);
  const sf = clamp(sp / MAXV, 0, 1);
  let d, hgt, look, fov;
  if (camMode === 0) { d = 8.6 + sf * 1.8; hgt = 3.1 + sf * 0.3; look = 6; fov = 62 + sf * sf * 24; }
  else if (camMode === 1) { d = 6.0 + sf * 1.2; hgt = 1.9; look = 5; fov = 66 + sf * sf * 22; }
  else { d = -1.0; hgt = 1.12; look = 20; fov = 72 + sf * sf * 20; }
  shake = Math.max(0, shake - dt * 3);
  const sx = (Math.random() - .5) * (shake * 0.5 + sf * sf * 0.04), sy = (Math.random() - .5) * (shake * 0.4 + sf * sf * 0.03);
  camera.position.set(r.x - sh * d + sx, hgt + sy, r.z - ch * d);
  camera.lookAt(r.x + sh * look, camMode === 2 ? 0.95 : 1.1, r.z + ch * look);
  camera.fov += (fov - camera.fov) * (1 - Math.exp(-4 * dt)); camera.updateProjectionMatrix();
}
let orbit = 0;
function updateMenuCamera(dt) {
  orbit += dt * 0.18;
  const p = gridPose(-8, 0); const cx = p.x, cz = p.z;
  const R = 8;
  camera.position.set(cx + Math.cos(orbit) * R, 2.4 + Math.sin(orbit * 0.7) * 0.5, cz + Math.sin(orbit) * R);
  camera.lookAt(cx, 0.9, cz); camera.fov = 48; camera.updateProjectionMatrix();
}

// ---------- game state ----------
const G = { mode: 'load', laps: 3, t0: 0, cdStart: 0, role: 'none', myId: 0, players: [], settled: false, startAt: 0, lastCd: 4, finishedLocal: false, solo: true };
let net = { peer: null, conns: new Map(), hostConn: null, code: '' };
const prof = { name: localStorage.getItem('ar_name') || '', color: parseInt(localStorage.getItem('ar_color') || '0', 10) || 0 };
$('name').value = prof.name;
const sw = $('swatches');
PALETTE.forEach((c, i) => { const d = document.createElement('div'); d.className = 'sw' + (i === prof.color ? ' sel' : ''); d.style.background = c; d.onclick = () => { prof.color = i; localStorage.setItem('ar_color', i); [...sw.children].forEach((e, k) => e.classList.toggle('sel', k === i)); showcase(); }; sw.appendChild(d); });
function myName() { const n = ($('name').value || '').trim().slice(0, 12) || 'Driver'; localStorage.setItem('ar_name', n); return n; }
function show(id) { for (const s of ['menu', 'lobby', 'results', 'loading']) $(s).classList.toggle('hidden', s !== id); }
let toastT = 0;
function toast(t, ms = 1500) { const e = $('toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('show'), ms); }
function fmt(t) { if (!isFinite(t) || t <= 0) return '--'; const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); }

function showcase() {
  clearRacers();
  const r = newRacer({ local: true, name: myName(), color: PALETTE[prof.color] });
  placeOnGrid(r, 1); r.mesh.position.set(r.x, 0, r.z); r.mesh.rotation.y = r.h;
  G.mode = 'menu';
}

function startRace(playersList, laps) {
  // playersList: [{id,name,color}] ; local id = G.myId
  clearRacers();
  G.laps = laps; G.finishedLocal = false; camInit = false;
  const solo = G.role === 'none';
  G.solo = solo;
  if (solo) {
    const slots = [0, 1, 3];
    const me = newRacer({ id: 0, local: true, name: myName(), color: PALETTE[prof.color] });
    placeOnGrid(me, 2); localRacer = me;
    const used = [prof.color]; let bi = 0;
    for (const sl of [0, 1, 3]) {
      let ci = 0; while (used.includes(ci)) ci++; used.push(ci);
      const b = newRacer({ id: 10 + bi, bot: true, name: BOT_NAMES[bi], color: PALETTE[ci], skill: 0.86 + bi * 0.035 + Math.random() * 0.03, laneOff: (bi - 1) * 2.5 });
      placeOnGrid(b, sl); bi++;
    }
  } else {
    for (const p of playersList) {
      const isMe = p.id === G.myId;
      const r = newRacer({ id: p.id, name: p.name, color: PALETTE[p.color % PALETTE.length], local: isMe, remote: !isMe });
      placeOnGrid(r, p.id); if (isMe) localRacer = r;
    }
  }
  for (const r of racers) { r.mesh.position.set(r.x, 0, r.z); r.mesh.rotation.y = r.h; r.sPrev = null; }
  G.mode = 'countdown'; G.cdStart = performance.now(); G.lastCd = 4; G.t0 = 0;
  show(''); $('hud').classList.remove('hidden'); $('touch').classList.toggle('hidden', !isTouch);
  $('results').classList.add('hidden');
  $('countdown').textContent = '';
  resize();
  initAudio();
  try { if (isTouch && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {}); } catch (e) {}
}
function resetCar() {
  const r = localRacer; if (!r || G.mode !== 'race') return;
  const info = trackInfo(r.x, r.z, -1);
  const p = gridPose(info.idx * TR.ds, 0);
  r.x = p.x; r.z = p.z; r.h = p.h; r.vx = r.vz = 0; r.vF = 0; r.steer = 0; r.sPrev = null; r.idx = p.idx;
}
function backToMenu() {
  netClose(); G.role = 'none'; G.players = [];
  $('hud').classList.add('hidden'); $('rotate').classList.add('hidden'); $('results').classList.add('hidden');
  showcase(); show('menu');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

// ---------- networking ----------
const CODE_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PREFIX = 'apexrush-v1-';
const ICE = { config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' },
  { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' }, { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' }] } };
function netClose() { try { if (net.peer) net.peer.destroy(); } catch (e) {} net = { peer: null, conns: new Map(), hostConn: null, code: '' }; }
function sendAll(msg, exceptId) { for (const [id, c] of net.conns) if (id !== exceptId && c.open) { try { c.send(msg); } catch (e) {} } }
function randCode() { let s = ''; for (let i = 0; i < 4; i++) s += CODE_CH[Math.floor(Math.random() * CODE_CH.length)]; return s; }
function msgMenu(t) { $('menuMsg').textContent = t || ''; $('lobbyMsg').textContent = t || ''; }

function hostGame() {
  initAudio(); msgMenu('Creating room...');
  netClose(); G.role = 'host'; G.myId = 0;
  const me = { id: 0, name: myName(), color: prof.color, pref: prof.color };
  G.players = [me];
  let tries = 0;
  const attempt = () => {
    const code = randCode(); net.code = code;
    const peer = new Peer(PREFIX + code, ICE); net.peer = peer;
    peer.on('open', () => {
      $('roomCode').textContent = code;
      const url = location.origin + location.pathname + '?join=' + code;
      $('shareLink').value = url;
      $('hostOnly').classList.remove('hidden'); $('hostCtl').classList.remove('hidden'); $('clientWait').classList.add('hidden');
      renderLobby(); show('lobby'); msgMenu('');
    });
    peer.on('error', err => {
      if (err.type === 'unavailable-id' && tries++ < 6) { try { peer.destroy(); } catch (e) {} attempt(); return; }
      msgMenu('Network error: ' + (err.type || err.message) + '. Try again.'); if (!$('lobby').classList.contains('hidden')) { /* stay */ } else show('menu');
    });
    peer.on('connection', conn => onIncoming(conn));
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
  };
  attempt();
}
function assignColor(pref) {
  const used = G.players.map(p => p.color); if (!used.includes(pref)) return pref;
  for (let i = 0; i < PALETTE.length; i++) if (!used.includes(i)) return i; return pref;
}
function onIncoming(conn) {
  conn.on('open', () => {
    if (G.mode === 'race' || G.mode === 'countdown' || G.players.length >= 4) { try { conn.send({ t: 'full', why: G.players.length >= 4 ? 'Room is full' : 'Race already started' }); } catch (e) {} setTimeout(() => conn.close(), 400); return; }
  });
  conn.on('data', m => {
    if (!m || !m.t) return;
    if (m.t === 'hello') {
      if (G.mode === 'race' || G.mode === 'countdown' || G.players.length >= 4) return;
      let id = 1; while (G.players.some(p => p.id === id)) id++;
      const p = { id, name: String(m.name || 'Driver').slice(0, 12), color: assignColor((m.color | 0) % PALETTE.length) };
      G.players.push(p); conn._pid = id; net.conns.set(id, conn);
      conn.send({ t: 'welcome', id, players: pub() });
      broadcastPlayers(); renderLobby();
    } else if (m.t === 's' || m.t === 'fin') {
      onNetMsg(m); sendAll(m, conn._pid);
    }
  });
  const drop = () => { const id = conn._pid; if (id == null) return; net.conns.delete(id); G.players = G.players.filter(p => p.id !== id); broadcastPlayers(); renderLobby();
    const r = racers.find(x => x.id === id); if (r) { scene.remove(r.mesh); racers.splice(racers.indexOf(r), 1); toast(r.name + ' left', 1500); } };
  conn.on('close', drop); conn.on('error', drop);
}
const pub = () => G.players.map(p => ({ id: p.id, name: p.name, color: p.color }));
function broadcastPlayers() { sendAll({ t: 'players', players: pub() }); }

function joinGame(code) {
  code = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 4) { msgMenu('Enter the 4-letter room code'); return; }
  initAudio(); msgMenu('Connecting...');
  netClose(); G.role = 'client'; G.players = [];
  const peer = new Peer(undefined, ICE); net.peer = peer;
  let opened = false;
  const fail = t => { if (opened) return; msgMenu(t); try { peer.destroy(); } catch (e) {} G.role = 'none'; show('menu'); };
  peer.on('error', err => { if (err.type === 'peer-unavailable') fail('Room ' + code + ' not found. Check the code, and make sure the host is still on the lobby screen.'); else if (!opened) fail('Network error: ' + (err.type || err.message)); });
  peer.on('open', () => {
    const conn = peer.connect(PREFIX + code, { reliable: true }); net.hostConn = conn;
    const to = setTimeout(() => fail('Could not reach the host. Try again, or switch to a different network (Wi-Fi vs data).'), 15000);
    conn.on('open', () => { clearTimeout(to); conn.send({ t: 'hello', name: myName(), color: prof.color }); });
    conn.on('data', m => onClientMsg(m, () => { opened = true; }));
    conn.on('close', () => { if (G.role === 'client') { alert('The host left the room.'); backToMenu(); } });
  });
}
function onClientMsg(m, markOpen) {
  if (!m || !m.t) return;
  if (m.t === 'welcome') { markOpen(); G.myId = m.id; G.players = m.players; net.code = ''; $('roomCode').textContent = $('joinCode').value.toUpperCase(); $('hostOnly').classList.add('hidden'); $('hostCtl').classList.add('hidden'); $('clientWait').classList.remove('hidden'); renderLobby(); show('lobby'); msgMenu(''); }
  else if (m.t === 'players') { G.players = m.players; renderLobby(); const me = G.players.find(p => p.id === G.myId); if (me == null && G.mode !== 'race') { /* removed */ } }
  else if (m.t === 'full') { msgMenu(m.why || 'Cannot join'); try { net.peer.destroy(); } catch (e) {} G.role = 'none'; show('menu'); }
  else if (m.t === 'start') { startRace(m.players, m.laps); }
  else if (m.t === 'lobby') { toLobby(); }
  else onNetMsg(m);
}
function onNetMsg(m) {
  if (m.t === 's') {
    const r = racers.find(x => x.id === m.id && x.remote); if (!r) return;
    r.tx = m.x; r.tz = m.z; r.th = m.h; r.tvx = m.vx; r.tvz = m.vz; r.tst = m.st; r.tpr = m.pr; r.last = performance.now(); r.vF = m.vF || 0; r.brake = !!m.b; r.slip = m.sl || 0; r.lat = m.lt || 0;
    if (!r.seen) { r.seen = true; r.x = m.x; r.z = m.z; r.h = m.h; }
  } else if (m.t === 'fin') {
    const r = racers.find(x => x.id === m.id); if (r && !r.finished) { r.finished = true; r.time = m.time; toast(r.name + ' finished', 1500); updateResults(); }
  }
}
function renderLobby() {
  const el = $('playersList'); el.innerHTML = '';
  for (const p of G.players) {
    const d = document.createElement('div'); d.className = 'prow';
    d.innerHTML = `<span class="dot" style="background:${PALETTE[p.color % PALETTE.length]}"></span><span></span><span class="tag">${p.id === 0 ? 'host' : ''}${p.id === G.myId ? (p.id === 0 ? ' · you' : 'you') : ''}</span>`;
    d.children[1].textContent = p.name; el.appendChild(d);
  }
  const n = 4 - G.players.length;
  for (let i = 0; i < n; i++) { const d = document.createElement('div'); d.className = 'prow'; d.style.opacity = 0.4; d.textContent = 'Waiting for player...'; el.appendChild(d); }
  $('btnStart').textContent = G.players.length > 1 ? `Start race (${G.players.length} players)` : 'Start race (just me)';
}
function hostStart() {
  if (G.role !== 'host') return;
  const m = { t: 'start', players: pub(), laps: G.laps };
  sendAll(m); startRace(pub(), G.laps);
}
function toLobby() {
  G.mode = 'lobby'; $('hud').classList.add('hidden'); $('results').classList.add('hidden'); $('rotate').classList.add('hidden');
  clearRacers(); showcase(); G.mode = 'lobby'; renderLobby(); show('lobby');
}

// ---------- results / HUD ----------
function rankList() {
  const arr = racers.slice();
  const prog = r => r.total;
  arr.sort((a, b) => { if (a.finished && b.finished) return a.time - b.time; if (a.finished) return -1; if (b.finished) return 1; return prog(b) - prog(a); });
  return arr;
}
function updateResults() {
  if (!G.finishedLocal) return;
  const el = $('resList'); el.innerHTML = '';
  rankList().forEach((r, i) => {
    const d = document.createElement('div'); d.className = 'prow';
    d.innerHTML = `<span class="rank">${i + 1}</span><span class="dot" style="background:${r.color}"></span><span></span><span class="tag">${r.finished ? fmt(r.time) : 'racing...'}</span>`;
    d.children[2].textContent = r.name; el.appendChild(d);
  });
  const all = racers.every(r => r.finished || r.bot);
  $('resNote').textContent = G.solo ? '' : (all ? '' : 'Waiting for the others to finish...');
  $('btnAgain').classList.toggle('hidden', !(G.solo || G.role === 'host'));
  if (!G.solo && G.role === 'client') $('resNote').textContent += ' The host can start a rematch.';
}
function updateHud() {
  const r = localRacer; if (!r) return;
  const list = rankList(); const pos = list.indexOf(r) + 1;
  $('posNum').textContent = pos; $('posTot').textContent = '/' + racers.length;
  const lapNow = clamp(Math.floor(Math.max(r.total, 0) / TR.L) + 1, 1, G.laps);
  $('lapNum').textContent = lapNow + '/' + G.laps;
  const el = G.t0 ? (r.finished ? r.time : (performance.now() - G.t0) / 1000) : 0;
  $('timeNum').textContent = fmt(el) === '--' ? '0:00.0' : fmt(el);
  $('bestNum').textContent = fmt(r.best);
  const sp = Math.hypot(r.vx, r.vz);
  $('speedNum').textContent = Math.round(sp * 3.6);
  let g = 'N'; if (sp > 1) { let gi = 1; while (gi < GEARS.length - 1 && sp > GEARS[gi]) gi++; g = String(gi); } if (r.vF < -0.5) g = 'R';
  $('gearNum').textContent = g;
  const b = $('board'); if (b._k !== list.map(x => x.id).join()) { b._k = list.map(x => x.id).join(); b.innerHTML = ''; list.forEach((x, i) => { const d = document.createElement('div'); d.innerHTML = `${i + 1} <i style="background:${x.color}"></i><span></span>`; d.lastChild.textContent = x.name; if (x === r) d.style.background = 'rgba(255,255,255,.25)'; b.appendChild(d); }); }
  const dir = r.vx * TR.tan[r.idx >= 0 ? r.idx : 0].x + r.vz * TR.tan[r.idx >= 0 ? r.idx : 0].z;
  r.wrong = dir < -4 ? (r.wrong || 0) + 1 : 0;
  $('wrongway').classList.toggle('hidden', !(r.wrong > 45 && G.mode === 'race'));
}
// minimap
const mini = $('mini'), mg = mini.getContext('2d');
let miniBase = null, mmap = null;
function buildMini() {
  let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
  for (const p of TR.pts) { minx = Math.min(minx, p.x); maxx = Math.max(maxx, p.x); minz = Math.min(minz, p.z); maxz = Math.max(maxz, p.z); }
  const W = 320, pad = 24, sc = (W - pad * 2) / Math.max(maxx - minx, maxz - minz);
  const ox = (W - (maxx - minx) * sc) / 2 - minx * sc, oz = (W - (maxz - minz) * sc) / 2 - minz * sc;
  mmap = { sc, ox, oz };
  miniBase = document.createElement('canvas'); miniBase.width = miniBase.height = W; const g = miniBase.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.roundRect(0, 0, W, W, 28); g.fill();
  g.lineJoin = 'round'; g.lineCap = 'round';
  const path = () => { g.beginPath(); TR.pts.forEach((p, i) => { const x = p.x * sc + ox, y = p.z * sc + oz; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); };
  g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 16; path(); g.stroke();
  g.strokeStyle = '#d0d4da'; g.lineWidth = 10; path(); g.stroke();
  const p0 = TR.pts[0]; g.fillStyle = '#ff3b30'; g.fillRect(p0.x * sc + ox - 9, p0.z * sc + oz - 3, 18, 6);
}
function drawMini() {
  if (!miniBase) buildMini();
  mg.clearRect(0, 0, 320, 320); mg.drawImage(miniBase, 0, 0);
  for (const r of racers) { mg.fillStyle = '#000'; mg.beginPath(); mg.arc(r.x * mmap.sc + mmap.ox, r.z * mmap.sc + mmap.oz, r === localRacer ? 14 : 11, 0, TAU); mg.fill(); mg.fillStyle = r.color; mg.beginPath(); mg.arc(r.x * mmap.sc + mmap.ox, r.z * mmap.sc + mmap.oz, r === localRacer ? 11 : 8, 0, TAU); mg.fill(); }
}

// ---------- main loop ----------
let last = performance.now(), sendT = 0, fpsAcc = 0, fpsN = 0, qualityT = 0;
function collide(dt) {
  const R = 0.95, off = 1.2;
  for (let i = 0; i < racers.length; i++) for (let j = i + 1; j < racers.length; j++) {
    const a = racers[i], b = racers[j];
    if (a.remote && b.remote) continue;
    if (Math.abs(a.x - b.x) > 6 || Math.abs(a.z - b.z) > 6) continue;
    const share = (a.remote || b.remote) ? 1 : 0.5;
    for (const oa of [-off, off]) for (const ob of [-off, off]) {
      const ax = a.x + Math.sin(a.h) * oa, az = a.z + Math.cos(a.h) * oa, bx = b.x + Math.sin(b.h) * ob, bz = b.z + Math.cos(b.h) * ob;
      let dx = ax - bx, dz = az - bz; const d = Math.hypot(dx, dz);
      if (d < R * 2 && d > 1e-4) {
        dx /= d; dz /= d; const pen = R * 2 - d;
        const aMove = a.remote ? 0 : (b.remote ? 1 : 0.5), bMove = b.remote ? 0 : (a.remote ? 1 : 0.5);
        a.x += dx * pen * aMove; a.z += dz * pen * aMove; b.x -= dx * pen * bMove; b.z -= dz * pen * bMove;
        const rv = (a.vx - b.vx) * dx + (a.vz - b.vz) * dz;
        if (rv < 0) {
          const imp = -rv * 1.15;
          if (!a.remote) { a.vx += dx * imp * share; a.vz += dz * imp * share; a.impact = Math.max(a.impact, -rv * 0.6); }
          if (!b.remote) { b.vx -= dx * imp * share; b.vz -= dz * imp * share; b.impact = Math.max(b.impact, -rv * 0.6); }
        }
      }
    }
  }
}

// ---------- horror layer: flicker, apparitions, whispers, jump scare ----------
let scaresOn = localStorage.getItem('ar_scares') !== '0';
{ const cb = $('chkScares'); if (cb) { cb.checked = scaresOn; cb.addEventListener('change', () => { scaresOn = cb.checked; localStorage.setItem('ar_scares', scaresOn ? '1' : '0'); }); } }
function whisper() {
  if (!ac || muted || !au) return;
  const t = ac.currentTime, len = 1.6;
  const buf = ac.createBuffer(1, ac.sampleRate * len, ac.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource(); src.buffer = buf;
  const f1 = ac.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 6; f1.frequency.setValueAtTime(2200, t); f1.frequency.linearRampToValueAtTime(1100, t + len);
  const f2 = ac.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 5; f2.frequency.setValueAtTime(900, t); f2.frequency.linearRampToValueAtTime(1500, t + len * 0.6);
  const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.35, t + 0.5); g.gain.linearRampToValueAtTime(0.0, t + len);
  const pan = ac.createStereoPanner ? ac.createStereoPanner() : null; if (pan) pan.pan.value = Math.random() < .5 ? -0.8 : 0.8;
  src.connect(f1); src.connect(f2); f1.connect(g); f2.connect(g); if (pan) { g.connect(pan); pan.connect(au.master); } else g.connect(au.master); src.start(t);
}
function scareSound() {
  if (!ac || muted || !au) return;
  const t = ac.currentTime;
  const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.9);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0, t); g.gain.linearRampToValueAtTime(0.55, t + 0.04); g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; o.connect(f); f.connect(g); g.connect(au.master); o.start(t); o.stop(t + 1.05);
  const o2 = ac.createOscillator(); o2.type = 'square'; o2.frequency.setValueAtTime(900, t); o2.frequency.exponentialRampToValueAtTime(260, t + 0.5);
  const g2 = ac.createGain(); g2.gain.setValueAtTime(0.0, t); g2.gain.linearRampToValueAtTime(0.14, t + 0.03); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
  o2.connect(g2); g2.connect(au.master); o2.start(t); o2.stop(t + 0.6);
}
const figMats = { cloak: new THREE.MeshBasicMaterial({ color: 0x070508, transparent: true }), face: new THREE.MeshBasicMaterial({ color: 0xc9c2ae, transparent: true }), eye: new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, fog: false }) };
function makeFigure() {
  const g = new THREE.Group();
  const cl = new THREE.Mesh(new THREE.ConeGeometry(0.85, 3.0, 8, 1, true), figMats.cloak); cl.position.y = 1.5; cl.material.side = THREE.DoubleSide; g.add(cl);
  const hd = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6), figMats.face); hd.position.y = 3.15; hd.scale.set(0.9, 1.15, 0.9); g.add(hd);
  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.8, 8), figMats.cloak); hood.position.y = 3.45; g.add(hood);
  for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), figMats.eye); e.position.set(sx * 0.13, 3.2, 0.28); g.add(e); }
  for (const sx of [-1, 1]) { const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.6, 5), figMats.cloak); arm.position.set(sx * 0.55, 1.9, 0.2); arm.rotation.z = sx * 0.12; g.add(arm); }
  g.visible = false; scene.add(g); return g;
}
const HZ = { fig: null, big: null, t: 0, nextApp: 8, nextWhisper: 12, nextJump: 55 + Math.random() * 55, app: null, jump: null, base: null, raceT: 0 };
window.__hz = HZ; window.__t = touch;
function figPlace(fig, idx, ahead, side, off) {
  const N = TR.N, i = (idx + Math.round(ahead / TR.ds)) % N, p = TR.pts[i], rt = TR.right[i];
  fig.position.set(p.x + rt.x * side * off, 0, p.z + rt.z * side * off);
  fig.rotation.y = Math.atan2(-rt.x * side, -rt.z * side); fig.userData.idx = i;
}
function setFigAlpha(a) { figMats.cloak.opacity = a; figMats.face.opacity = a; figMats.eye.opacity = a; }
function updateHorror(dt) {
  if (!HZ.base) HZ.base = { hemi: hemi.intensity, sun: sunLight.intensity };
  HZ.t += dt;
  // slow, shallow light flicker (max ~18% dip, under 3 Hz): never strobes
  const fl = Math.max(0, Math.sin(HZ.t * 1.1) * Math.sin(HZ.t * 2.3 + 1.7) - 0.35) * 0.28;
  hemi.intensity = HZ.base.hemi * (1 - fl); sunLight.intensity = HZ.base.sun * (1 - fl);
  if (window.__orbs) window.__orbs.material.color.setRGB(1, 0.48 + 0.1 * Math.sin(HZ.t * 3.1), 0.16 * (1 - fl));
  const L = localRacer;
  if (!HZ.fig) { HZ.fig = makeFigure(); HZ.big = makeFigure(); HZ.big.scale.setScalar(1.35); }
  if (G.mode !== 'race' || !L || L.idx < 0 || !scaresOn) { HZ.fig.visible = false; HZ.big.visible = false; HZ.app = null; HZ.jump = null; if (G.mode !== 'race') HZ.raceT = 0; if (G.mode === 'race') HZ.raceT += dt; return; }
  HZ.raceT += dt;
  if (HZ.raceT > HZ.nextWhisper) { whisper(); HZ.nextWhisper = HZ.raceT + 10 + Math.random() * 14; }
  // apparition glimpsed in the fog, gone when you get close
  if (!HZ.app && HZ.raceT > HZ.nextApp) { figPlace(HZ.fig, L.idx, 110 + Math.random() * 40, Math.random() < .5 ? -1 : 1, BARRIER + 2 + Math.random() * 4); HZ.app = { life: 0 }; HZ.fig.visible = true; setFigAlpha(0); }
  if (HZ.app) {
    HZ.app.life += dt;
    const fi = HZ.fig.userData.idx, N = TR.N; let dIdx = (fi - L.idx + N) % N; if (dIdx > N / 2) dIdx -= N; const dist = dIdx * TR.ds;
    const a = clamp(HZ.app.life / 1.5, 0, 1) * clamp((dist - 22) / 25, 0, 1);
    setFigAlpha(a * 0.9);
    if (dist < 12 || HZ.app.life > 25) { HZ.fig.visible = false; HZ.app = null; HZ.nextApp = HZ.raceT + 9 + Math.random() * 12; }
  }
  // rare jump scare
  if (!HZ.jump && HZ.raceT > HZ.nextJump && !HZ.app) { figPlace(HZ.big, L.idx, 34, Math.random() < .5 ? -1 : 1, BARRIER + 1.2); HZ.jump = { life: 0 }; HZ.big.visible = true; HZ.app = null; HZ.jumpShown = false; }
  if (HZ.jump) {
    HZ.jump.life += dt;
    if (HZ.jump.life > 0.0 && !HZ.jumpShown) { HZ.jumpShown = true; setFigAlpha(1); scareSound(); const fx = $('scareFx'); if (fx) { fx.style.opacity = 1; setTimeout(() => { fx.style.opacity = 0; }, 450); } if (navigator.vibrate) try { navigator.vibrate(120); } catch (_) {} }
    const bi = HZ.big.userData.idx, N = TR.N; let dIdx = (bi - L.idx + N) % N; if (dIdx > N / 2) dIdx -= N;
    HZ.big.position.y = Math.max(0, 0.3 * Math.sin(HZ.jump.life * 9));
    if (dIdx * TR.ds < 4 || HZ.jump.life > 6) { HZ.big.visible = false; HZ.jump = null; HZ.nextJump = HZ.raceT + 70 + Math.random() * 80; setFigAlpha(1); }
  }
}
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now; dt = clamp(dt, 0.001, 0.05);
  // adaptive quality
  fpsAcc += dt; fpsN++; if (fpsAcc > 2.5) { const fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; if (fps < 32 && pixelRatio > 0.85) { pixelRatio = Math.max(0.85, pixelRatio - 0.25); renderer.setPixelRatio(pixelRatio); resize(); } }
  const sub = Math.ceil(dt / (1 / 90)), sdt = dt / sub;
  const mode = G.mode;
  if (mode === 'countdown') {
    const el = (performance.now() - G.cdStart) / 1000;
    const n = 3 - Math.floor(el - 0.6);
    const cd = $('countdown');
    if (el < 0.6) cd.textContent = '';
    else if (n >= 1 && n !== G.lastCd) { G.lastCd = n; cd.textContent = n; cd.className = ''; void cd.offsetWidth; cd.className = 'pop'; beep(440, 0.18); }
    if (el >= 3.6) { G.mode = 'race'; G.t0 = performance.now(); cd.textContent = 'GO!'; cd.className = ''; void cd.offsetWidth; cd.className = 'pop'; beep(880, 0.5); setTimeout(() => { if ($('countdown').textContent === 'GO!') $('countdown').textContent = ''; }, 900); }
  }
  const running = G.mode === 'race';
  if (G.mode === 'race' || G.mode === 'countdown') {
    for (let s = 0; s < sub; s++) {
      for (const r of racers) {
        if (r.remote) continue;
        let inp;
        if (G.mode === 'countdown') inp = { steer: 0, thr: 0, brk: 1, hb: false };
        else if (r.bot || r.finished) inp = botInput(r);
        else inp = window.__input || readInput();
        if (G.mode === 'countdown' && r === localRacer && inp.brk) { /* hold */ }
        if (G.mode === 'countdown') { r.vx = r.vz = 0; r.vF = 0; stepCarLite(r); } else stepCar(r, inp, sdt);
      }
      collide(sdt);
    }
    // remote interpolation
    for (const r of racers) {
      if (!r.remote) continue;
      const age = clamp((now - r.last) / 1000, 0, 0.3);
      const px = r.tx + r.tvx * age, pz = r.tz + r.tvz * age;
      const k = 1 - Math.exp(-14 * dt);
      r.x += (px - r.x) * k; r.z += (pz - r.z) * k; r.h += angDiff(r.h, r.th) * k; r.vx = r.tvx; r.vz = r.tvz; r.steer += (r.tst - r.steer) * k; r.total = r.tpr;
      r.spin += r.vF / 0.37 * dt; r.idx = trackInfo(r.x, r.z, r.idx < 0 ? -1 : r.idx).idx;
    }
    // laps / finish
    for (const r of racers) {
      if (r.remote) continue;
      const lap = Math.floor(r.total / TR.L);
      if (lap > r.lap && r.total > 0) {
        const t = G.t0 ? (performance.now() - G.t0) / 1000 : 0;
        const lt = t - r.lapStart; r.lapStart = t; r.lap = lap;
        if (lap >= 1 && lap < G.laps) { if (!r.best || lt < r.best) r.best = lt; if (r === localRacer) toast('Lap ' + lap + '  ' + fmt(lt), 2000); }
        if (lap >= G.laps && !r.finished) {
          r.finished = true; r.time = t;
          if (r === localRacer) onLocalFinish(r); 
        }
      }
    }
    // impact fx
    for (const r of racers) { if (r.impact > 3) { if (r === localRacer) { shake = Math.min(1.2, shake + r.impact * 0.05); thud(r.impact); } } r.impact = 0; }
    // stuck detection hint
    const lr = localRacer;
    if (lr && running) { if (Math.hypot(lr.vx, lr.vz) < 1.5 && Math.abs(lr.lat) > BARRIER - 2) lr.stuck += dt; else lr.stuck = 0; if (lr.stuck > 3) { toast('Stuck? Tap RESET'); lr.stuck = -4; } }
    // network send
    if (!G.solo && localRacer && G.mode !== 'lobby') {
      sendT += dt;
      if (sendT >= 0.05) {
        sendT = 0; const r = localRacer; const f = v => Math.round(v * 100) / 100;
        const m = { t: 's', id: G.myId, x: f(r.x), z: f(r.z), h: f(r.h), vx: f(r.vx), vz: f(r.vz), st: f(r.steer), pr: f(r.total), vF: f(r.vF), b: r.brake ? 1 : 0, sl: f(r.slip), lt: f(r.lat) };
        if (G.role === 'host') sendAll(m); else if (net.hostConn && net.hostConn.open) { try { net.hostConn.send(m); } catch (e) {} }
      }
    }
    for (const r of racers) emitFor(r, dt);
  } else if (G.mode === 'menu' || G.mode === 'lobby') { /* idle */ }
  updatePuffs(dt);
  // visuals
  for (const r of racers) {
    const m = r.mesh, ud = m.userData;
    m.position.set(r.x, 0, r.z); m.rotation.y = r.h;
    const sp = Math.hypot(r.vx, r.vz), sf = clamp(sp / MAXV, 0, 1);
    const lacc = (r.yaw != null && r.local !== false && !r.remote) ? (r.yaw * (r.vF || 0)) : (-(r.steer || 0) * sp * 0.4);
    const tr = clamp(lacc * 0.0016, -0.06, 0.06), tp = clamp(-(r.accF || 0) * 0.0035, -0.05, 0.04);
    r.roll += (tr - r.roll) * Math.min(1, dt * 8); r.pitch += (tp - r.pitch) * Math.min(1, dt * 8);
    ud.body.rotation.z = r.roll; ud.body.rotation.x = r.pitch;
    for (const w of ud.wheels) { w.spin.rotation.x = r.spin; if (w.front) w.pivot.rotation.y = -(r.steer || 0) * 0.45 * (1 - sf * 0.6); }
    ud.tailMat.emissiveIntensity = r.brake ? 4.5 : 0.9;
    m.visible = true;
  }
  updateHorror(dt);
  const L = localRacer;
  if (G.mode === 'menu' || G.mode === 'lobby') updateMenuCamera(dt);
  else if (L) { updateCamera(dt, L); updateHud(); drawMini(); updateAudio(L, running); if (L.finished && G.mode === 'race' && G.finishedLocal) updateResults(); }
  // sky + sun follow
  sky.position.copy(camera.position);
  const ref = L || { x: camera.position.x, z: camera.position.z };
  const sx = Math.round(ref.x / 4) * 4, sz = Math.round(ref.z / 4) * 4;
  sunLight.position.set(sx + sunDir.x * 160, sunDir.y * 160, sz + sunDir.z * 160); sunLight.target.position.set(sx, 0, sz); sunLight.target.updateMatrixWorld();
  renderer.render(scene, camera);
}
function stepCarLite(r) { const info = trackInfo(r.x, r.z, r.idx); r.idx = info.idx; r.lat = info.lat; const S = info.idx * TR.ds + info.along; r.sPrev = S; }
function onLocalFinish(r) {
  G.finishedLocal = true;
  toast('FINISH!  ' + fmt(r.time), 3000);
  if (!G.solo) { const m = { t: 'fin', id: G.myId, time: r.time }; if (G.role === 'host') sendAll(m); else if (net.hostConn && net.hostConn.open) net.hostConn.send(m); }
  setTimeout(() => { if (G.mode === 'race' || G.mode === 'countdown') { updateResults(); $('results').classList.remove('hidden'); } }, 2200);
}

// ---------- UI wiring ----------
$('btnSolo').onclick = () => { G.role = 'none'; startRace([], 3); };
$('btnHost').onclick = hostGame;
$('btnJoin').onclick = () => joinGame($('joinCode').value);
$('joinCode').addEventListener('keydown', e => { if (e.key === 'Enter') joinGame($('joinCode').value); });
$('btnCopy').onclick = () => { const v = $('shareLink').value; (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => { $('btnCopy').textContent = 'Copied'; setTimeout(() => $('btnCopy').textContent = 'Copy', 1500); }).catch(() => { $('shareLink').select(); }); };
$('btnShare').onclick = () => { const v = $('shareLink').value; if (navigator.share) navigator.share({ title: 'Apex Rush 3D', text: 'Race me! Room ' + net.code, url: v }).catch(() => {}); else $('btnCopy').click(); };
$('btnLeave').onclick = backToMenu;
$('btnStart').onclick = hostStart;
document.querySelectorAll('.lapbtn').forEach(b => b.onclick = () => { G.laps = +b.dataset.laps; document.querySelectorAll('.lapbtn').forEach(x => x.classList.toggle('sel', x === b)); });
$('btnCam').onclick = cycleCam; $('btnReset').onclick = resetCar; $('btnMute').onclick = toggleMute;
$('btnPause').onclick = () => { if (confirm('Leave the race and go to the menu?')) backToMenu(); };
$('btnMenu').onclick = backToMenu;
$('btnAgain').onclick = () => { if (G.solo) { startRace([], 3); } else if (G.role === 'host') { sendAll({ t: 'lobby' }); toLobby(); } };
$('name').addEventListener('change', myName);

// iOS: avoid gestures/zoom
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (e.target.closest && e.target.closest('.panel')) return; e.preventDefault(); }, { passive: false });
if (isTouch) { $('menuHint').textContent = 'Tip: turn your phone sideways. Hold GAS, drag the wheel to steer.'; } else { $('menuHint').textContent = 'Keys: arrows or WASD to drive, Space handbrake, C camera, R reset car, M mute'; }

// ---------- boot ----------
resize();
buildMini();
showcase();
requestAnimationFrame(frame);
setTimeout(() => {
  show('menu');
  const j = params.get('join');
  if (j) { $('joinCode').value = j.toUpperCase().slice(0, 4); $('menuMsg').textContent = 'Room ' + j.toUpperCase().slice(0, 4) + ': enter your name, then tap Join.'; }
  if (params.get('solo')) { $('btnSolo').click(); }
}, 400);
window.__g = { G, racers, TR, startRace, hostGame, joinGame, trackInfo, get localRacer() { return localRacer; }, stepCar, botInput, camera, scene, renderer };
})();

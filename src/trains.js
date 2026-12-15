// Procedural NYCT subway cars, after the R62/R62A: brushed stainless body, dark window band,
// three door pairs per side, dark end bonnets with storm door and headlights.
// A train is rendered as its full consist, each car placed along the track so trains bend
// through curves. Geometry is built in "car units": length 1 along x, so instances scale by
// the real car length (51 ft A division, 60 ft B division).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const H = 0.235, W = 0.169; // R62: 51 ft x 8.6 ft x 12 ft
const MAX_CARS = 8000;
const FT = 0.0003048; // km

// consist lengths (best guesses at typical current consists)
const CONSIST = { GS: [6, 51], FS: [2, 75], H: [4, 75], G: [5, 75], L: [8, 60], '7': [11, 51], '7X': [11, 51] };
const A_DIV = new Set(['1', '2', '3', '4', '5', '6', '6X']);
export function consistOf(route) {
  const [n, ft] = CONSIST[route] || (A_DIV.has(route) ? [10, 51] : [10, 60]);
  return { cars: n, len: ft * FT };
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function sideTexture() {
  return canvasTex(1024, 240, (g, w, h) => {
    const steel = g.createLinearGradient(0, 0, 0, h);
    steel.addColorStop(0, '#e3e6e9'); steel.addColorStop(0.5, '#c4c9ce'); steel.addColorStop(1, '#9aa1a8');
    g.fillStyle = steel; g.fillRect(0, 0, w, h);
    g.fillStyle = '#7d848b'; g.fillRect(0, 0, w, h * 0.05);             // roof seam
    // lower-body flutes
    g.strokeStyle = 'rgba(80,88,96,.35)'; g.lineWidth = 1;
    for (let y = h * 0.6; y < h * 0.9; y += 6) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    // window band between doors
    const doors = [0.17, 0.5, 0.83], dw = 0.078;
    const win = (x0, x1) => {
      const gr = g.createLinearGradient(0, h * 0.17, 0, h * 0.5);
      gr.addColorStop(0, '#3c4650'); gr.addColorStop(1, '#151a1f');
      g.fillStyle = gr;
      const n = Math.max(1, Math.round((x1 - x0) / 0.11));
      const pw = (x1 - x0) / n;
      for (let i = 0; i < n; i++) g.fillRect((x0 + i * pw + 0.008) * w, h * 0.17, (pw - 0.016) * w, h * 0.33);
    };
    let prev = 0.02;
    for (const d of doors) { win(prev, d - dw / 2 - 0.01); prev = d + dw / 2 + 0.01; }
    win(prev, 0.98);
    // doors
    for (const d of doors) {
      const x = (d - dw / 2) * w, dwp = dw * w;
      g.fillStyle = '#b3b9bf'; g.fillRect(x, h * 0.1, dwp, h * 0.86);
      g.strokeStyle = '#4a5157'; g.lineWidth = 2; g.strokeRect(x, h * 0.1, dwp, h * 0.86);
      g.beginPath(); g.moveTo(x + dwp / 2, h * 0.1); g.lineTo(x + dwp / 2, h * 0.96); g.stroke();
      g.fillStyle = '#1a2026';
      g.fillRect(x + dwp * 0.12, h * 0.2, dwp * 0.3, h * 0.28);
      g.fillRect(x + dwp * 0.58, h * 0.2, dwp * 0.3, h * 0.28);
    }
    g.fillStyle = '#2a2e33'; g.fillRect(0, h * 0.95, w, h * 0.05);     // underframe
  });
}

function endTexture() {
  return canvasTex(256, 360, (g, w, h) => {
    g.fillStyle = '#2b3036'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c3c8cd'; g.fillRect(0, 0, w * 0.08, h); g.fillRect(w * 0.92, 0, w * 0.08, h);
    g.fillStyle = '#11161b';
    g.fillRect(w * 0.38, h * 0.14, w * 0.24, h * 0.36);                 // storm door window
    g.fillRect(w * 0.12, h * 0.16, w * 0.2, h * 0.24);
    g.fillRect(w * 0.68, h * 0.16, w * 0.2, h * 0.24);
    g.strokeStyle = '#596067'; g.lineWidth = 3; g.strokeRect(w * 0.35, h * 0.1, w * 0.3, h * 0.86);
    g.fillStyle = '#fff6d8';
    for (const x of [0.2, 0.8]) { g.beginPath(); g.arc(w * x, h * 0.62, w * 0.04, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#b8292f';
    for (const x of [0.2, 0.8]) { g.beginPath(); g.arc(w * x, h * 0.72, w * 0.025, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#16191c'; g.fillRect(0, h * 0.9, w, h * 0.1);
  });
}

// Route sign in the lead car's front window: the route bullet (circle, or diamond for express
// variants) on the dark glass, drawn once per route.
function signTexture(label, color, text, express) {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#0d1114'; g.fillRect(0, 0, w, h);
    g.fillStyle = color;
    g.beginPath();
    if (express) { g.moveTo(w / 2, 6); g.lineTo(w - 6, h / 2); g.lineTo(w / 2, h - 6); g.lineTo(6, h / 2); g.closePath(); }
    else g.arc(w / 2, h / 2, w * 0.44, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = text;
    g.font = `bold ${label.length > 1 ? 54 : 76}px Helvetica, Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(label, w / 2, h / 2 + 5);
  });
}

// Soft glow under the selected train: a halo in the route's colour, strongest at the train and
// fading out (the map is light, so it is painted on rather than added as light).
function glowTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.25, 'rgba(255,255,255,0.9)');
    r.addColorStop(0.6, 'rgba(255,255,255,0.35)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, h);
  });
}

const WHITE = new THREE.Color(1, 1, 1);

export class TrainRenderer {
  /** routeInfo(route) -> {label, color, text, express} for the front-window sign. */
  constructor(scene, routeInfo) {
    this.scene = scene;
    this.routeInfo = routeInfo;
    this.signs = new Map(); // route -> {front, rear, side} InstancedMeshes with that route's sign
    // Route signs at true size on the model: in the front window of the lead car, the rear
    // window of the last car, and a small sign in a side window near each end of every car.
    const SZ = W * 0.4, SIDE = 0.042, y = H * 0.7;
    this.signGeo = {
      front: new THREE.PlaneGeometry(SZ, SZ).rotateY(Math.PI / 2).translate(0.5025, y, 0),
      rear: new THREE.PlaneGeometry(SZ, SZ).rotateY(-Math.PI / 2).translate(-0.5025, y, 0),
      side: mergeGeometries([
        new THREE.PlaneGeometry(SIDE, SIDE).translate(0.36, y, W / 2 + 0.004),
        new THREE.PlaneGeometry(SIDE, SIDE).rotateY(Math.PI).translate(-0.36, y, -W / 2 - 0.004),
      ]),
    };
    this.signMax = { front: 600, rear: 600, side: MAX_CARS };
    // route-colour stripe: a belt band along both sides at the window sill, and a strip down the
    // middle of the roof (what you see from above); the rest of the car stays stainless
    const band = () => new THREE.BoxGeometry(0.97, H * 0.09, 0.006);
    const stripeGeo = mergeGeometries([
      band().translate(0, H * 0.56, W / 2 + 0.003),
      band().translate(0, H * 0.56, -W / 2 - 0.003),
      new THREE.BoxGeometry(0.9, 0.006, W * 0.34).translate(0, H + 0.015, 0),
    ]);
    this.stripe = new THREE.InstancedMesh(stripeGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_CARS);
    // one glow per car of the selected train(s), lying flat just under the cars
    this.glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      map: glowTexture(), color: 0xffffff, transparent: true, depthWrite: false, opacity: 0.9,
    }), 400);
    this.glow.renderOrder = -1;
    const side = new THREE.MeshStandardMaterial({ map: sideTexture(), metalness: 0.55, roughness: 0.38 });
    const end = new THREE.MeshStandardMaterial({ map: endTexture(), metalness: 0.3, roughness: 0.5 });
    const roof = new THREE.MeshStandardMaterial({ color: 0x8f969d, metalness: 0.4, roughness: 0.6 });
    const under = new THREE.MeshBasicMaterial({ color: 0x1b1e21 });
    const bodyGeo = new THREE.BoxGeometry(0.985, H, W).translate(0, H / 2, 0);
    this.body = new THREE.InstancedMesh(bodyGeo, [end, end, roof, under, side, side], MAX_CARS);
    // roof panel (grey; gold for my train) + lit route sign on the leading end
    this.roof = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 0.012, W * 0.7).translate(0, H + 0.006, 0), new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX_CARS);
    for (const m of [this.body, this.roof, this.stripe, this.glow]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      scene.add(m);
    }
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._glowC = new THREE.Color();
  }
  begin() { this.nc = 0; this.ng = 0; for (const set of this.signs.values()) for (const m of Object.values(set)) m.count = 0; }
  signMesh(route) {
    let set = this.signs.get(route);
    if (!set) {
      const info = this.routeInfo(route);
      const mat = new THREE.MeshBasicMaterial({ map: signTexture(info.label, info.color, info.text, info.express) });
      set = {};
      for (const k of ['front', 'rear', 'side']) {
        const m = new THREE.InstancedMesh(this.signGeo[k], mat, this.signMax[k]);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.frustumCulled = false;
        m.count = 0;
        this.scene.add(m);
        set[k] = m;
      }
      this.signs.set(route, set);
    }
    return set;
  }
  putSign(m, k, tint) {
    if (m.count >= this.signMax[k]) return;
    m.setMatrixAt(m.count, this._m); m.setColorAt(m.count, tint); m.count++;
  }
  /** cars: [{x,y,z,h}] lead car first; len: real car length (km); girth: cross-section multiplier;
   *  tall: extra height on top of girth, so trains stand up from the line in a tilted view;
   *  route: for the front sign; tint: sign tint (white, or red when delayed);
   *  glow: {color, size, strength} for a selected train: a soft light under every car (size in km);
   *  stripe: route colour for the side and roof stripe. */
  add(cars, len, lenK, girth, color, route, tint, tall = 1, glow = null, stripe = null, body = null) {
    for (let i = 0; i < cars.length && this.nc < MAX_CARS; i++) {
      const c = cars[i];
      this._q.setFromAxisAngle(this._up, -c.h);
      this._m.compose(this._p.set(c.x, c.y, c.z), this._q, this._s.set(len * lenK, len * girth * tall, len * girth));
      this.body.setMatrixAt(this.nc, this._m);
      this.body.setColorAt(this.nc, body || WHITE); // white leaves the stainless as it is; gold for my train
      this.roof.setMatrixAt(this.nc, this._m);
      this.roof.setColorAt(this.nc, color);
      this.stripe.setMatrixAt(this.nc, this._m);
      this.stripe.setColorAt(this.nc, stripe || color);
      this.nc++;
      const set = this.signMesh(route);
      this.putSign(set.side, 'side', tint);
      if (i === 0) this.putSign(set.front, 'front', tint);
      if (i === cars.length - 1) this.putSign(set.rear, 'rear', tint);
    }
    if (glow) {
      const L = len * lenK;
      for (const c of cars) {
        if (this.ng >= 400) break;
        this._q.setFromAxisAngle(this._up, -c.h);
        this._m.compose(this._p.set(c.x, c.y + 0.0005, c.z), this._q, this._s.set(L + glow.size, 1, glow.size));
        this.glow.setMatrixAt(this.ng, this._m);
        this.glow.setColorAt(this.ng, this._glowC.copy(glow.color).lerp(WHITE, 1 - glow.strength));
        this.ng++;
      }
    }
  }
  end() {
    this.body.count = this.roof.count = this.stripe.count = this.nc;
    this.glow.count = this.ng;
    for (const m of [this.body, this.roof, this.stripe, this.glow, ...[...this.signs.values()].flatMap(Object.values)]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}

// ---------- trains as map symbols ----------
// At map zoom a train is a flat capsule in its route's colour with a white rim and a thin dark edge,
// laid on its line like the map's own symbols (Simon, 2026-12-12: "the trains on the line look
// terrible" as pale boxes). Up close, where a real train is big enough to see, the cars take over.
const TOKEN_ASPECT = 1.9; // a bullet's diameter : the token width
function capsule(ctx, x, y, w, h) {
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, y + h); ctx.arc(x + r, y + r, r, Math.PI / 2, Math.PI * 1.5); ctx.closePath();
}
function tokenTextures() {
  const W_ = 208, H_ = 80;
  // the rim (dark edge, then white) and the fill as separate masks: the fill is tinted per train
  const rim = canvasTex(W_, H_, (ctx) => {
    ctx.fillStyle = 'rgba(17,17,17,0.85)'; capsule(ctx, 2, 2, W_ - 4, H_ - 4); ctx.fill();
    ctx.fillStyle = '#fff'; capsule(ctx, 8, 8, W_ - 16, H_ - 16); ctx.fill();
  });
  const fill = canvasTex(W_, H_, (ctx) => { ctx.fillStyle = '#fff'; capsule(ctx, 18, 18, W_ - 36, H_ - 36); ctx.fill(); });
  return { rim, fill };
}
// Trains at map zoom are the map's own route bullets (Simon, 2026-12-12: the white-rimmed capsules
// "look terrible" and read as transfer ovals): a circle in the route's colour with its letter,
// white (black on yellow, as printed), with a thin white edge to stand off its own line.
const BULLETS = ['1', '2', '3', '4', '5', '6', '7', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'J', 'L', 'M', 'N', 'Q', 'R', 'S', 'W', 'Z', 'T', 'SIR'];
const ATLAS_N = 5, CELL = 96;
function bulletAtlas() {
  const c = document.createElement('canvas');
  c.width = c.height = ATLAS_N * CELL;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  BULLETS.forEach((b, i) => {
    const x = (i % ATLAS_N) * CELL + CELL / 2, y = Math.floor(i / ATLAS_N) * CELL + CELL / 2;
    ctx.font = `bold ${b.length > 1 ? 34 : 66}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    ctx.fillText(b, x, y + 4);
  });
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export function bulletOf(route) {
  const r = String(route || '').replace(/X$/, '');
  if (['GS', 'FS', 'H'].includes(r)) return 'S';
  if (r === 'SI') return 'SIR';
  return BULLETS.includes(r) ? r : 'S';
}
const YELLOW = new Set(['N', 'Q', 'R', 'W']);
export class TokenRenderer {
  constructor(scene, max = 1200) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.aCell = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2);
    geo.setAttribute('aColor', this.aColor); geo.setAttribute('aCell', this.aCell);
    for (const a of [this.aColor, this.aCell]) a.setUsage(THREE.DynamicDrawUsage);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: { atlas: { value: bulletAtlas() }, n: { value: ATLAS_N } },
      vertexShader: `
        attribute vec3 aColor; attribute vec2 aCell;
        varying vec2 vUv; varying vec3 vColor; varying vec2 vCell;
        void main() {
          vUv = uv; vColor = aColor; vCell = aCell;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D atlas; uniform float n;
        varying vec2 vUv; varying vec3 vColor; varying vec2 vCell;
        void main() {
          vec2 p = vUv - 0.5;
          float d = length(p) * 2.0, aa = fwidth(d);
          float outer = 1.0 - smoothstep(1.0 - aa, 1.0, d);
          if (outer <= 0.0) discard;
          float inner = 1.0 - smoothstep(0.78 - aa, 0.78, d);
          float edge = smoothstep(0.9 - aa, 0.9, d);
          // a dark outer ring, then white, then the colour: it stands off a line of its own colour
          vec3 col = mix(mix(vec3(1.0), vec3(0.08), edge), vColor, inner);
          // the letter, upright on the map
          // (the canvas is flipped into the texture: its rows count up from the bottom)
          vec2 cell = vCell.x < 0.0 ? vec2(-vCell.x - n, vCell.y) : vCell;
          float a = texture2D(atlas, (vec2(cell.x, n - 1.0 - cell.y) + vUv) / n).a * inner;
          vec3 ink = vCell.x < 0.0 ? vec3(0.0) : vec3(1.0);
          col = mix(col, ink, a);
          gl_FragColor = vec4(col, outer);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.halo = new THREE.InstancedMesh(new THREE.CircleGeometry(0.5, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthTest: false, depthWrite: false }), 16);
    // direction: a small black triangle just outside the bullet, pointing the way the train is going
    // (Simon, 2026-12-14), with a white edge so it shows on a dark line. Low and wide, about 0.4 as
    // long as it is wide (Simon: "too pointy, it should be flatter")
    const tri = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0.25, 0), new THREE.Vector2(-0.25, 0.6), new THREE.Vector2(-0.25, -0.6)]))
      .rotateX(-Math.PI / 2);
    const flat = (color) => new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true });
    this.arrowEdge = new THREE.InstancedMesh(tri, flat(0xffffff), max);
    this.arrow = new THREE.InstancedMesh(tri, flat(0x111111), max);
    // over the lines and the station symbols (20, 21): a train at a station stays in sight
    this.halo.renderOrder = 22; this.arrowEdge.renderOrder = 23; this.arrow.renderOrder = 24; this.mesh.renderOrder = 25;
    for (const m of [this.halo, this.arrowEdge, this.arrow, this.mesh]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; scene.add(m);
    }
    this.max = max;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
  }
  begin() { this.n = 0; this.nh = 0; }
  /** x, y, z: centre; h: heading (radians, as the cars use it: the triangle points that way; the
   *  letter stays upright); w: diameter (km); color: THREE.Color;
   *  halo: a colour for a selected train; route: the train's route */
  add(x, y, z, h, w, color, halo = null, route = '') {
    if (this.n >= this.max) return;
    const d = w * TOKEN_ASPECT;
    this._m.compose(this._p.set(x, y, z), this._q, this._s.set(d, 1, d));
    this.mesh.setMatrixAt(this.n, this._m);
    const b = bulletOf(route), i = BULLETS.indexOf(b);
    this.aColor.setXYZ(this.n, color.r, color.g, color.b);
    // (a negative column marks a black letter; the shader takes its absolute cell)
    this.aCell.setXY(this.n, i % ATLAS_N, Math.floor(i / ATLAS_N));
    if (YELLOW.has(b)) this.aCell.setX(this.n, -(i % ATLAS_N) - ATLAS_N);
    // the triangle: its base tucked under the bullet's edge, its tip out in front
    const t = d * 0.6, ox = Math.cos(h), oz = Math.sin(h), r = d / 2 + t * 0.1;
    this._q.setFromAxisAngle(this._up, -h);
    this._m.compose(this._p.set(x + ox * r, y, z + oz * r), this._q, this._s.set(t * 1.35, 1, t * 1.35));
    this.arrowEdge.setMatrixAt(this.n, this._m);
    this._m.compose(this._p.set(x + ox * r, y, z + oz * r), this._q, this._s.set(t, 1, t));
    this.arrow.setMatrixAt(this.n, this._m);
    this._q.identity(); this._p.set(x, y, z);
    this.n++;
    if (halo && this.nh < 16) {
      this._m.compose(this._p, this._q, this._s.set(d * 1.8, 1, d * 1.8));
      this.halo.setMatrixAt(this.nh, this._m); this.halo.setColorAt(this.nh, halo); this.nh++;
    }
  }
  end() {
    this.mesh.count = this.arrow.count = this.arrowEdge.count = this.n; this.halo.count = this.nh;
    for (const m of [this.mesh, this.halo, this.arrow, this.arrowEdge]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    this.aColor.needsUpdate = true; this.aCell.needsUpdate = true;
  }
}
export { TOKEN_ASPECT };

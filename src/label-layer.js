// The map's names, drawn into the map's own picture.
//
// They used to be HTML elements laid over the canvas. The phone moves those and the canvas on
// separate schedules, so while the map was dragged or tilted the names trailed behind it, by 100 px
// and more on an iPhone (Simon, 2026-12-18). Here every name is drawn once into one big texture and
// placed as a flat rectangle in the same frame as the map, so a name cannot come apart from it.
import * as THREE from 'three';

const PAD = 5;        // px around each name, for its outline
const ATLAS_W = 4096;

/** Shelf packing: boxes [{w, h}] into rows `width` wide -> {at: [[x, y]], height}. Tall ones first. */
export function pack(boxes, width) {
  const at = new Array(boxes.length);
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[b].h - boxes[a].h);
  let x = 0, y = 0, row = 0;
  for (const i of order) {
    const { w, h } = boxes[i];
    if (x + w > width) { x = 0; y += row; row = 0; }
    at[i] = [x, y]; x += w; row = Math.max(row, h);
  }
  return { at, height: y + row };
}

export class LabelLayer {
  constructor(renderer, max = 900) {
    this.renderer = renderer; this.max = max;
    this.scene = new THREE.Scene();
    this.camera = new THREE.Camera(); // the shader places everything itself, in screen px
    const geo = new THREE.PlaneGeometry(1, 1);
    const attr = (name, n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * n), n); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
    this.box = attr('aBox', 4);   // centre x, y and width, height (px)
    this.uv = attr('aUv', 4);     // left, top, width, height in the texture (0-1)
    this.turn = attr('aTurn', 2); // angle (clockwise), opacity
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { atlas: { value: null }, screen: { value: new THREE.Vector2(1, 1) } },
      vertexShader: `
        attribute vec4 aBox; attribute vec4 aUv; attribute vec2 aTurn;
        uniform vec2 screen; varying vec2 vUv; varying float vA;
        void main() {
          vec2 p = vec2(position.x, -position.y) * aBox.zw; // px, y down
          float c = cos(aTurn.x), s = sin(aTurn.x);
          p = aBox.xy + vec2(p.x * c - p.y * s, p.x * s + p.y * c);
          vUv = aUv.xy + vec2(uv.x, 1.0 - uv.y) * aUv.zw; vA = aTurn.y;
          gl_Position = vec4(p.x / screen.x * 2.0 - 1.0, 1.0 - p.y / screen.y * 2.0, 0.0, 1.0);
        }`,
      // the texture holds finished screen colours: no conversion
      fragmentShader: `
        uniform sampler2D atlas; varying vec2 vUv; varying float vA;
        void main() { gl_FragColor = texture2D(atlas, vUv, -0.5) * vA; }`,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, max);
    const id = new THREE.Matrix4();
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, id);
    this.mesh.frustumCulled = false; this.mesh.count = 0;
    this.scene.add(this.mesh);
    this.cells = new Map();
  }
  /** items: [{key, w, h, draw(ctx)}], sizes in px at scale 1; draw works in a w x h box from 0, 0. */
  build(items) {
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const width = Math.min(ATLAS_W, this.renderer.capabilities.maxTextureSize);
    const list = [{ key: 'line', w: 4, h: 4, draw: (g) => { g.fillStyle = '#111'; g.fillRect(-PAD, -PAD, 4 + 2 * PAD, 4 + 2 * PAD); } }, ...items];
    let k = dpr * 1.25, cells, packed; // names are drawn at up to 15 px from 12 px type
    for (;;) {
      cells = list.map((i) => ({ w: Math.ceil((i.w + 2 * PAD) * k) + 2, h: Math.ceil((i.h + 2 * PAD) * k) + 2 }));
      packed = pack(cells, width);
      if (packed.height <= width || k < 0.6) break;
      k *= 0.85;
    }
    const c = document.createElement('canvas');
    c.width = width; c.height = Math.max(1, packed.height);
    const g = c.getContext('2d');
    this.cells.clear();
    list.forEach((item, i) => {
      const [x, y] = packed.at[i], w = (item.w + 2 * PAD) * k, h = (item.h + 2 * PAD) * k;
      g.save();
      g.beginPath(); g.rect(x, y, cells[i].w - 2, cells[i].h - 2); g.clip();
      g.translate(x + PAD * k, y + PAD * k); g.scale(k, k);
      item.draw(g);
      g.restore();
      this.cells.set(item.key, { w: item.w, h: item.h, uv: [x / width, y / c.height, w / width, h / c.height] });
    });
    this.mat.uniforms.atlas.value?.dispose();
    const t = new THREE.CanvasTexture(c);
    t.flipY = false; t.premultiplyAlpha = true; t.colorSpace = THREE.NoColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 2;
    this.mat.uniforms.atlas.value = t;
  }
  begin() { this.n = 0; }
  _add(uv, x, y, w, h, turn, alpha) {
    if (this.n >= this.max) return;
    this.box.setXYZW(this.n, x, y, w, h); this.uv.setXYZW(this.n, ...uv); this.turn.setXY(this.n, turn, alpha);
    this.n++;
  }
  /** The name `key`, its centre at (x, y) px on screen. */
  put(key, x, y, scale = 1, turn = 0, alpha = 1) {
    const c = this.cells.get(key);
    if (c) this._add(c.uv, x, y, (c.w + 2 * PAD) * scale, (c.h + 2 * PAD) * scale, turn, alpha);
  }
  /** A thin line between two points on screen. */
  line(x0, y0, x1, y1) {
    const [u, v, uw, uh] = this.cells.get('line').uv;
    this._add([u + uw / 2, v + uh / 2, 0, 0], (x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0), 1, Math.atan2(y1 - y0, x1 - x0), 1);
  }
  /** Draw over the map just rendered; width, height: the screen in the px the names were placed in. */
  render(width, height) {
    if (!this.n) return;
    this.mesh.count = this.n;
    for (const a of [this.box, this.uv, this.turn]) a.needsUpdate = true;
    this.mat.uniforms.screen.value.set(width, height);
    const auto = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.render(this.scene, this.camera);
    this.renderer.autoClear = auto;
  }
}

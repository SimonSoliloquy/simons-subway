// AR view: the phone's camera with the subway stations pinned where they really are.
//
// Street level, step one: every station near you floats over the street as a label with its route
// bullets and how far it is, on a pin that comes down to the station (or to each of its entrances,
// when data/entrances.json has been built). The phone's own sensors place them: GPS for where you
// stand, the compass and motion sensors for where the camera points. No server, no API key, no
// account; it runs in the browser (Safari, Chrome) and in the store apps' web view.
//
// Where you stand: GPS by default, or tap "Pin me" and put the dot on the map where you are standing
// (main.js shows the map for that); a pin beats GPS between tall buildings, and the compass still
// gives the direction the camera points.
//
// Accuracy, as asked: approximate but real. Positions are true geography (the same projection as
// "Nearest station"); GPS is good to roughly 5–30 m outdoors (worse between tall buildings), and the
// compass to roughly 5–20°. Steel and traffic pull the compass, so a sideways drag on the view turns
// every pin by hand to line one up with the street; that trim is kept until the AR view closes.
//
// X-ray: the live trains near you, drawn where they run under the street or up on the El (xray.js).
// The X-ray button turns them on and off.
import * as THREE from 'three';
import * as native from './native.js';
import { createXRay } from './xray.js';

// NYC magnetic declination, 2026 (NOAA WMM): about 12.7° west. The phones' compasses give magnetic
// north; the map is true north.
export const DECLINATION = -12.7;
const EYE = 1.6;                // m: phone above the pavement
const RADIUS_KM = 1.6;          // stations within this distance get a label
const MAX_LABELS = 12;
const ENTRANCE_KM = 0.45;       // entrances within this distance get their own ring
const LONG_FOV = 65;            // degrees across the long side of a phone's main camera picture (approximate)
const LABEL_PX = 46;            // label height on screen, CSS px
const DEG = Math.PI / 180;

// ---------- pure helpers (tested in test/ar.test.mjs) ----------
/** lat/lon -> the map's km projection (subway.json's origin: [LAT0, LON0, KX, KZ]); +x east, +z south. */
export function toMap(lat, lon, origin) {
  const [LAT0, LON0, KX, KZ] = origin;
  return { x: (lon - LON0) * KX, z: -(lat - LAT0) * KZ };
}
/** Distance in metres and compass bearing (degrees from true north, clockwise) between map points. */
export function distanceBearing(from, to) {
  const dx = (to.x - from.x) * 1000, dz = (to.z - from.z) * 1000;
  return { m: Math.hypot(dx, dz), bearing: ((Math.atan2(dx, -dz) / DEG) + 360) % 360 };
}
export function fmtDistance(m) {
  if (m < 995) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return `${(m / 1000).toFixed(1)} km`;
}
/**
 * Vertical field of view (degrees) of the camera picture as shown on screen with object-fit: cover.
 * video: the stream's size as the phone delivers it; screen: the view's size.
 */
export function coverFov(videoW, videoH, screenW, screenH, longFov = LONG_FOV) {
  const t = Math.tan((longFov * DEG) / 2);
  const tv = videoH >= videoW ? t : t * (videoH / videoW); // tan(half the video's vertical FOV)
  const scale = Math.max(screenW / videoW, screenH / videoH);
  return (2 * Math.atan(tv * screenH / (videoH * scale))) / DEG;
}
/** The smallest signed angle from a to b, degrees in (-180, 180]. */
export const angleDiff = (a, b) => { const d = ((b - a) % 360 + 540) % 360 - 180; return d === -180 ? 180 : d; };
/**
 * iPhone: the orientation event's alpha starts from wherever the phone pointed; webkitCompassHeading
 * says where north is. Returns what to add to alpha so it counts from magnetic north (W3C absolute alpha).
 */
export const iosAlphaOffset = (alpha, compassHeading) => ((360 - compassHeading) - alpha + 720) % 360;
/**
 * The stations to label: within radius of the user, nearest first, at most max.
 * places: [{id, x, z, ...}] in map km (true geography).
 */
export function nearbyPlaces(places, user, radiusKm = RADIUS_KM, max = MAX_LABELS) {
  return places.map((p) => ({ p, ...distanceBearing(user, p) }))
    .filter((r) => r.m <= radiusKm * 1000)
    .sort((a, b) => a.m - b.m).slice(0, max);
}
/** Elevation (degrees) a label floats at: higher up close, nearer the horizon far away. */
export const labelElevation = (m) => Math.max(2.5, Math.min(14, 14 - 4.2 * Math.log10(Math.max(30, m) / 30)));

// ---------- device orientation -> camera ----------
// The W3C device frame to three.js (the method of three's old DeviceOrientationControls):
// world +x east, +y up, -z north.
const _euler = new THREE.Euler(), _q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)), _q0 = new THREE.Quaternion(), _zee = new THREE.Vector3(0, 0, 1);
export function orientationQuaternion(q, alphaDeg, betaDeg, gammaDeg, screenDeg) {
  _euler.set(betaDeg * DEG, alphaDeg * DEG, -gammaDeg * DEG, 'YXZ');
  q.setFromEuler(_euler);
  q.multiply(_q1);
  q.multiply(_q0.setFromAxisAngle(_zee, -screenDeg * DEG));
  return q;
}

// ---------- the view ----------
/**
 * places: [{id, name, x, z, routes: [{label, color, text}], ada}] (x, z: map km, true geography);
 * origin: subway.json's origin; onOpen(id): a label was tapped (show that station on the map).
 */
export function createAR({ places, origin, onOpen, onClose, onPinRequest, getTrains, colorOf, hasLiveData }) {
  let root, video, canvas, renderer, scene, camera, statusEl, hintEl, guideEl;
  let stream = null, stopWatch = null, raf = 0, active = false;
  let user = null, acc = 0;            // map km; GPS accuracy, m
  let gps = null;                      // the last GPS fix (map km), kept while a pin is in use
  let pinned = false, pinning = false; // where you stand came from the map / the map is open to set it
  let orient = null;                   // {alpha, beta, gamma} with alpha from true north
  let iosOffset = null;                // smoothed, degrees
  let trim = 0;                        // degrees the user turned the pins by hand
  let entrances = [];                  // [{station, x, z, kind}] when built
  let nearest = null;                  // the nearest station, from the last position
  let xray = null;                     // the X-ray layer (trains under the street), when getTrains is given
  const target = new THREE.Quaternion();
  const labels = new Map();            // place id -> {sprite, pin, rings, key}
  const group = new THREE.Group();

  const supported = () => !!(navigator.mediaDevices?.getUserMedia) && ('DeviceOrientationEvent' in window);

  function build() {
    root = document.createElement('div');
    root.id = 'ar';
    root.innerHTML = `
      <video playsinline muted autoplay></video>
      <canvas></canvas>
      <div class="ar-top">
        <button class="ar-close act" type="button">Map</button>
        <div class="ar-status">Starting the camera…</div>
        <button class="ar-pin act" type="button">Pin me</button>
      </div>
      <button class="ar-xray act on" type="button" aria-pressed="true" hidden>X-ray</button>
      <div class="ar-xnote" hidden></div>
      <div class="ar-guide" hidden></div>
      <div class="ar-hint">Pins off? Tap Pin me to show where you're standing, or drag sideways to turn them.</div>`;
    document.body.append(root);
    video = root.querySelector('video');
    canvas = root.querySelector('canvas');
    statusEl = root.querySelector('.ar-status');
    hintEl = root.querySelector('.ar-hint');
    guideEl = root.querySelector('.ar-guide');
    root.querySelector('.ar-close').addEventListener('click', () => close());
    root.querySelector('.ar-pin').addEventListener('click', () => startPin());
    const xrayBtn = root.querySelector('.ar-xray');
    xrayBtn.addEventListener('click', () => {
      if (!xray) return;
      xray.visible = !xray.visible;
      xrayBtn.classList.toggle('on', xray.visible);
      xrayBtn.setAttribute('aria-pressed', String(xray.visible));
      if (!xray.visible) xnote('');
    });
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    scene = new THREE.Scene();
    scene.add(group);
    camera = new THREE.PerspectiveCamera(60, 1, 0.5, 5000);
    if (getTrains && colorOf) { xray = createXRay(scene, colorOf, EYE); xrayBtn.hidden = false; }
    // one finger sideways: turn every pin by hand (compass trim); a tap: open that station
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, trim, moved: false }; canvas.setPointerCapture?.(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 8) drag.moved = true;
      if (drag.moved) { trim = drag.trim - (dx / innerWidth) * camera.fov * camera.aspect; hintEl.hidden = true; }
    });
    canvas.addEventListener('pointerup', (e) => {
      if (drag && !drag.moved) tap(e.clientX, e.clientY);
      drag = null;
    });
    addEventListener('resize', resize);
    // the camera and precise location stop when the app or tab goes to the background
    document.addEventListener('visibilitychange', () => { if (document.hidden) close(); });
  }

  function resize() {
    if (!renderer) return;
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    if (video.videoWidth) camera.fov = coverFov(video.videoWidth, video.videoHeight, innerWidth, innerHeight);
    camera.updateProjectionMatrix();
    const s = (LABEL_PX / innerHeight) * 2 * Math.tan((camera.fov * DEG) / 2);
    for (const l of labels.values()) l.sprite.scale.set(s * l.aspect, s, 1);
  }

  // ---------- sensors ----------
  const onOrient = (e) => {
    if (e.alpha == null) return;
    let alpha = e.alpha;
    if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) {
      // iPhone: alpha is relative; keep a smoothed offset to magnetic north
      const off = iosAlphaOffset(e.alpha, e.webkitCompassHeading);
      // smoothed; a big jump (the phone turned to landscape) is taken at once
      iosOffset = iosOffset == null || Math.abs(angleDiff(iosOffset, off)) > 45 ? off : (iosOffset + 0.1 * angleDiff(iosOffset, off) + 360) % 360;
      alpha = e.alpha + iosOffset;
    } else if (!(e.absolute || e.type === 'deviceorientationabsolute')) return; // no north to go by
    // magnetic -> true north (heading = 360 - alpha, true = magnetic + declination)
    orient = { alpha: alpha - DECLINATION, beta: e.beta, gamma: e.gamma };
  };
  const ORIENT_EVENT = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
  const onPos = (p) => {
    if (p instanceof Error) { if (!user) statusEl.textContent = p.message; return; }
    gps = toMap(p.lat, p.lon, origin);
    if (pinned) return; // the pin wins
    user = gps;
    acc = p.acc;
    refresh();
  };

  // ---------- labels ----------
  function labelTexture(place, dist) {
    const dpr = 2, h = 46 * dpr, pad = 10 * dpr, b = 30 * dpr, gap = 4 * dpr;
    const cv = document.createElement('canvas'), ctx = cv.getContext('2d');
    const font = (w, s) => `${w} ${s * dpr}px Helvetica Neue, Helvetica, Arial, sans-serif`;
    ctx.font = font(700, 17);
    const nameW = ctx.measureText(place.name).width;
    ctx.font = font(500, 14);
    const distW = ctx.measureText(dist).width;
    const routes = place.routes.slice(0, 8);
    const bulletsW = routes.length * (b + gap);
    const w = Math.ceil(pad + bulletsW + Math.max(nameW, distW) + pad + 4 * dpr);
    cv.width = w; cv.height = h;
    ctx.fillStyle = 'rgba(255,255,255,0.93)';
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(0, 0, w, h, 8 * dpr); else ctx.rect(0, 0, w, h); ctx.fill();
    let x = pad;
    for (const r of routes) {
      ctx.fillStyle = r.color;
      ctx.beginPath(); ctx.arc(x + b / 2, h / 2, b / 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = r.text;
      ctx.font = font(700, r.label.length > 1 ? 13 : 18);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(r.label, x + b / 2, h / 2 + dpr);
      x += b + gap;
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#111'; ctx.font = font(700, 17);
    ctx.fillText(place.name, x + 2 * dpr, h * 0.47);
    ctx.fillStyle = '#555'; ctx.font = font(500, 14);
    ctx.fillText(dist, x + 2 * dpr, h * 0.86);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return { tex, aspect: w / h };
  }

  const ringGeo = new THREE.RingGeometry(1.6, 2.4, 40).rotateX(-Math.PI / 2);
  const pinMat = new THREE.LineBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.75, depthTest: false });

  function refresh() {
    if (!user) return;
    const near = nearbyPlaces(places, user);
    nearest = near[0] || null;
    const where = pinned ? 'pinned on the map' : `GPS ±${Math.max(5, Math.round(acc))} m`;
    statusEl.textContent = near.length
      ? `${near.length} station${near.length > 1 ? 's' : ''} near you · ${where}`
      : 'No subway station within 1.6 km of you.';
    const keep = new Set();
    const s = (LABEL_PX / innerHeight) * 2 * Math.tan((camera.fov * DEG) / 2);
    near.forEach(({ p, m }, rank) => {
      keep.add(p.id);
      const dist = fmtDistance(m);
      let l = labels.get(p.id);
      if (!l) {
        l = { sprite: new THREE.Sprite(new THREE.SpriteMaterial({ sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true })), rings: [], key: '' };
        l.pin = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), pinMat);
        l.sprite.userData.id = p.id;
        group.add(l.sprite, l.pin);
        labels.set(p.id, l);
      }
      if (l.key !== dist) {
        l.key = dist;
        l.sprite.material.map?.dispose();
        const { tex, aspect } = labelTexture(p, dist);
        l.sprite.material.map = tex; l.sprite.material.needsUpdate = true;
        l.aspect = aspect;
        l.sprite.scale.set(s * aspect, s, 1);
      }
      l.sprite.renderOrder = 100 + MAX_LABELS - rank; // nearer on top
      // anchor: the station, or its nearest entrance when entrances are known
      const ents = entrances.filter((e) => p.ids.has(e.station));
      const anchor = ents.length ? ents.reduce((a, e) => (distanceBearing(user, e).m < distanceBearing(user, a).m ? e : a)) : p;
      const ax = (anchor.x - user.x) * 1000, az = (anchor.z - user.z) * 1000, am = Math.hypot(ax, az);
      const y = Math.tan(labelElevation(am) * DEG) * am;
      l.sprite.position.set(ax, y, az);
      l.pin.geometry.setFromPoints([new THREE.Vector3(ax, -EYE, az), new THREE.Vector3(ax, y, az)]);
      // a ring on the pavement at each entrance close by (or at the station itself)
      const spots = (ents.length ? ents : [p]).filter((e) => distanceBearing(user, e).m < ENTRANCE_KM * 1000);
      while (l.rings.length < spots.length) {
        const r = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide }));
        group.add(r); l.rings.push(r);
      }
      l.rings.forEach((r, i) => {
        const e = spots[i];
        r.visible = !!e;
        if (!e) return;
        r.position.set((e.x - user.x) * 1000, -EYE, (e.z - user.z) * 1000);
        r.material.color.set(e.kind === 1 ? '#155e9b' : p.routes[0]?.color || '#111'); // elevators in accessibility blue
      });
    });
    clearLabels(keep);
  }
  function clearLabels(keep) {
    for (const [id, l] of labels) {
      if (keep.has(id)) continue;
      l.sprite.material.map?.dispose(); l.sprite.material.dispose();
      for (const r of l.rings) { group.remove(r); r.material.dispose(); }
      group.remove(l.sprite, l.pin); l.pin.geometry.dispose();
      labels.delete(id);
    }
  }

  // labels that cover each other: the farther one moves up
  const _a = new THREE.Vector3();
  function declutter() {
    const boxes = [];
    const list = [...labels.values()].sort((a, b) => b.sprite.renderOrder - a.sprite.renderOrder);
    for (const l of list) {
      l.sprite.center.set(0.5, 0);
      _a.copy(l.sprite.position).project(camera);
      if (_a.z > 1) continue; // behind
      const w = (l.aspect * LABEL_PX) / innerWidth * 2, h = LABEL_PX / innerHeight * 2;
      let y = _a.y;
      for (let i = 0; i < 6; i++) {
        const hit = boxes.find((b) => Math.abs(b.x - _a.x) < (b.w + w) / 2 && y < b.y + b.h && y + h > b.y);
        if (!hit) break;
        y = hit.y + hit.h + 0.01;
      }
      l.sprite.center.y = -(y - _a.y) / h;
      boxes.push({ x: _a.x, y, w, h });
    }
  }

  // which way to turn for the nearest station, when it is off screen
  function guide() {
    const first = nearest;
    if (!first || !orient) { guideEl.hidden = true; return; }
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const heading = (Math.atan2(fwd.x, -fwd.z) / DEG + 360) % 360;
    const d = angleDiff(heading, first.bearing);
    const half = (camera.fov * camera.aspect) / 2;
    if (Math.abs(d) < half * 0.8) { guideEl.hidden = true; return; }
    guideEl.hidden = false;
    guideEl.textContent = `${d < 0 ? '← ' : ''}Nearest: ${first.p.name}, ${fmtDistance(first.m)}${d > 0 ? ' →' : ''}`;
  }

  const _turn = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
  function frame() {
    raf = requestAnimationFrame(frame);
    if (orient) {
      const screenDeg = screen.orientation?.angle ?? window.orientation ?? 0;
      orientationQuaternion(target, orient.alpha, orient.beta, orient.gamma, screenDeg);
      // the hand trim turns the world, i.e. the camera the other way
      target.premultiply(_turn.setFromAxisAngle(_up, -trim * DEG));
      camera.quaternion.slerp(target, 0.3);
    }
    declutter();
    guide();
    if (xray?.visible) { if (user) drawTrains(); else xnote('X-ray: waiting for your location.'); }
    renderer.render(scene, camera);
  }

  // X-ray: any failure is said on screen, never swallowed
  let xnoteEl = null, xrayError = null;
  function xnote(text) {
    xnoteEl ||= root.querySelector('.ar-xnote');
    if (xnoteEl.textContent !== text) xnoteEl.textContent = text;
    xnoteEl.hidden = !text;
  }
  function drawTrains() {
    if (xrayError) return;
    try {
      const trains = getTrains(user);
      xray.update(trains, user);
      xnote(hasLiveData?.() === false ? 'X-ray: no live train data right now.' : trains.length ? '' : 'X-ray: no trains within 1.2 km right now.');
    } catch (err) {
      xrayError = err;
      xray.clear();
      xnote(`X-ray stopped: ${err?.message || err}`);
      console.error('X-ray view failed', err);
    }
  }

  async function loadEntrances() {
    try {
      const base = import.meta.env?.BASE_URL ?? '/';
      const r = await fetch(base + 'data/entrances.json');
      if (!r.ok) return;
      const d = await r.json();
      entrances = d.entrances.map(([station, x, z, kind]) => ({ station, x, z, kind }));
      refresh();
    } catch { /* not built yet: pins go to the stations */ }
  }

  let opening = null;
  function open() {
    // a second tap while the permission or camera prompt is up must not start a second camera
    if (active) return Promise.resolve();
    if (!opening) opening = start().finally(() => { opening = null; });
    return opening;
  }
  async function start() {
    if (!supported()) throw new Error('This phone or browser cannot show the AR view.');
    // iPhone: motion access must be asked inside the tap
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      const ok = await DeviceOrientationEvent.requestPermission().catch(() => 'denied');
      if (ok !== 'granted') throw new Error('The AR view needs motion and orientation access.');
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    } catch (err) {
      throw new Error(err?.name === 'NotAllowedError' ? 'The AR view needs the camera. Allow it for Simon\'s Subway and try again.' : 'Could not start the camera.');
    }
    if (!root) build();
    root.hidden = false;
    document.body.classList.add('ar-on');
    active = true;
    trim = 0; iosOffset = null; orient = null; user = null; nearest = null; gps = null; pinned = false; pinning = false;
    clearLabels(new Set());
    hintEl.hidden = false;
    video.srcObject = stream;
    video.onloadedmetadata = resize;
    video.play().catch(() => {});
    resize();
    statusEl.textContent = 'Finding you…';
    addEventListener(ORIENT_EVENT, onOrient);
    stopWatch = native.watchPosition(onPos);
    loadEntrances();
    frame();
    setTimeout(() => { if (active && !orient) statusEl.textContent = 'No compass reading. Try moving the phone in a figure 8.'; }, 4000);
  }

  function close() {
    if (!active) return;
    active = false;
    pinning = false;
    cancelAnimationFrame(raf);
    removeEventListener(ORIENT_EVENT, onOrient);
    stopWatch?.(); stopWatch = null;
    for (const t of stream?.getTracks() || []) t.stop();
    stream = null;
    video.srcObject = null;
    root.hidden = true;
    document.body.classList.remove('ar-on');
    xray?.clear();
    xrayError = null;
    if (xnoteEl) xnote('');
    onClose?.();
  }

  // ---------- pin where you stand ----------
  // The AR view steps aside (camera kept on) while main.js shows the map with a dot to place.
  function startPin() {
    if (!active || pinning) return;
    pinning = true;
    cancelAnimationFrame(raf);
    root.hidden = true;
    onPinRequest?.(user || gps);
  }
  /** Where you stand, from the map (true km), or null to keep what there was. */
  function endPin(at) {
    if (!pinning) return;
    pinning = false;
    if (at) { user = { x: at.x, z: at.z }; pinned = true; acc = 0; hintEl.hidden = true; }
    root.hidden = false;
    refresh();
    frame();
  }

  const _ray = new THREE.Raycaster(), _ndc = new THREE.Vector2();
  function tap(x, y) {
    _ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
    _ray.setFromCamera(_ndc, camera);
    const hit = _ray.intersectObjects([...labels.values()].map((l) => l.sprite))[0];
    if (!hit) return;
    const id = hit.object.userData.id;
    close();
    onOpen?.(id);
  }

  return { open, close, endPin, supported, get active() { return active; }, get pinning() { return pinning; } };
}

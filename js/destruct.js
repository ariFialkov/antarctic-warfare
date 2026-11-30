// Impact and destruction effects: bullet holes, scorch marks, dents in baked meshes, flying debris,
// breakable props, hits on vehicles, and bespoke set-pieces such as the Huddle City Ferris wheel.
import * as THREE from '../vendor/three.module.min.js';
import { Kit, bakedMat } from './kit.js';
import { clamp, lerp } from './data.js';
import { audio } from './audio.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _d = new THREE.Object3D(), _q = new THREE.Quaternion(), _col = new THREE.Color(), Z = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0), ZERO = new THREE.Matrix4().makeScale(0, 0, 0), _ray = new THREE.Raycaster();
const NEAR = 170; // effects further than this from the camera are skipped

function tex(size, draw) { const cv = document.createElement('canvas'); cv.width = cv.height = size; draw(cv.getContext('2d'), size); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; }
const holeTex = () => tex(64, (c, s) => { for (let i = 0; i < 14; i++) { const a = i * 2.4, d = 4 + (i * 29 % 13), r = 5 + (i * 37 % 9), x = s / 2 + Math.cos(a) * d, y = s / 2 + Math.sin(a) * d, g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.6, 'rgba(236,244,252,0.75)'); g.addColorStop(1, 'rgba(200,220,240,0)'); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 6.3); c.fill(); } for (let i = 0; i < 9; i++) { const a = i * 0.7 + 0.3, d = 20 + (i * 17 % 9); c.fillStyle = 'rgba(246,250,255,0.85)'; c.beginPath(); c.arc(s / 2 + Math.cos(a) * d, s / 2 + Math.sin(a) * d, 1.2 + (i % 3), 0, 6.3); c.fill(); } });
const scorchTex = () => tex(128, (c, s) => { const g = c.createRadialGradient(s / 2, s / 2, 3, s / 2, s / 2, s / 2); g.addColorStop(0, 'rgba(14,16,24,0.85)'); g.addColorStop(0.3, 'rgba(30,34,46,0.6)'); g.addColorStop(0.65, 'rgba(60,70,90,0.22)'); g.addColorStop(1, 'rgba(60,70,90,0)'); c.fillStyle = g; c.fillRect(0, 0, s, s); for (let i = 0; i < 22; i++) { const a = i * 2.4, d = 14 + (i * 53 % 30), r = 5 + (i * 31 % 9), q = c.createRadialGradient(s / 2 + Math.cos(a) * d, s / 2 + Math.sin(a) * d, 0, s / 2 + Math.cos(a) * d, s / 2 + Math.sin(a) * d, r); q.addColorStop(0, 'rgba(18,20,30,0.4)'); q.addColorStop(1, 'rgba(18,20,30,0)'); c.fillStyle = q; c.fillRect(0, 0, s, s); } });

// ray against one baked object's own triangles (index range recorded by the Kit), in world space
function rayObj(mesh, obj, o, dir, maxT) {
  const P = mesh.geometry.attributes.position.array, I = mesh.geometry.index.array, ox = o.x - mesh.position.x, oy = o.y - mesh.position.y, oz = o.z - mesh.position.z;
  let best = maxT, hit = null;
  for (let i = obj.i0; i < obj.i1; i += 3) {
    const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, ax = P[a], ay = P[a + 1], az = P[a + 2], e1x = P[b] - ax, e1y = P[b + 1] - ay, e1z = P[b + 2] - az, e2x = P[c] - ax, e2y = P[c + 1] - ay, e2z = P[c + 2] - az;
    const px = dir.y * e2z - dir.z * e2y, py = dir.z * e2x - dir.x * e2z, pz = dir.x * e2y - dir.y * e2x, det = e1x * px + e1y * py + e1z * pz; if (det > -1e-7 && det < 1e-7) continue;
    const inv = 1 / det, tx = ox - ax, ty = oy - ay, tz = oz - az, u = (tx * px + ty * py + tz * pz) * inv; if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (dir.x * qx + dir.y * qy + dir.z * qz) * inv; if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv; if (t > 0.01 && t < best) { best = t; hit = hit || {}; hit.t = t; hit.vi = I[i]; hit.nx = e1y * e2z - e1z * e2y; hit.ny = e1z * e2x - e1x * e2z; hit.nz = e1x * e2y - e1y * e2x; }
  }
  if (!hit) return null; const l = Math.hypot(hit.nx, hit.ny, hit.nz) || 1, s = (hit.nx * dir.x + hit.ny * dir.y + hit.nz * dir.z) > 0 ? -1 / l : 1 / l; hit.nx *= s; hit.ny *= s; hit.nz *= s; return hit;
}

export class Fx {
  constructor(game) {
    this.game = game; const s = game.scene;
    const mk = (n, map) => { const m = new THREE.InstancedMesh(new THREE.CircleGeometry(0.5, 14), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), n); m.frustumCulled = false; for (let i = 0; i < n; i++) m.setMatrixAt(i, ZERO); s.add(m); return { m, n, i: 0 }; };
    this.holes = mk(260, holeTex()); this.scorch = mk(70, scorchTex()); this.decalMat = this.holes.m.material; this.scorchMat = this.scorch.m.material; this.decalGeo = this.holes.m.geometry;
    this.chunkMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), 160); this.chunkMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(160 * 3).fill(1), 3); this.chunkMesh.frustumCulled = false; this.chunkMesh.count = 0; this.chunkMesh.castShadow = true; s.add(this.chunkMesh);
    this.chunks = []; this.vehDecals = [];
    // carved craters: replacement triangles for every bite taken out of a baked mesh live in one growing buffer
    const CAP = 240000, cg = new THREE.BufferGeometry(); this.cr = { P: new Float32Array(CAP * 3), N: new Float32Array(CAP * 3), C: new Float32Array(CAP * 3), n: 0, cap: CAP, geo: cg };
    cg.setAttribute('position', new THREE.BufferAttribute(this.cr.P, 3)); cg.setAttribute('normal', new THREE.BufferAttribute(this.cr.N, 3)); cg.setAttribute('color', new THREE.BufferAttribute(this.cr.C, 3)); cg.setDrawRange(0, 0);
    const cm = new THREE.Mesh(cg, bakedMat); cm.frustumCulled = false; cm.castShadow = true; cm.receiveShadow = true; s.add(cm);
    this.lumps = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), new THREE.MeshLambertMaterial({ color: 0xf4f9ff, flatShading: true }), 360); this.lumps.frustumCulled = false; this.lumps.castShadow = true; for (let i = 0; i < 360; i++) this.lumps.setMatrixAt(i, ZERO); this.lumpI = 0; s.add(this.lumps);
  }
  near(p) { const c = this.game.camera.position; return (p.x - c.x) ** 2 + (p.z - c.z) ** 2 < NEAR * NEAR; }
  decal(pool, p, n, size) { _d.position.copy(p).addScaledVector(n, 0.035); _d.quaternion.setFromUnitVectors(Z, n); _d.rotateZ(Math.random() * 6.283); _d.scale.setScalar(size); _d.updateMatrix(); pool.m.setMatrixAt(pool.i, _d.matrix); pool.i = (pool.i + 1) % pool.n; pool.m.instanceMatrix.needsUpdate = true; }
  debris(p, n, count, col, speed = 5, size = 0.16) {
    for (let i = 0; i < count && this.chunks.length < 158; i++) this.chunks.push({ x: p.x + n.x * 0.2, y: p.y + n.y * 0.2, z: p.z + n.z * 0.2, vx: n.x * speed * 0.6 + (Math.random() - 0.5) * speed, vy: n.y * speed * 0.6 + Math.random() * speed, vz: n.z * speed * 0.6 + (Math.random() - 0.5) * speed, rx: Math.random() * 6, ry: Math.random() * 6, av: (Math.random() - 0.5) * 14, life: 3 + Math.random() * 2, s: size * (0.6 + Math.random() * 1.1), col });
  }
  colorAt(mesh, vi) { const C = mesh.geometry.attributes.color.array; return _col.setRGB(C[vi * 3], C[vi * 3 + 1], C[vi * 3 + 2]).getHex(THREE.LinearSRGBColorSpace) ; }
  // push nearby vertices of a baked mesh inwards and soot them: a real dent, not a sticker
  dent(mesh, p, n, radius, depth) {
    const g = mesh.geometry, P = g.attributes.position.array, C = g.attributes.color.array, lx = p.x - mesh.position.x, ly = p.y - mesh.position.y, lz = p.z - mesh.position.z, r2 = radius * radius; let any = false;
    for (let i = 0; i < P.length; i += 3) { const dx = P[i] - lx; if (dx > radius || dx < -radius) continue; const dy = P[i + 1] - ly, dz = P[i + 2] - lz, d2 = dx * dx + dy * dy + dz * dz; if (d2 > r2) continue; const f = 1 - Math.sqrt(d2) / radius, k = f * depth; P[i] -= n.x * k + dx * f * 0.12; P[i + 1] -= n.y * k * 0.6 + f * depth * 0.25; P[i + 2] -= n.z * k + dz * f * 0.12; const s = 1 - f * 0.6; C[i] *= s; C[i + 1] *= s; C[i + 2] *= s; any = true; }
    if (any) { g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; }
    return any;
  }
  // Take a 3D bite out of a baked object. Triangles near the hit are removed from the object and replaced by
  // finely subdivided copies whose vertices are pushed inwards into a ragged bowl, darkened inside, with a snowy lip.
  carve(mesh, obj, hit, n, R, D) {
    const cr = this.cr, g = mesh.geometry, P = g.attributes.position.array, C = g.attributes.color.array, I = g.index.array, ox = mesh.position.x, oy = mesh.position.y, oz = mesh.position.z, hx = hit.x - ox, hy = hit.y - oy, hz = hit.z - oz, start = cr.n; let touched = 0;
    const hash = (x, y, z) => { const q = Math.sin(Math.round(x * 50) * 12.9898 + Math.round(y * 50) * 78.233 + Math.round(z * 50) * 37.719) * 43758.5453; return q - Math.floor(q); };
    const put = v => { const dx = v[0] - hx, dy = v[1] - hy, dz = v[2] - hz, d = Math.hypot(dx, dy, dz), o = cr.n * 3; let x = v[0], y = v[1], z = v[2], r = v[3], gg = v[4], b = v[5];
      if (d < R * 1.2) { const nz = hash(x, y, z);
        if (d < R) { const f = 1 - d / R, wl = Math.min(1, f / 0.26), wall = wl * wl * (3 - 2 * wl), k = D * wall * (0.7 + 0.3 * Math.sin(f * 1.5708)) * (0.72 + 0.56 * nz), tt = Math.min(1, f / 0.16), sh = 1 - 0.6 * tt * tt * (3 - 2 * tt), j = R * 0.11 * wall;
          x -= n.x * k + (hash(y, z, x) - 0.5) * j; y -= n.y * k + (hash(z, x, y) - 0.5) * j; z -= n.z * k + (hash(x, z, y) - 0.5) * j; r *= sh * 0.96; gg *= sh; b *= Math.min(1, sh * 1.12); }
        const rim = 1 - Math.abs(d - R) / (R * 0.22); if (rim > 0) { const lift = rim * R * 0.07 * (0.4 + nz), w = rim * (0.35 + 0.5 * nz); x += n.x * lift; y += n.y * lift; z += n.z * lift; r += (0.96 - r) * w; gg += (0.975 - gg) * w; b += (1 - b) * w; } }
      cr.P[o] = x + ox; cr.P[o + 1] = y + oy; cr.P[o + 2] = z + oz; cr.C[o] = r; cr.C[o + 1] = gg; cr.C[o + 2] = b; cr.n++; };
    const out = (a, b, c) => { if (cr.n + 3 > cr.cap) return; const o = cr.n * 3; put(a); put(b); put(c); const p = cr.P, ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2], vx = p[o + 6] - p[o], vy = p[o + 7] - p[o + 1], vz = p[o + 8] - p[o + 2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nzz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nzz) || 1; nx /= l; ny /= l; nzz /= l; for (let k = 0; k < 9; k += 3) { cr.N[o + k] = nx; cr.N[o + k + 1] = ny; cr.N[o + k + 2] = nzz; } };
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, (a[3] + b[3]) / 2, (a[4] + b[4]) / 2, (a[5] + b[5]) / 2], len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    // split the longest edge until pieces are small enough near the hit; keeps slivers from staying slivers
    const sub = (a, b, c, lv) => { const lab = len(a, b), lbc = len(b, c), lca = len(c, a), e = Math.max(lab, lbc, lca), dc = Math.hypot((a[0] + b[0] + c[0]) / 3 - hx, (a[1] + b[1] + c[1]) / 3 - hy, (a[2] + b[2] + c[2]) / 3 - hz);
      if (lv < 18 && e > R * 0.4 && dc < R * 1.22 + e * 0.5) { if (lab >= lbc && lab >= lca) { const m = mid(a, b); sub(a, m, c, lv + 1); sub(m, b, c, lv + 1); } else if (lbc >= lca) { const m = mid(b, c); sub(a, b, m, lv + 1); sub(a, m, c, lv + 1); } else { const m = mid(c, a); sub(a, b, m, lv + 1); sub(m, b, c, lv + 1); } } else out(a, b, c); };
    const V = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], C[i * 3], C[i * 3 + 1], C[i * 3 + 2]];
    for (let i = obj.i0; i < obj.i1; i += 3) { const ia = I[i], ib = I[i + 1], ic = I[i + 2]; if (ia === ib) continue; const a = V(ia), b = V(ib), c = V(ic), e = Math.max(len(a, b), len(b, c), len(c, a));
      if (Math.hypot((a[0] + b[0] + c[0]) / 3 - hx, (a[1] + b[1] + c[1]) / 3 - hy, (a[2] + b[2] + c[2]) / 3 - hz) > R * 1.25 + e * 0.67) continue; if (cr.n + 6000 > cr.cap) break;
      sub(a, b, c, 0); I[i] = I[i + 1] = I[i + 2] = 0; touched++; }
    if (!touched) return false;
    g.index.needsUpdate = true; for (const k of ['position', 'normal', 'color']) { const at = cr.geo.attributes[k]; at.addUpdateRange(start * 3, (cr.n - start) * 3); at.needsUpdate = true; } cr.geo.setDrawRange(0, cr.n); (obj.cr = obj.cr || []).push([start, cr.n]); return true;
  }
  // a ring of thrown-up snow lumps around a ground burst
  crater(p, n, R) { for (let i = 0; i < 9; i++) { const a = i * 0.7 + Math.random() * 0.5, d = R * (0.42 + Math.random() * 0.2), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d, sc = R * (0.12 + Math.random() * 0.14); _d.position.set(x, this.game.world.h(x, z) + sc * 0.12, z); _d.rotation.set(Math.random() * 3, Math.random() * 6, Math.random() * 3); _d.scale.set(sc, sc * 0.6, sc); _d.updateMatrix(); this.lumps.setMatrixAt(this.lumpI, _d.matrix); this.lumpI = (this.lumpI + 1) % 360; } this.lumps.instanceMatrix.needsUpdate = true; }
  // a projectile stopped by the world: c is the collider it hit, or null for bare terrain
  impactWorld(p, prev, pr, c) {
    const g = this.game, w = g.world, big = pr.blast >= 2, heavy = big || pr.dmg >= 60;
    const bell = w.nearestLoc(p.x, p.z); if (bell.landmark === 'bell' && Math.hypot(bell.x - p.x, bell.z - p.z) < 6 && p.y > bell.y + 4) { audio.tone(523, 1.4, 'sine', 0.28); audio.tone(1046, 0.9, 'sine', 0.12); audio.tone(784, 1.1, 'triangle', 0.08); }
    if (!this.near(p)) { if (c && c.obj && c.obj.meta && !big) this.damageObj(c.mesh, c.obj, pr.dmg); return; }
    if (!c) { w.normal(p.x, p.z, _n); _a.set(p.x, w.h(p.x, p.z), p.z); if (pr.blast >= 4) { this.decal(this.scorch, _a, _n, pr.blast * 1.1); this.crater(_a, _n, pr.blast * 0.6); this.debris(_a, _n, 8, 0xf4f9ff, 7, 0.22); } else if (!pr.flame) this.decal(this.holes, _a, _n, 0.45 + pr.size * 1.6); return; }
    if (c.obj && c.mesh) {
      _b.copy(p).sub(prev); const len = _b.length() || 1; _b.multiplyScalar(1 / len); _c.copy(prev).addScaledVector(_b, -1.2); const hit = rayObj(c.mesh, c.obj, _c, _b, len + 5);
      if (hit) { const pt = _c.clone().addScaledVector(_b, hit.t), nn = new THREE.Vector3(hit.nx, hit.ny, hit.nz), col = this.colorAt(c.mesh, hit.vi);
        if (heavy && !(c.obj.meta && c.obj.hp <= pr.dmg)) { const R = big ? Math.max(0.55, pr.blast * 0.3) : 0.34, D = Math.min(R * 0.62, 1.15); if (!this.carve(c.mesh, c.obj, pt, nn, R, D)) { if (!this.dent(c.mesh, pt, nn, R * 1.3, D * 0.8)) this.decal(this.holes, pt, nn, R * 1.4); }
          this.debris(pt, nn, big ? Math.min(14, 5 + pr.blast) : 3, col, big ? 8 : 4, big ? 0.1 + pr.blast * 0.02 : 0.09); this.debris(pt, nn, big ? 5 : 1, 0xf4f9ff, 6, 0.15); }
        else if (!pr.flame) { this.decal(this.holes, pt, nn, 0.3 + pr.size * 1.5); this.debris(pt, nn, 2, col, 3.5, 0.08); } }
    }
    if (c.obj && c.obj.meta && !big) this.damageObj(c.mesh, c.obj, pr.dmg);
  }
  impactVehicle(v, p, prev, pr) {
    this.game.hitVehicle(v, pr.blast ? 0 : pr.dmg, pr.owner);
    const big = pr.blast >= 4; if (v.model.kick != null) v.model.kick = Math.max(v.model.kick, big ? 0.7 : 0.12);
    if (!this.near(p)) return; v.model.root.updateMatrixWorld(true); _b.copy(p).sub(prev).normalize(); _c.copy(prev).addScaledVector(_b, -1.5); _ray.set(_c, _b); _ray.far = 14; const hs = _ray.intersectObject(v.model.root, true); const h = hs.find(x => x.object.material !== this.decalMat && x.object.material !== this.scorchMat); if (!h) return;
    _n.copy(h.face.normal).transformDirection(h.object.matrixWorld); if (_n.dot(_b) > 0) _n.negate();
    this.debris(h.point, _n, big ? 9 : 2, big ? 0x38404f : 0xc9ced6, big ? 7 : 3, big ? 0.2 : 0.07);
    const o = h.object, sc = o.scale; if (Math.abs(sc.x - 1) > 0.01 || Math.abs(sc.y - 1) > 0.01 || !o.isMesh || o.isSkinnedMesh) return;
    const m = new THREE.Mesh(this.decalGeo, big ? this.scorchMat : this.decalMat); m.position.copy(o.worldToLocal(_a.copy(h.point).addScaledVector(_n, 0.03))); _c.copy(h.face.normal); m.quaternion.setFromUnitVectors(Z, _c); m.rotateZ(Math.random() * 6); m.scale.setScalar(big ? Math.min(1.6, pr.blast * 0.22) : 0.28 + pr.size); o.add(m);
    this.vehDecals.push(m); if (this.vehDecals.length > 90) { const old = this.vehDecals.shift(); old.parent && old.parent.remove(old); }
  }
  // explosions: break props in range and scorch the ground
  blast(pos, radius, dmg) {
    const g = this.game, w = g.world, cell = 32, x0 = Math.floor((pos.x - radius - 6) / cell), x1 = Math.floor((pos.x + radius + 6) / cell), z0 = Math.floor((pos.z - radius - 6) / cell), z1 = Math.floor((pos.z + radius + 6) / cell);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const a = w.breakGrid.get(i * 10007 + j); if (!a) continue; for (const e of a) { if (e.obj.dead) continue; const d = Math.hypot(e.obj.wx - pos.x, e.obj.wz - pos.z) - e.obj.meta.r; if (d < radius) this.damageObj(e.mesh, e.obj, dmg * (1 - 0.6 * clamp(d / radius, 0, 1))); } }
    if (this.near(pos) && pos.y - w.h(pos.x, pos.z) < 1.2 && w.h(pos.x, pos.z) > 0 && radius >= 4) { w.normal(pos.x, pos.z, _n); _a.set(pos.x, w.h(pos.x, pos.z), pos.z); this.decal(this.scorch, _a, _n, radius * 1.0); this.crater(_a, _n, radius * 0.6); }
  }
  damageObj(mesh, obj, d) { if (obj.dead || (obj.meta.min && d < obj.meta.min)) return; obj.hp -= d; if (obj.hp <= 0) this.destroyObj(mesh, obj); }
  // flatten a prop into a sooty heap, free its colliders, and throw its pieces around
  destroyObj(mesh, obj) {
    const gm = this.game, who = this.lastOwner; if (who && who.isPlayer && gm.mode && gm.mode.onDestroy) { const l = gm.world.nearestLoc(obj.wx, obj.wz); if (Math.hypot(l.x - obj.wx, l.z - obj.wz) < l.R * 1.4) gm.mode.onDestroy('prop', l.f); }
    obj.dead = true; const g = mesh.geometry, P = g.attributes.position.array, C = g.attributes.color.array, by = obj.y; let cx = 0, cy = 0, cz = 0, n = 0; const cols = [];
    for (let i = obj.v0; i < obj.v1; i++) { const o = i * 3; cx += P[o]; cy += P[o + 1]; cz += P[o + 2]; n++; if ((i - obj.v0) % Math.max(1, Math.floor((obj.v1 - obj.v0) / 10)) === 0) cols.push(_col.setRGB(C[o], C[o + 1], C[o + 2]).getHex(THREE.LinearSRGBColorSpace)); }
    cx /= n; cy /= n; cz /= n;
    for (let i = obj.v0; i < obj.v1; i++) { const o = i * 3, h = P[o + 1] - by; P[o + 1] = by + Math.max(0, h) * 0.09 + Math.random() * 0.1; P[o] = cx + (P[o] - cx) * 1.15 + (Math.random() - 0.5) * 0.3 * Math.min(1, h); P[o + 2] = cz + (P[o + 2] - cz) * 1.15 + (Math.random() - 0.5) * 0.3 * Math.min(1, h); C[o] *= 0.55; C[o + 1] *= 0.55; C[o + 2] *= 0.6; }
    g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; for (const c of obj.colRefs || []) c.dead = true;
    if (obj.cr) { for (const [a, b] of obj.cr) this.cr.P.fill(0, a * 3, b * 3); this.cr.geo.attributes.position.needsUpdate = true; obj.cr = null; } // its carved pieces go with it
    _a.set(cx + mesh.position.x, cy + mesh.position.y, cz + mesh.position.z); if (!this.near(_a)) return;
    for (let i = 0; i < 16; i++) this.debris(_a, UP, 1, cols[i % cols.length], 6.5, 0.26); this.game.puff(_a.x, _a.y, _a.z, 12, 0xffffff, obj.meta.r * 1.6, 0.6); audio.burst(0.3, 900, 0.3 * Math.max(0, 1 - _a.distanceTo(this.game.camera.position) / 90), 0.8);
  }
  reset() { for (const m of this.vehDecals) m.parent && m.parent.remove(m); this.vehDecals = []; this.chunks = []; }
  update(dt) {
    const w = this.game.world; let n = 0; _d.scale.setScalar(1);
    for (let i = this.chunks.length - 1; i >= 0; i--) { const c = this.chunks[i]; c.life -= dt; if (c.life <= 0) { this.chunks.splice(i, 1); continue; }
      c.vy -= 16 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; const gh = Math.max(w.h(c.x, c.z), 0) + c.s * 0.4; if (c.y < gh) { c.y = gh; c.vy = Math.abs(c.vy) * 0.3; c.vx *= 0.55; c.vz *= 0.55; c.av *= 0.5; if (c.vy < 0.6) c.vy = 0; }
      c.rx += c.av * dt; c.ry += c.av * 0.7 * dt; _d.position.set(c.x, c.y, c.z); _d.rotation.set(c.rx, c.ry, 0); const k = Math.min(1, c.life * 2); _d.scale.set(c.s * k, c.s * 0.7 * k, c.s * 1.2 * k); _d.updateMatrix(); this.chunkMesh.setMatrixAt(n, _d.matrix); this.chunkMesh.setColorAt(n, _col.set(c.col)); n++; }
    this.chunkMesh.count = n; this.chunkMesh.instanceMatrix.needsUpdate = true; this.chunkMesh.instanceColor.needsUpdate = true;
    for (const s of w.specials) s.update(dt, this.game);
  }
}

// ---------------------------------------------------------------- generic turning machinery (turbines, windmill, radar, lamp)
export class SpinTarget {
  constructor(sp, loc) { this.sp = sp; this.loc = loc; this.c = sp.pivot.getWorldPosition(new THREE.Vector3()); sp.mesh.geometry.computeBoundingSphere(); this.r = sp.mesh.geometry.boundingSphere.radius; this.reach = this.r + 8; this.base = sp.speed; this.hits = 0; this.jolt = 0; }
  test(p0, p1, pr, fx, g) { // rounds pass through the blades; they only disturb them
    _a.copy(p1).sub(p0); const t = clamp(_b.copy(this.c).sub(p0).dot(_a) / _a.lengthSq(), 0, 1); if (_b.copy(p0).addScaledVector(_a, t).distanceTo(this.c) > this.r * 0.8 || this.done === pr) return false; this.done = pr;
    if (pr.blast >= 4) { this.jolt = 2.5; if (++this.hits === 2 && pr.owner && pr.owner.isPlayer && g.mode.onDestroy) g.mode.onDestroy('machine', this.loc.f); } else this.jolt = Math.max(this.jolt, 0.8); return false;
  }
  update(dt) { this.jolt = Math.max(0, this.jolt - dt * 0.6); const target = this.hits >= 2 ? 0 : this.base * (1 + this.jolt * (this.hits ? -0.3 : 1)); this.sp.speed += (target - this.sp.speed) * Math.min(1, dt * (this.hits >= 2 ? 0.5 : 3)); this.sp.pivot.rotation.z = this.hits ? Math.sin(performance.now() * 0.004) * 0.02 * this.hits : 0; }
}

// ---------------------------------------------------------------- the Ferris wheel
export class Ferris {
  constructor(sp, loc) {
    this.sp = sp; this.loc = loc; this.c = sp.pivot.position; this.R = 15; this.reach = 24; this.hub = 0; this.shake = 0; this.state = 'spin'; this.bodies = []; this.t = 0; this.v = 0; this.vy = 0; this.crushT = 0;
    this.pods = sp.pods.map(m => ({ m, a: Math.atan2(m.position.y, m.position.x), swing: 0, vel: 0, on: true }));
  }
  local(p, out) { return out.copy(p).sub(this.sp.pivot.position).applyQuaternion(_q.copy(this.sp.pivot.quaternion).invert()); }
  test(p0, p1, pr, fx, g) {
    if (this.state !== 'spin') return false; const l0 = this.local(p0, _a), l1 = this.local(p1, _b); if (l0.z * l1.z > 0 || l0.z === l1.z) return false;
    const t = l0.z / (l0.z - l1.z), x = lerp(l0.x, l1.x, t), y = lerp(l0.y, l1.y, t), rho = Math.hypot(x, y); if (rho > 17.5) return false;
    const th = this.sp.mesh.rotation.z, big = pr.blast >= 5 || pr.dmg >= 80, dir = _c.copy(p1).sub(p0).normalize(), at = _n.copy(p0).lerp(p1, t);
    if (rho < 2.8) { // the axle
      fx.debris(at, _c.copy(dir).negate(), big ? 12 : 3, 0x8a96a8, big ? 8 : 3, big ? 0.24 : 0.08); this.shake = Math.max(this.shake, big ? 1 : 0.3); for (const p of this.pods) p.vel += (Math.random() - 0.5) * (big ? 5 : 1.2);
      if (big && ++this.hub >= 3) this.breakLoose(dir, g, pr.owner); else if (big && g.player) g.ui.toast(`The Ferris wheel's axle is giving way… (${this.hub}/3)`); return true; }
    for (const p of this.pods) { if (!p.on) continue; const px = Math.cos(p.a + th) * this.R, py = Math.sin(p.a + th) * this.R - 1.6; if (Math.hypot(x - px, y - py) > 2.5) continue;
      fx.debris(at, _c.copy(dir).negate(), big ? 8 : 2, 0xf4f9ff, big ? 7 : 3, big ? 0.2 : 0.07); if (big) { this.knockOff(p, dir, g); if (pr.owner && pr.owner.isPlayer && g.mode.onDestroy) g.mode.onDestroy('pod', this.loc.f); } else p.vel += (x > px ? -1 : 1) * 3.2 + (Math.random() - 0.5); return true; }
    let dphi = ((Math.atan2(y, x) - th) % 0.5236 + 0.5236) % 0.5236; dphi = Math.min(dphi, 0.5236 - dphi);
    if (Math.abs(rho - 15) < 1.2 || Math.abs(rho - 13.5) < 0.9 || Math.abs(rho - 7) < 0.7 || rho * Math.sin(dphi) < 0.45) { // rim or spoke
      fx.debris(at, _c.copy(dir).negate(), big ? 8 : 2, 0xf4f9ff, big ? 7 : 3, big ? 0.2 : 0.07); this.shake = Math.max(this.shake, big ? 1 : 0.4); for (const p of this.pods) p.vel += (Math.random() - 0.5) * (big ? 4 : 1.4); return true; }
    return false;
  }
  knockOff(p, dir, g) {
    p.on = false; const m = p.m, wp = m.getWorldPosition(new THREE.Vector3()), wq = m.getWorldQuaternion(new THREE.Quaternion()); m.parent.remove(m); g.scene.add(m); m.position.copy(wp); m.quaternion.copy(wq);
    this.bodies.push({ m, vx: dir.x * 7, vy: 3, vz: dir.z * 7, av: (Math.random() - 0.5) * 6, rest: 0 }); audio.burst(0.35, 600, 0.35, 0.8);
  }
  breakLoose(dir, g, by) {
    this.by = by; if (by && by.isPlayer && g.mode.onDestroy) g.mode.onDestroy('wheel', this.loc.f);
    this.state = 'roll'; this.sp.speed = 0; this.t = 0; this.v = 1.5; this.vy = 0; audio.explode(20); audio.lose(); if (g.player) g.ui.toast('The Ferris wheel has broken loose!');
    const D = _b.set(1, 0, 0).applyQuaternion(this.sp.pivot.quaternion); D.y = 0; D.normalize(); this.sign = D.dot(dir) >= 0 ? 1 : -1; this.yaw = Math.atan2(D.x * this.sign, D.z * this.sign); for (const p of this.pods) p.vel += (Math.random() - 0.5) * 8;
  }
  update(dt, g) {
    const sp = this.sp, w = g.world, time = performance.now() * 0.001; let th = sp.mesh.rotation.z;
    this.shake = Math.max(0, this.shake - dt * 1.4);
    if (this.state === 'roll' || this.state === 'sink' || this.state === 'topple') {
      this.t += dt; const piv = sp.pivot, dx = Math.sin(this.yaw), dz = Math.cos(this.yaw);
      if (this.state === 'roll') {
        const gh = w.ground(piv.position.x, piv.position.z), ahead = w.ground(piv.position.x + dx * 6, piv.position.z + dz * 6), slope = (ahead - gh) / 6;
        this.v = clamp(this.v + (2.2 - slope * 14) * dt, 0, 13); let want = this.loc.seaA - this.yaw; want = ((want + Math.PI) % 6.2832 + 6.2832) % 6.2832 - Math.PI; this.yaw += clamp(want, -0.22 * dt, 0.22 * dt);
        piv.position.x += dx * this.v * dt; piv.position.z += dz * this.v * dt; const ty = gh + this.R + 0.6; this.vy -= 22 * dt; piv.position.y += this.vy * dt; if (piv.position.y < ty) { if (this.vy < -6) { audio.explode(30); g.shake = Math.max(g.shake, 0.5); g.puff(piv.position.x, gh + 0.5, piv.position.z, 14, 0xffffff, 6, 0.9); } piv.position.y = ty; this.vy = 0; }
        th -= this.sign * this.v * dt / this.R; this.crushT -= dt;
        if (this.crushT <= 0) { this.crushT = 0.22; _c.set(piv.position.x, gh, piv.position.z); g.fx.lastOwner = this.by; g.fx.blast(_c, 7, 9999); g.puff(_c.x, gh + 0.4, _c.z, 3, 0xffffff, 4, 0.7); for (const ch of g.chars) if (ch.alive && Math.hypot(ch.pos.x - _c.x, ch.pos.z - _c.z) < 3.4 && !ch.vehicle) g.damage(ch, 70, null, 'roadkill'); }
        if (w.h(piv.position.x, piv.position.z) < -1.6) { this.state = 'sink'; this.t = 0; g.puff(piv.position.x, 0.5, piv.position.z, 18, 0xffffff, 8, 1); audio.burst(0.9, 500, 0.5, 0.6); } else if (this.t > 60 || (this.t > 4 && this.v < 0.4)) { this.state = 'topple'; this.t = 0; }
      } else { // tip over, then (in water) slide under
        const tip = Math.min(1, this.t / 4), e = tip * tip * (3 - 2 * tip); this.tilt = e * 1.42; this.v *= 1 - Math.min(1, dt * 1.5); piv.position.x += dx * this.v * dt; piv.position.z += dz * this.v * dt; th -= this.sign * this.v * dt / this.R;
        const base = this.state === 'sink' ? -0.4 : w.ground(piv.position.x, piv.position.z); piv.position.y = base + lerp(this.R + 0.6, 1.2, e) - (this.state === 'sink' ? Math.max(0, this.t - 3) * 2.2 : 0);
        if (this.state === 'sink' && this.t > 12) { piv.visible = false; this.state = 'gone'; g.scene.remove(piv); } else if (this.state === 'topple' && this.t > 4.2) this.state = 'rest';
      }
      // wheel plane contains the rolling direction; tilt lays it over sideways
      piv.quaternion.setFromAxisAngle(UP, this.yaw - this.sign * Math.PI / 2).multiply(_q.setFromAxisAngle(_a.set(1, 0, 0), (this.tilt || 0) * this.sign));
    }
    sp.mesh.rotation.z = th + Math.sin(time * 43) * this.shake * 0.012; sp.mesh.position.set(Math.sin(time * 37) * this.shake * 0.06, Math.cos(time * 31) * this.shake * 0.06, 0);
    // gondolas hang level and swing on their pivots
    const wild = this.state === 'roll' ? 1 : 0;
    for (const p of this.pods) { if (!p.on) continue; p.vel += (-9 * p.swing - 1.1 * p.vel + wild * Math.sin(time * 3 + p.a * 5) * 6) * dt; p.swing = clamp(p.swing + p.vel * dt, -1.3, 1.3); p.m.rotation.z = -th + p.swing; }
    for (const b of this.bodies) { if (b.rest > 1.5) continue; const m = b.m; b.vy -= 20 * dt; m.position.x += b.vx * dt; m.position.y += b.vy * dt; m.position.z += b.vz * dt; m.rotation.x += b.av * dt; m.rotation.z += b.av * 0.6 * dt;
      const gh = w.ground(m.position.x, m.position.z) + 1.3; if (m.position.y < gh) { m.position.y = gh; if (b.vy < -5) { audio.burst(0.25, 500, 0.25, 0.8); g.puff(m.position.x, gh - 1, m.position.z, 8, 0xffffff, 3, 0.6); } b.vy = Math.abs(b.vy) * 0.32; b.vx *= 0.8; b.vz *= 0.8; b.av *= 0.7; if (b.vy < 1) { b.vy = 0; b.rest += dt; } }
      if (w.h(m.position.x, m.position.z) < -1.5 && m.position.y < 1.5) { b.rest = 9; m.visible = false; g.puff(m.position.x, 0.4, m.position.z, 8, 0xffffff, 3, 0.6); } }
  }
}
export function podMesh(color) { const k = new Kit(); k.p('cyl6', 0x6c7a8c, 0, -0.35, 0, 0.12, 0.7, 0.12).p('sph', color, 0, -1.7, 0, 3, 2.6, 2.8).p('torus', 0xffffff, 0, -1.7, 0, 3.1, 0.6, 3, Math.PI / 2).p('box', 0x8fd0f5, 0, -1.4, 1.36, 1.5, 0.7, 0.1).p('box', 0x8fd0f5, 0, -1.4, -1.36, 1.5, 0.7, 0.1).p('sphL', 0xfff0a8, 0, -3.05, 0, 0.5); const m = k.bake(bakedMat); return m; }

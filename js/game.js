// Core runtime: renderer, characters, combat, bots, vehicles, camera.
import * as THREE from '../vendor/three.module.min.js';
import { World, X0, Z0 } from './world.js';
import { makeVehicle } from './models.js';
import { makeChar } from './animals.js';
import { FACTIONS, CLASSES, WEAPONS, SPECIALS, VEHICLES, BOT_NAMES, clamp, lerp, pick } from './data.js';
import { audio } from './audio.js';
import { Fx } from './destruct.js';
import { Kit } from './kit.js';

const V = () => new THREE.Vector3();
const _a = V(), _b = V(), _c = V(), _n = V(), _d = new THREE.Object3D(), _col = new THREE.Color(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
const angDiff = (a, b) => { let d = (a - b) % 6.2832; if (d > Math.PI) d -= 6.2832; if (d < -Math.PI) d += 6.2832; return d; };
// power-ups frozen into ice. Break the ice with enough damage, then walk over what was inside.
export const ITEMS = {
  surge: { name: 'Overcharge', sub: 'Damage up for 25 seconds', col: 0xff7a1a, css: '#ff7a1a', icon: 'blast', t: 25, w: 3 },
  plate: { name: 'Frost plating', sub: 'Half damage taken for 25 seconds', col: 0x58b6ff, css: '#58b6ff', icon: 'hospital', t: 25, w: 3 },
  ration: { name: 'Krill ration', sub: 'Back to full health', col: 0x33d17a, css: '#33d17a', icon: 'heart', w: 3 },
  jets: { name: 'Jet flippers', sub: 'Move faster for 30 seconds', col: 0xb48bff, css: '#b48bff', icon: 'dash', t: 30, w: 2 },
  thaw: { name: 'Quick thaw', sub: 'Abilities recharge three times as fast for 30 seconds', col: 0x19c9b0, css: '#19c9b0', icon: 'reload', t: 30, w: 2 },
  stash: { name: 'Frozen stash', sub: '', col: 0xffc531, css: '#ffc531', icon: 'coin', w: 2, open: true },
};
const ICE_MAT = new THREE.MeshPhongMaterial({ vertexColors: true, transparent: true, opacity: 0.74, shininess: 140, specular: 0xffffff, emissive: 0x1f74c8, emissiveIntensity: 0.55, depthWrite: false }), GLOW_MAT = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
const ICE_GEO = [], ITEM_GEO = {}, BEAM_GEO = new THREE.CylinderGeometry(0.2, 0.75, 12, 12, 1, true);
function iceLayer(i) { if (!ICE_GEO[i]) { const k = new Kit(), cr = (x, z, h, w, rx, rz, col) => k.p('taper6', col, x, h * 0.46, z, w, h, w, rx, 0, rz).p('cone6', col, x + rz * -h * 0.5, h * 0.98, z + rx * h * 0.5, w * 0.6, h * 0.22, w * 0.6, rx, 0, rz);
    if (i === 0) { cr(0.9, 0.3, 2.6, 1.0, 0.1, -0.28, 0x7cc8f8); cr(-0.8, 0.5, 2.1, 0.9, 0.16, 0.3, 0x5fb4ee); cr(0.1, -0.9, 2.3, 0.95, -0.3, 0.05, 0x8fd4ff); cr(-0.6, -0.5, 1.4, 0.7, -0.2, 0.34, 0xa9e0ff); }
    else if (i === 1) { cr(0.45, 0.2, 2.9, 0.95, 0.06, -0.12, 0x6fc0f5); cr(-0.4, -0.2, 2.5, 0.9, -0.08, 0.14, 0x8fd4ff); }
    else cr(0, 0, 3.1, 1.15, 0, 0, 0x9fdcff);
    ICE_GEO[i] = k.bake(ICE_MAT).geometry; } return ICE_GEO[i]; }
function itemGeo(t) { if (!ITEM_GEO[t]) { const k = new Kit(), c = ITEMS[t].col;
    if (t === 'surge') k.p('oct', c, 0, 0, 0, 0.55, 1.1, 0.55).p('oct', 0xffffff, 0, 0, 0, 0.3, 0.6, 0.3);
    else if (t === 'plate') k.p('dod', c, 0, 0, 0, 0.85).p('box', 0xffffff, 0, 0, 0, 0.2, 0.62, 0.9).p('box', 0xffffff, 0, 0, 0, 0.62, 0.2, 0.9);
    else if (t === 'ration') k.p('sph', c, 0, 0, 0.1, 0.5, 0.42, 0.95).p('cone', c, 0, 0, -0.55, 0.5, 0.5, 0.2, -Math.PI / 2).p('sphL', 0xffffff, 0.2, 0.08, 0.38, 0.12);
    else if (t === 'jets') { for (const sx of [-1, 1]) k.p('cone', c, sx * 0.3, 0, 0, 0.42, 1.0, 0.3, 0, 0, sx * -0.25).p('cone', 0xffffff, sx * 0.3, -0.6, 0, 0.26, 0.4, 0.2, Math.PI); }
    else if (t === 'thaw') k.p('torus', c, 0, 0, 0, 1, 1, 2.6).p('oct', 0xffffff, 0, 0, 0, 0.36);
    else k.p('cyl', c, 0, 0, 0, 0.9, 0.9, 0.16, Math.PI / 2).p('cyl', 0xfff2b8, 0, 0, 0, 0.62, 0.62, 0.2, Math.PI / 2);
    ITEM_GEO[t] = k.bake(GLOW_MAT).geometry; } return ITEM_GEO[t]; }
const CLIMB = 0.95, BODY = { seals: 1.3, walrus: 1.4, orcas: 2.1 }; // steepest walkable grade; body scale per faction
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), _pv = new THREE.Vector3(), BURNT = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0x565b66 });
const PREF = { melee: 0, shotgun: 11, flame: 9, auto: 26, semi: 32, sniper: 75, launcher: 38 };
const VEH = VEHICLES;

export class Game {
  constructor(canvas, input, ui, settings) {
    this.canvas = canvas; this.input = input; this.ui = ui; this.settings = settings; ui.game = this;
    const q = settings.quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: q > 0, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, q > 1 ? 2 : q > 0 ? 1.5 : 1));
    this.renderer.shadowMap.enabled = q > 0; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(68, 1, 0.5, 4600); this.camera.rotation.order = 'YXZ';
    this.world = new World(this.scene, q);
    this.chars = []; this.projs = []; this.puffs = []; this.strikes = []; this.vehicles = []; this.time = 0; this.mode = null; this.player = null;
    this.camYaw = 0; this.camPitch = 0; this.shake = 0; this.aim = V(); this.nameIdx = Math.floor(Math.random() * BOT_NAMES.length);
    const mk = (n, mat) => { const m = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 8, 6), mat, n); m.frustumCulled = false; m.count = 0; m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); this.scene.add(m); return m; };
    this.projMesh = mk(260, new THREE.MeshBasicMaterial({ fog: false }));
    this.outMesh = mk(260, new THREE.MeshBasicMaterial({ color: 0x0f2a52, side: THREE.BackSide, fog: false })); this.trailMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(0.5, 1, 6, 1, true).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5f86b8, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }), 260); this.trailMesh.frustumCulled = false; this.trailMesh.count = 0; this.scene.add(this.trailMesh); this.ghosts = []; this.initParticles();
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 6, 40), new THREE.MeshBasicMaterial({ color: 0xff3a4a })); this.ring.rotation.x = Math.PI / 2; this.ring.visible = false; this.scene.add(this.ring);
    this.zoneMesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 160, 64, 1, true), new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false })); this.zoneMesh.visible = false; this.scene.add(this.zoneMesh);
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 300, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd23a, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide, fog: false })); this.beacon.visible = false; this.scene.add(this.beacon);
    this.resize(); addEventListener('resize', () => this.resize());
    this.attractT = Math.random() * 100; this.vDir = V(); this.vPivot = V(); this.fx = new Fx(this);
  }
  resize() { const w = innerWidth, h = innerHeight; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  botName() { return BOT_NAMES[this.nameIdx++ % BOT_NAMES.length]; }

  // ---------- lifecycle ----------
  clear() {
    for (const c of this.chars) this.scene.remove(c.model.root); for (const v of this.vehicles) this.scene.remove(v.model.root);
    if (this.fx) this.fx.reset();
    this.chars = []; this.vehicles = []; this.projs = []; this.ghosts = []; this.puffs = []; this.ripples = []; this.strikes = []; this.player = null; if (this.shards) this.removeShards(); this.shards = []; this.zoneMesh.visible = false; this.beacon.visible = false; this.ring.visible = false;
  }
  start(mode) { this.clear(); this.mode = mode; mode.game = this; this.time = 0; for (const l of this.world.locs) for (const pv of l.vehicles) { let x = pv.x, z = pv.z; if (VEH[pv.type].ship) { let ok = true; for (const o of [43, 22, 0, -22, -43]) if (this.world.h(x + Math.sin(pv.yaw) * o, z + Math.cos(pv.yaw) * o) > -2.6) ok = false; if (!ok) { const wp = this.world.waterPointNear(x, z, 500, -6, 12); if (wp) { x = wp.x; z = wp.z; } } } if (VEH[pv.type].water && this.world.h(x, z) > -1.4) { const wp = this.world.waterPointNear(x, z, 120); if (!wp) continue; x = wp.x; z = wp.z; } this.spawnVehicle(pv.type, x, z, pv.yaw, pv.ac).f = pv.f; } mode.start(); this.input.setEnabled(true); this.ui.showHud(true); }
  // below the surface the world closes in: short blue visibility, no sky, the surface seen from underneath
  setUnderwater(on) {
    const W = this.world, f = this.scene.fog; this.uw = on;
    if (on) { this.dryFog = { c: f.color.getHex(), n: f.near, f: f.far, bg: this.scene.background, wc: W.waterU.fogC.value }; f.color.set(0x1a66b4); f.near = 0.5; f.far = 62; this.scene.background = f.color; W.waterU.fogC.value = f.color; }
    else if (this.dryFog) { f.color.set(this.dryFog.c); f.near = this.dryFog.n; f.far = this.dryFog.f; this.scene.background = this.dryFog.bg; W.waterU.fogC.value = this.dryFog.wc; }
    W.waterU.fogN.value = f.near; W.waterU.fogF.value = f.far; W.sky.visible = !on; if (W.snow) W.snow.visible = !on; document.body.classList.toggle('underwater', on);
  }
  bubble(x, y, z, n = 1, size = 0.13, spread = 0.25) { for (let i = 0; i < n; i++) this.part({ x: x + (Math.random() - 0.5) * spread, y: y + (Math.random() - 0.5) * spread, z: z + (Math.random() - 0.5) * spread, vx: (Math.random() - 0.5) * 0.6, vy: 0.5 + Math.random() * 0.6, vz: (Math.random() - 0.5) * 0.6, max: 1.4 + Math.random() * 1.6, size: size * (0.9 + Math.random() * 1.3), col: 0xbfe8ff, k: 1, b: 1, ph: Math.random() * 6, a: 0.9 }); }
  stop() { if (this.uw) this.setUnderwater(false); document.body.classList.remove('scoped'); this.scoped = false; if (this.mode && this.mode.dispose) this.mode.dispose(); this.clear(); this.mode = null; this.input.setEnabled(false); this.ui.showHud(false); }
  hostile(a, b) { if (a === b) return false; return this.mode && this.mode.hostile ? this.mode.hostile(a, b) : a.team !== b.team; }

  // ---------- characters ----------
  spawn(o) {
    const F = FACTIONS[o.faction], def = CLASSES[o.faction].find(c => c.id === o.cls) || pick(CLASSES[o.faction]);
    const model = makeChar(o.faction, def.id), m = model.metrics, sc = BODY[o.faction] || 1, wet = o.faction === 'orcas';
    if (wet && this.world.h(o.x, o.z) > -1) { const wp = this.world.waterPointNear(o.x, o.z); if (wp) { o.x = wp.x; o.z = wp.z; } }
    model.root.scale.setScalar(sc);
    const c = { faction: o.faction, cls: def, team: o.team ?? o.faction, name: o.name || this.botName(), isPlayer: !!o.isPlayer, pos: V().set(o.x, 0, o.z), vel: V(), yaw: o.yaw || Math.random() * 6.28, pitch: 0,
      maxHp: Math.round(F.hp * def.hp), h: m.h * sc, r: m.r * sc, len: m.len * sc, sc, waterOnly: wet, model, weapons: def.w.map(id => ({ id, def: WEAPONS[id], ammo: WEAPONS[id].mag })), cur: 0, cd: 0, reload: 0, specialCd: 3, alive: true, deadT: 0,
      dmgMul: 1, accMul: 1, resist: 1, floorHp: 0, onGround: true, swim: false, sliding: false, lastHit: -99, lastShot: -99, recoil: 0, swing: 0, flash: 0, inv: 0, dash: 0, vehicle: null, kills: 0, tag: o.tag || null,
      landSp: 6.4 * F.land * def.speed, swimSp: 5 * F.swim * def.speed };
    c.hp = c.maxHp; c.pos.y = this.world.ground(o.x, o.z);
    if (!c.isPlayer) c.ai = this.newAI(o);
    model.setWeapon(c.weapons[0].id); if (c.ai) this.botLoadout(c);
    model.root.rotation.order = 'YXZ'; c.vy = 0; c.under = false; c.diveP = 0; c.breathT = 1 + Math.random() * 3;
    this.scene.add(model.root); this.chars.push(c); this.animate(c, 0);
    return c;
  }
  newAI(o) { return { think: Math.random() * 0.3, target: null, forced: null, los: false, react: 0, goal: null, idle: Math.random() * 2, home: o.home || { x: o.x, z: o.z, r: 30 }, strafe: 0, strafeT: 0, burst: 3, pause: 0, errY: 0, errP: 0, sight: 70, stuckT: 0, lastX: o.x, lastZ: o.z, passive: !!o.passive, pref: 30 }; }
  botLoadout(c) { const w = c.weapons[c.cur].def; c.ai.pref = PREF[w.type] * (0.8 + Math.random() * 0.4); c.ai.sight = w.type === 'sniper' ? 130 : 75; }
  remove(c) { const i = this.chars.indexOf(c); if (i >= 0) this.chars.splice(i, 1); this.scene.remove(c.model.root); }
  eye(c, out) { return out.set(c.pos.x, c.pos.y + c.h * 0.78, c.pos.z); }
  switchWeapon(c, i) { if (i === c.cur || !c.weapons[i]) return; c.cur = i; c.reload = 0; c.cd = Math.max(c.cd, 0.3); c.model.setWeapon(c.weapons[i].id); if (c.ai) this.botLoadout(c); }
  startReload(c) { const s = c.weapons[c.cur]; if (c.reload > 0 || s.def.type === 'melee' || s.ammo >= s.def.mag) return; c.reload = s.def.reload; }

  // The move ability: penguins drop onto their belly (hold), seals surge through the water, orcas whack with the tail.
  ability(c) {
    if (!c.alive || c.vehicle || c.actCd > 0) return false; const kind = c.model.kind;
    if (kind === 'seal') {
      if (!c.swim) { if (c.isPlayer) this.ui.toast('Seals can only dash in the water.'); c.actCd = 0.6; return false; }
      let dx = c.vel.x, dz = c.vel.z; const l = Math.hypot(dx, dz); if (l < 1.5) { dx = Math.sin(c.yaw); dz = Math.cos(c.yaw); } else { dx /= l; dz /= l; }
      c.dash = 0.45; c.roll = 0.55; c.dashX = dx; c.dashZ = dz; c.actCd = 3; if (c.under) this.bubble(c.pos.x, c.pos.y + 0.4, c.pos.z, 14, 0.1, 1.2); else this.splash(c.pos.x, c.pos.z, 1.6); if (c.isPlayer) audio.ui(); return true;
    }
    if (kind === 'orca') { c.whack = 0.0001; c.whackHit = false; c.whackYaw = c.isPlayer ? this.camYaw : c.yaw; c.actCd = 3; if (c.isPlayer) audio.ui(); return true; }
    return false;
  }
  // the tail lands: everything under it, in the direction the whack was aimed, is hit and thrown
  whackLand(c) {
    const R = c.len * 3 + 3.4, tx = c.pos.x + Math.sin(c.whackYaw) * c.len * 2.1, tz = c.pos.z + Math.cos(c.whackYaw) * c.len * 2.1, gy = Math.max(this.world.h(tx, tz), 0);
    if (this.world.h(tx, tz) < -0.3) { this.drop(tx, 0.1, tz, 46, 11, R * 0.9, 0.2); this.drop(tx, 0.1, tz, 22, 5, R * 1.5, 0.13); for (let i = 0; i < 3; i++) this.ripple(tx, tz, R * 0.3, R * (1.3 + i * 0.7), 1.1 + i * 0.5, 0.6); for (let i = 0; i < 8; i++) { const a = Math.random() * 6.283, d = Math.random() * R * 0.7; this.part({ x: tx + Math.sin(a) * d, y: 0.4, z: tz + Math.cos(a) * d, vy: 2.5 + Math.random() * 2, max: 0.9, size: 1.6, col: 0xffffff, grow: 2.6, a: 0.55, g: 3 }); } }
    else this.puff(tx, gy + 0.3, tz, 22, 0xffffff, R * 0.7, 0.9);
    this.shardsIn(tx, gy, tz, R, 200); const pd = this.player ? c.pos.distanceTo(this.player.pos) : 999; audio.explode(pd * 1.6); if (pd < 30) this.shake = Math.max(this.shake, 0.55 * (1 - pd / 30));
    for (const o of this.chars) { if (!o.alive || !this.hostile(c, o)) continue; const d = Math.hypot(o.pos.x - tx, o.pos.z - tz); if (d > R + o.r || Math.abs(o.pos.y - c.pos.y) > 4) continue;
      this.damage(o, 70, c, 'whack'); const kx = o.pos.x - c.pos.x, kz = o.pos.z - c.pos.z, kl = Math.hypot(kx, kz) || 1; o.knock = 0.55; o.vel.x = kx / kl * 16; o.vel.z = kz / kl * 16; if (!o.swim) { o.vel.y = 6; o.onGround = false; } }
    for (const v of this.vehicles) if (!v.dead && Math.hypot(v.pos.x - tx, v.pos.z - tz) < R + VEH[v.type].r) this.hitVehicle(v, 80, c);
  }
  move(c, dt, mx, mz, sprint, jump, act, vert = 0) {
    const w = this.world; let h = w.h(c.pos.x, c.pos.z);
    if (c.waterOnly) { if (h < -0.7) { c.wetX = c.pos.x; c.wetZ = c.pos.z; } else if (h > -0.3 && c.wetX != null) { c.pos.x = c.wetX; c.pos.z = c.wetZ; h = w.h(c.pos.x, c.pos.z); c.vel.set(0, 0, 0); } } // shoved ashore: slip back
    c.swim = h < -0.6 && c.pos.y < 0.2;
    let sp = c.swim ? c.swimSp * (sprint ? 1.45 : 1) : c.landSp * (sprint ? 1.5 : 1);
    const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; } if (c.buff && c.buff.jets > this.time) sp *= 1.35;
    c.sprinting = sprint && l > 0.3; if (c.actCd > 0) c.actCd -= dt;
    // belly slide: gravity does the work. It starts on a downhill grade or from a running dive, and ends when the penguin runs out of speed.
    const v0 = Math.hypot(c.vel.x, c.vel.z); let grade = 0;
    if (c.model.kind === 'biped' && c.faction === 'penguins' && act && !c.swim && c.onGround) { w.normal(c.pos.x, c.pos.z, _n); const gl = Math.hypot(_n.x, _n.z); grade = gl; const down = v0 > 0.5 ? (c.vel.x * _n.x + c.vel.z * _n.z) / v0 : gl;
      if (c.sliding) c.sliding = v0 > 1.6 || gl > 0.07; else c.sliding = gl > 0.09 && down > -0.02 || c.isPlayer && v0 > c.landSp * 1.25; } else c.sliding = false;
    if (c.dash > 0) { c.dash -= dt; sp = 24; if (c.dashX != null) { mx = c.dashX; mz = c.dashZ; if (c.dash <= 0) c.dashX = null; } else { mx = Math.sin(c.yaw); mz = Math.cos(c.yaw); } }
    if (c.knock > 0) { c.knock -= dt; c.vel.x *= 1 - Math.min(1, dt * 2.5); c.vel.z *= 1 - Math.min(1, dt * 2.5); }
    else if (c.sliding) {
      c.vel.x += _n.x * 16 * dt; c.vel.z += _n.z * 16 * dt;
      let vv = Math.hypot(c.vel.x, c.vel.z); const drag = (1 + 0.011 * vv * vv) * dt; if (vv > 0.01) { const f = Math.max(0, vv - drag) / vv; c.vel.x *= f; c.vel.z *= f; vv *= f; }
      if (l > 0.1 && vv > 0.5) { const ax = mx - c.vel.x / vv * (mx * c.vel.x + mz * c.vel.z) / vv, az = mz - c.vel.z / vv * (mx * c.vel.x + mz * c.vel.z) / vv; c.vel.x += ax * 7 * dt; c.vel.z += az * 7 * dt; const v2 = Math.hypot(c.vel.x, c.vel.z); if (v2 > vv) { c.vel.x *= vv / v2; c.vel.z *= vv / v2; } }
      if (vv > 30) { c.vel.x *= 30 / vv; c.vel.z *= 30 / vv; }
    } else { const k = Math.min(1, dt * (c.swim ? 4 : 10)); c.vel.x += (mx * sp - c.vel.x) * k; c.vel.z += (mz * sp - c.vel.z) * k; }
    const ox = c.pos.x, oz = c.pos.z; let sx = c.vel.x * dt, sz = c.vel.z * dt;
    if (!c.swim && c.onGround && (sx || sz)) { // grades: slow the uphill part of the step, refuse it past CLIMB
      w.normal(ox + sx, oz + sz, _n); const gl = Math.hypot(_n.x, _n.z), slope = gl / Math.max(_n.y, 0.01);
      if (slope > 0.1) { const ux = -_n.x / gl, uz = -_n.z / gl, up = sx * ux + sz * uz;
        if (up > 0 && (!c.sliding || slope > CLIMB)) { const f = slope > CLIMB ? 0 : clamp(1.12 - slope, 0.28, 1); sx -= ux * up * (1 - f); sz -= uz * up * (1 - f); if (f < 0.6) { c.vel.x *= 0.9; c.vel.z *= 0.9; } } }
    }
    c.pos.x = ox + sx; c.pos.z = oz + sz;
    if (c.waterOnly) { const ok = (x, z) => { const nh = w.h(x, z); return nh < -0.55 || nh < h - 0.01; }; if (!ok(c.pos.x, c.pos.z)) { if (ok(c.pos.x, oz)) c.pos.z = oz; else if (ok(ox, c.pos.z)) c.pos.x = ox; else { c.pos.x = ox; c.pos.z = oz; } c.vel.x *= 0.6; c.vel.z *= 0.6; } }
    w.collide(c.pos, Math.min(c.r * 0.8, 1.1));
    c.pos.x = clamp(c.pos.x, X0 + 25, -X0 - 25); c.pos.z = clamp(c.pos.z, Z0 + 25, -Z0 - 25);
    const b = this.mode && this.mode.bounds; if (b) { const dx = c.pos.x - b.x, dz = c.pos.z - b.z, d = Math.hypot(dx, dz); if (d > b.r) { c.pos.x = b.x + dx / d * b.r; c.pos.z = b.z + dz / d * b.r; } }
    const g = w.ground(c.pos.x, c.pos.z), hn = w.h(c.pos.x, c.pos.z);
    if (c.swim && hn < -0.6) {
      // in the water there is a third axis: anywhere between the surface and just above the seabed
      const floor = Math.min(g, hn + 0.45), tv = clamp(vert, -1, 1) * c.swimSp * (sprint ? 1.0 : 0.7); c.vy += (tv - c.vy) * Math.min(1, dt * 5);
      c.pos.y = clamp(c.pos.y + c.vy * dt, floor, g); if ((c.pos.y >= g && c.vy > 0) || (c.pos.y <= floor && c.vy < 0)) c.vy = 0;
      c.onGround = true; c.vel.y = 0; c.under = c.pos.y < g - 0.5; return;
    }
    c.under = false; c.vy = 0;
    if (jump && c.onGround && !c.swim) { c.vel.y = 7.5; c.onGround = false; }
    if (!c.onGround) { c.vel.y -= 20 * dt; c.pos.y += c.vel.y * dt; if (c.pos.y <= g) { c.pos.y = g; c.onGround = true; c.vel.y = 0; } }
    else if (c.pos.y - g > 0.6) { c.onGround = false; c.vel.y = 0; } else c.pos.y = g;
  }

  // ---------- combat ----------
  muzzle(c, out) { const s = Math.sin(c.yaw), co = Math.cos(c.yaw); const k = c.sc; return out.set(c.pos.x + (s * 0.9 - co * 0.25) * k, c.pos.y + c.h * 0.58, c.pos.z + (co * 0.9 + s * 0.25) * k); }
  ballistic(from, to, speed, g, out) { // launch direction that lands on `to`
    const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 0.01, dy = to.y - from.y, v2 = speed * speed, disc = v2 * v2 - g * (g * d * d + 2 * dy * v2);
    const th = disc < 0 ? Math.PI / 4 : Math.atan((v2 - Math.sqrt(disc)) / (g * d)); return out.set(dx / d * Math.cos(th), Math.sin(th), dz / d * Math.cos(th));
  }
  fire(c, aimPoint, spreadMul = 1) {
    const slot = c.weapons[c.cur], w = slot.def; if (c.cd > 0 || c.reload > 0 || !c.alive) return false;
    const dist = this.player ? c.pos.distanceTo(this.player.pos) : 999;
    if (w.type === 'melee') {
      c.cd = 1 / w.rate; c.swing = 0.28; audio.shot('melee', dist); this.shardsIn(c.pos.x + Math.sin(c.yaw) * 1.6, c.pos.y + 1, c.pos.z + Math.cos(c.yaw) * 1.6, w.range, w.dmg * 2);
      for (const o of this.chars) { if (!o.alive || !this.hostile(c, o)) continue; const dx = o.pos.x - c.pos.x, dz = o.pos.z - c.pos.z, d = Math.hypot(dx, dz); if (d < w.range + o.r && (dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw)) / (d || 1) > 0.25 && Math.abs(o.pos.y - c.pos.y) < 2.5) { this.damage(o, w.dmg, c); this.puff(o.pos.x, o.pos.y + o.h * 0.6, o.pos.z, 5, 0xffffff, 2); } }
      return true;
    }
    if (slot.ammo <= 0) { this.startReload(c); return false; }
    slot.ammo--; c.cd = 1 / w.rate; c.recoil = 1; c.lastShot = this.time;
    const m = this.muzzle(c, _a), g = w.type === 'launcher' ? 16 : w.type === 'flame' ? 4 : 0;
    if (m.y < -0.3 && dist < 80) this.bubble(m.x, m.y, m.z, w.type === 'launcher' || w.type === 'shotgun' ? 6 : 2, 0.075, 0.25);
    const dir = g > 10 ? this.ballistic(m, aimPoint, w.speed, g, _b) : _b.copy(aimPoint).sub(m).normalize();
    for (let i = 0; i < (w.pellets || 1); i++) {
      const s = w.spread * spreadMul; _c.set(dir.x + (Math.random() - 0.5) * 2 * s, dir.y + (Math.random() - 0.5) * 2 * s, dir.z + (Math.random() - 0.5) * 2 * s).normalize();
      this.shoot(m, _c, w.speed, g, w.dmg, c, w.range / w.speed, w.blast || 0, w.col, w.type === 'launcher' ? 0.34 : w.type === 'flame' ? 0.3 : w.type === 'sniper' ? 0.12 : 0.17, w.type === 'flame');
    }
    audio.shot(w.type, dist); if (slot.ammo <= 0) this.startReload(c);
    return true;
  }
  shoot(from, dir, speed, g, dmg, owner, life, blast, col, size, flame) { if (this.projs.length < 255) this.projs.push({ p: from.clone(), v: dir.clone().multiplyScalar(speed), g, dmg, owner, life, blast, col, size, flame }); }
  damage(victim, amt, attacker, how) {
    if (!victim.alive || victim.inv > 0) return;
    if (attacker) amt *= attacker.dmgMul; amt *= victim.resist; if (victim.swim && !victim.waterOnly && how !== 'snipe') amt *= 0.7;
    if (attacker && attacker.buff && attacker.buff.surge > this.time) amt *= 1.6; if (victim.buff && victim.buff.plate > this.time && how !== 'snipe') amt *= 0.5; if (victim.vehicle && !victim.remote && how !== 'snipe') amt *= VEH[victim.vehicle.type].resist;
    if (this.mode.filterDamage) amt = this.mode.filterDamage(victim, amt, attacker, how);
    if (amt <= 0) return;
    victim.hp -= amt; victim.lastHit = this.time; victim.flash = 1; victim.lastAttacker = attacker;
    if (victim.isPlayer) { this.ui.hurt(attacker, victim); audio.hurt(); this.shake = Math.max(this.shake, 0.25); }
    if (attacker && attacker.isPlayer && victim !== attacker) { this.ui.hitmarker(victim.hp <= Math.max(0, victim.floorHp)); audio.hit(); }
    if (victim.ai && attacker && attacker.alive && !victim.ai.forced && this.hostile(victim, attacker) && (!victim.ai.target || Math.random() < 0.4)) { victim.ai.target = attacker; victim.ai.memory = 4; victim.ai.passive = false; }
    if (victim.hp <= victim.floorHp) { if (victim.floorHp > 0) { victim.hp = victim.floorHp; return; } if (this.mode.vetoDeath && this.mode.vetoDeath(victim, attacker, how)) return; this.kill(victim, attacker, how); }
  }
  kill(victim, killer, how) {
    if (!victim.alive) return; victim.alive = false; victim.hp = 0; victim.deadT = 0;
    if (victim.vehicle) this.exitVehicle(victim);
    this.puff(victim.pos.x, victim.pos.y + victim.h * 0.5, victim.pos.z, 12, 0xffffff, 3.5);
    if (killer) killer.kills++;
    this.ui.feed(killer, victim, how);
    if (killer && killer.isPlayer) audio.kill();
    this.mode.onKill && this.mode.onKill(victim, killer, how);
  }
  explode(pos, radius, dmg, owner) {
    this.fx.lastOwner = owner; this.fx.blast(pos, radius, dmg); this.shardsIn(pos.x, pos.y, pos.z, radius, dmg);
    for (const v of this.vehicles) { if (v.dead || !v.model.root.visible || (owner && owner.vehicle === v)) continue; const d = Math.hypot(v.pos.x - pos.x, v.pos.z - pos.z) - VEH[v.type].r; if (d < radius && Math.abs(v.pos.y - pos.y) < radius + 3) this.hitVehicle(v, dmg * (1 - 0.6 * clamp(d / radius, 0, 1)), owner); }
    const pd = this.player ? pos.distanceTo(this.player.pos) : 999; audio.explode(pd); if (pd < 40) this.shake = Math.max(this.shake, 0.7 * (1 - pd / 40));
    if (this.world.h(pos.x, pos.z) < -0.3 && pos.y < 1.5) { this.drop(pos.x, 0.1, pos.z, Math.min(50, Math.round(radius * 5)), 6 + radius, radius * 0.7, 0.18); this.ripple(pos.x, pos.z, radius * 0.3, radius * 1.8, 1.6, 0.9); }
    this.puff(pos.x, pos.y + 0.5, pos.z, 18, 0xffffff, radius * 1.1, radius * 0.5); this.puff(pos.x, pos.y + 0.6, pos.z, 6, 0xbfe6ff, radius * 0.6, radius * 0.7);
    for (const o of this.chars) { if (!o.alive) continue; if (owner && o !== owner && !this.hostile(owner, o)) continue; const d = o.pos.distanceTo(pos); if (d < radius + o.r) this.damage(o, dmg * (1 - 0.65 * clamp(d / radius, 0, 1)) * (o === owner ? 0.35 : 1), owner, 'blast'); }
  }
  // ---------- particles: soft camera-facing sprites (snow puffs, spray, bubbles, smoke) and flat ripples on the water ----------
  initParticles() {
    const N = this.PN = 900, g = new THREE.BufferGeometry(); this.pPos = new Float32Array(N * 3); this.pCol = new Float32Array(N * 3); this.pDat = new Float32Array(N * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.pCol, 3)); g.setAttribute('aDat', new THREE.BufferAttribute(this.pDat, 3));
    this.pU = { uS: { value: 600 } };
    this.pMesh = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.pU,
      vertexShader: 'attribute vec3 aCol; attribute vec3 aDat; uniform float uS; varying vec3 vC; varying float vA; varying float vK; void main(){ vC=aCol; vA=aDat.y; vK=aDat.z; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=clamp(aDat.x*uS/max(0.3,-mv.z),1.0,420.0); gl_Position=projectionMatrix*mv; }',
      fragmentShader: 'varying vec3 vC; varying float vA; varying float vK; void main(){ vec2 q=gl_PointCoord*2.0-1.0; float r=length(q); if(r>1.0) discard; float a; vec3 c=vC; if(vK<0.5){ a=smoothstep(1.0,0.25,r); c=mix(vC*0.86,vC,smoothstep(0.6,-0.6,q.y)); } else if(vK<1.5){ float rim=smoothstep(0.62,0.92,r)*smoothstep(1.0,0.94,r); float hl=smoothstep(0.34,0.0,length(q-vec2(-0.36,-0.4))); a=0.16+rim*0.75+hl*0.85; c=mix(vC,vec3(1.0),hl); } else if(vK<2.5){ a=smoothstep(1.0,0.55,r); } else { a=pow(smoothstep(1.0,0.0,r),1.4); c=mix(vC*0.8,vC,smoothstep(0.7,-0.7,q.y)); } gl_FragColor=vec4(c,a*vA); }' }));
    this.pMesh.frustumCulled = false; this.pMesh.renderOrder = 6; g.setDrawRange(0, 0); this.scene.add(this.pMesh);
    // foam patches: soft-edged discs that spread a little and fade (splashes, slams)
    const fg = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), fc = new Float32Array(fg.attributes.position.count * 3); fc[0] = fc[1] = fc[2] = 1; fg.setAttribute('color', new THREE.BufferAttribute(fc, 3));
    this.ripMesh = new THREE.InstancedMesh(fg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), 90);
    // wakes: ribbons of white water laid on the surface behind anything moving through it
    const WN = this.WN = 15000, wg = new THREE.BufferGeometry(); this.wPos = new Float32Array(WN * 3); this.wDat = new Float32Array(WN * 2); wg.setAttribute('position', new THREE.BufferAttribute(this.wPos, 3)); wg.setAttribute('aD', new THREE.BufferAttribute(this.wDat, 2)); wg.setDrawRange(0, 0);
    this.wU = { t: { value: 0 } };
    this.wakeMesh = new THREE.Mesh(wg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.wU,
      vertexShader: 'attribute vec2 aD; varying vec2 vD; varying vec3 vW; void main(){ vD=aD; vW=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform float t; varying vec2 vD; varying vec3 vW; void main(){ float e=1.0-vD.y*vD.y; float n=sin(vW.x*2.3+t*1.7+sin(vW.z*1.9)*1.3)*sin(vW.z*2.1-t*1.3+sin(vW.x*1.7)*1.5); float n2=sin(vW.x*6.1-t*2.3+sin(vW.z*4.3)*1.7)*sin(vW.z*5.7+t*1.9+sin(vW.x*3.9)*1.4); float f=smoothstep(-0.6,0.55,n*0.7+n2*0.5+e*0.8-0.3); gl_FragColor=vec4(vec3(0.95,0.98,1.0),vD.x*sqrt(e)*(0.22+0.78*f)); }' }));
    this.wakeMesh.frustumCulled = false; this.wakeMesh.renderOrder = 4; this.scene.add(this.wakeMesh);
    this.ripMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(90 * 3), 3); this.ripMesh.frustumCulled = false; this.ripMesh.count = 0; this.ripMesh.renderOrder = 5; this.scene.add(this.ripMesh); this.ripples = [];
  }
  // A wake is a short history of where something has been. Each sample remembers its own sideways direction, so the
  // wake bends with the swimmer. From it come a churned strip straight behind and two arms that spread at the angle a
  // real wake does, every strip narrowing and thinning with age until it is gone.
  wakeSample(o, x, z, yaw, r, v, life) { const wk = o.wk || (o.wk = []), l = wk[0]; if (l && (x - l.x) ** 2 + (z - l.z) ** 2 < (0.25 + r * 0.3) ** 2) return; wk.unshift({ x, z, px: Math.cos(yaw), pz: -Math.sin(yaw), r, v, t: this.time, life }); if (wk.length > 34) wk.pop(); }
  updateWakes(dt) {
    const P = this.wPos, D = this.wDat, cp = this.camera.position, T = this.time; let n = 0; this.wU.t.value = T;
    const quad = (ax, az, aa, bx, bz, ba, cx, cz, ca, dx, dz, da) => { if (n + 6 > this.WN) return; const put = (x, z, al, e) => { P[n * 3] = x; P[n * 3 + 1] = 0.04; P[n * 3 + 2] = z; D[n * 2] = al; D[n * 2 + 1] = e; n++; }; put(ax, az, aa, -1); put(bx, bz, ba, 1); put(cx, cz, ca, -1); put(bx, bz, ba, 1); put(dx, dz, da, 1); put(cx, cz, ca, -1); };
    const draw = (o) => { let wk = o.wk; while (wk.length && T - wk[wk.length - 1].t > wk[wk.length - 1].life) wk.pop(); if (o.wkLive) { wk = [o.wkLive, ...wk]; o.wkLive = null; } if (wk.length < 2 || (wk[0].x - cp.x) ** 2 + (wk[0].z - cp.z) ** 2 > 190 * 190) return;
      for (const [side, isArm] of [[0, 0], [-1, 1], [1, 1]]) { let px0 = 0, pz0 = 0, qx0 = 0, qz0 = 0, a0 = 0;
        for (let i = 0; i < wk.length; i++) { const s = wk[i], age = T - s.t, k = clamp(age / s.life, 0, 1), hq = Math.min(1, age / 0.55), head = hq * hq * (3 - 2 * hq);
          const lat = isArm ? side * (s.r * 0.55 + Math.min(0.36 * s.v, 3.2 + s.r * 1.5) * age) : 0, half = isArm ? (s.r * 0.6 * Math.pow(1 - k, 1.4) + 0.07) * head : s.r * (0.12 + 0.85 * Math.pow(1 - k, 0.8)) * head, al = (isArm ? 0.9 * Math.pow(1 - k, 1.9) : 0.85 * Math.pow(1 - k, 1.5)) * Math.min(1, age / 0.18) * Math.min(1, s.v / 4);
          const cx = s.x + s.px * lat, cz = s.z + s.pz * lat, px = cx - s.px * half, pz = cz - s.pz * half, qx = cx + s.px * half, qz = cz + s.pz * half;
          if (i > 0) quad(px0, pz0, a0, qx0, qz0, a0, px, pz, al, qx, qz, al); px0 = px; pz0 = pz; qx0 = qx; qz0 = qz; a0 = al; } } };
    for (const c of this.chars) { if (c.alive && c.swim && !c.under && !c.vehicle) { const v = Math.hypot(c.vel.x, c.vel.z); if (v > 1.2) { const by = c.bodyYaw == null ? c.yaw : c.bodyYaw, fwd = (c.len || 0) * 0.5, x = c.pos.x + Math.sin(by) * fwd, z = c.pos.z + Math.cos(by) * fwd, ya = Math.atan2(c.vel.x, c.vel.z), r = c.r * (c.len ? 1.25 : 1), life = 1.5 + Math.min(1.3, v * 0.1); this.wakeSample(c, x, z, ya, r, v, life); c.wkLive = { x, z, px: Math.cos(ya), pz: -Math.sin(ya), r, v, t: T, life }; } } if (c.wk && c.wk.length) draw(c); }
    for (const v of this.vehicles) { const s = VEH[v.type]; if (s.water && !v.dead && Math.abs(v.speed) > 1.5 && this.world.h(v.pos.x, v.pos.z) < -0.3) { const hl = s.ship ? 40 : s.r * 0.9, dir = v.speed > 0 ? 1 : -1; const x = v.pos.x + Math.sin(v.yaw) * hl * dir * (s.ship ? 1 : 0.6), z = v.pos.z + Math.cos(v.yaw) * hl * dir * (s.ship ? 1 : 0.6), r = s.ship ? 8 : s.r * 0.7, sp = Math.abs(v.speed), life = s.ship ? 9 : 3.2; this.wakeSample(v, x, z, v.yaw, r, sp, life); v.wkLive = { x, z, px: Math.cos(v.yaw), pz: -Math.sin(v.yaw), r, v: sp, t: T, life }; } if (v.wk && v.wk.length) draw(v); }
    const g = this.wakeMesh.geometry; g.setDrawRange(0, n); g.attributes.position.needsUpdate = true; g.attributes.aD.needsUpdate = true;
  }
  // kinds: 0 soft puff, 1 bubble, 2 spray droplet, 3 smoke
  part(o) { if (this.puffs.length < this.PN - 10) this.puffs.push(Object.assign({ vx: 0, vy: 0, vz: 0, life: 0, max: 0.6, size: 0.4, col: 0xffffff, k: 0, g: 0, grow: 1, a: 0.85, drag: 0 }, o)); }
  puff(x, y, z, n, col, spread = 2, size = 0.5) { for (let i = 0; i < n; i++) this.part({ x, y, z, vx: (Math.random() - 0.5) * spread * 2, vy: Math.random() * spread * 1.2, vz: (Math.random() - 0.5) * spread * 2, max: 0.4 + Math.random() * 0.5, size: size * (1.1 + Math.random() * 1.2), col, g: 4, grow: 1.9, drag: 1.5 }); }
  drop(x, y, z, n, up = 6, spread = 2, size = 0.14) { for (let i = 0; i < n; i++) this.part({ x: x + (Math.random() - 0.5) * spread * 0.4, y, z: z + (Math.random() - 0.5) * spread * 0.4, vx: (Math.random() - 0.5) * spread * 2, vy: up * (0.45 + Math.random() * 0.75), vz: (Math.random() - 0.5) * spread * 2, max: 0.7 + Math.random() * 0.9, size: size * (0.6 + Math.random()), col: 0xe6f6ff, k: 2, g: 15, grow: 0.7, a: 0.95, sea: 1 }); }
  smoke(x, y, z, big) { this.part({ x, y, z, vx: 0.35 + Math.random() * 0.3, vy: 0.9 + Math.random() * 0.5, vz: 0.15 + Math.random() * 0.2, max: big ? 5.5 : 4.2, size: big ? 1.6 : 0.75, col: big ? 0xf2f7fc : 0xa9b6c6, k: 3, grow: big ? 4.5 : 3.8, a: big ? 0.7 : 0.62, drag: 0.25 }); }
  ripple(x, z, r0, r1, life = 1.2, a = 0.5) { if (this.ripples.length < 88 && this.world.h(x, z) < -0.3) this.ripples.push({ x, z, r0: Math.max(r0, 0.3), r1: Math.min(r1, r0 * 1.7 + 0.8), t: 0, life: Math.min(life, 1.3), a }); }
  splash(x, z, s = 1) { this.drop(x, 0.05, z, Math.round(6 * s), 4 + s * 2.5, 1 + s * 0.8, 0.1 + s * 0.04); this.ripple(x, z, 0.3 * s, 1.6 + s * 1.4, 0.9 + s * 0.3, 0.6); this.part({ x, y: 0.2, z, vy: 1.2, max: 0.5, size: 0.8 * s, col: 0xffffff, grow: 2.6, a: 0.5 }); }
  callStrike(pos, owner, n = 6, r = 9, delay = 1.8, dmg = 75) { this.strikes.push({ x: pos.x, y: pos.y, z: pos.z, owner, n, r, t: delay, gap: 0, dmg }); }
  useSpecial(c, aimPoint) {
    if (c.specialCd > 0 || !c.alive) return false; const sp = c.cls.special; c.specialCd = SPECIALS[sp].cd;
    if (sp === 'grenade') { const m = this.muzzle(c, _a); this.ballistic(m, aimPoint, 24, 16, _b); this.shoot(m, _b, 24, 16, 80, c, 4, 6.5, 0xffffff, 0.4); }
    else if (sp === 'strike') { this.callStrike(aimPoint, c); if (c.isPlayer) this.ui.toast(`${c.cls.strike} inbound!`); }
    else if (sp === 'heal') { c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.5); this.puff(c.pos.x, c.pos.y + 1, c.pos.z, 10, 0x5cf2a8, 2, 0.4); for (const o of this.chars) if (o.alive && o !== c && !this.hostile(c, o) && o.pos.distanceTo(c.pos) < 10) o.hp = Math.min(o.maxHp, o.hp + o.maxHp * 0.3); }
    else if (sp === 'dash') { c.dash = 0.32; this.puff(c.pos.x, c.pos.y + 0.3, c.pos.z, 8, 0xffffff, 2, 0.5); }
    if (c.isPlayer) audio.ui();
    return true;
  }

  // ---------- bots ----------
  botThink(c) {
    const ai = c.ai; ai.memory = (ai.memory || 0) - 0.25;
    let best = null, los = false;
    if (ai.forced && ai.forced.alive) { best = ai.forced; los = this.world.los(this.eye(c, _a), this.eye(best, _b)); }
    else if (!ai.passive) {
      let bd = ai.sight;
      for (const o of this.chars) { if (!o.alive || !this.hostile(c, o)) continue; let d = Math.hypot(o.pos.x - c.pos.x, o.pos.z - c.pos.z); if (o === ai.target) d *= 0.7; if (d < bd) { bd = d; best = o; } }
      if (best) { los = this.world.los(this.eye(c, _a), this.eye(best, _b)); if (!los && bd > 28 && !(best === ai.target && ai.memory > 0)) best = null; else if (los) ai.memory = 3; }
    }
    if (c.waterOnly) { ai.slotT = (ai.slotT || 0) - 0.25; if (best) { if (ai.atk && !los && Math.hypot(ai.atk.x - c.pos.x, ai.atk.z - c.pos.z) < 9) ai.slotT -= 1.2; this.orcaSpot(c, best); } else ai.atk = null; }
    if (best !== ai.target && best) ai.react = 0.25 + Math.random() * 0.5;
    ai.target = best; ai.los = los;
    if (best) {
      const d = c.pos.distanceTo(best.pos), tv = Math.hypot(best.vel.x, best.vel.z), e = 0.03 * c.accMul * (best.isPlayer ? this.mode.playerEvade || 1 : 1) * (1 + tv * 0.07) * (1 + d / 90);
      ai.errY = lerp(ai.errY, (Math.random() + Math.random() - 1) * e * 2, 0.6); ai.errP = lerp(ai.errP, (Math.random() + Math.random() - 1) * e, 0.6);
      const mi = c.weapons.findIndex(w => w.def.type === 'melee'), pi = c.weapons.findIndex(w => w.def.type !== 'melee');
      if (mi >= 0 && pi >= 0) this.switchWeapon(c, d < 3.2 ? mi : pi);
      else if (c.weapons[1] && c.weapons[c.cur].def.type === 'sniper' && d < 14) this.switchWeapon(c, 1); else if (c.cur === 1 && c.weapons[0].def.type === 'sniper' && d > 30) this.switchWeapon(c, 0);
      if (c.specialCd <= 0 && Math.random() < 0.06) { const sp = c.cls.special; if (sp === 'heal' ? c.hp < c.maxHp * 0.45 : sp === 'dash' ? d > ai.pref * 1.5 : sp === 'grenade' ? (d > 10 && d < 34 && los) : (d > 25 && los && !ai.noStrike)) this.useSpecial(c, best.pos); }
    } else if (c.specialCd <= 0 && c.cls.special === 'heal' && c.hp < c.maxHp * 0.5) this.useSpecial(c, c.pos);
    // stuck detection
    const moved = Math.hypot(c.pos.x - ai.lastX, c.pos.z - ai.lastZ); ai.lastX = c.pos.x; ai.lastZ = c.pos.z;
    if (ai.wantMove && moved < 0.25) { ai.stuckT += 1; if (ai.stuckT > 3) { ai.detour = { a: Math.random() * 6.28, t: 0.8 + Math.random() }; ai.stuckT = 0; } } else ai.stuckT = 0;
  }
  // Where a water-bound fighter wants to shoot from: a patch of water at weapon range from the target on this fighter's
  // own bearing. Each one keeps a different bearing and changes it every few seconds, or sooner if the view is blocked,
  // so a pod spreads through the canals around its prey instead of bunching at the nearest bank.
  orcaSpot(c, t) {
    const ai = c.ai, W = this.world; if (ai.slot == null || ai.slotT <= 0) { ai.slot = Math.random() * 6.283; ai.slotT = 5 + Math.random() * 7; }
    const pr = clamp(ai.pref, 13, 34);
    for (let i = 0; i < 12; i++) { const a = ai.slot + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.4, d = pr * (1 - 0.1 * (i >> 2)), x = t.pos.x + Math.sin(a) * d, z = t.pos.z + Math.cos(a) * d; if (W.h(x, z) < -1.3) { ai.atk = { x, z }; return; } }
    ai.atk = W.waterPointNear(t.pos.x + Math.sin(ai.slot) * pr, t.pos.z + Math.cos(ai.slot) * pr, 90, -1.3, 6);
  }
  // direction for a water-bound fighter to reach a spot: straight if the water is open, otherwise round by the canals
  steerWater(c, x, z, out) {
    const dx = x - c.pos.x, dz = z - c.pos.z, d = Math.hypot(dx, dz) || 1; out.x = dx / d; out.z = dz / d;
    if (d < 6 || this.world.waterClear(c.pos.x, c.pos.z, x, z)) return d;
    const nav = this.world.navNear(c.pos.x, c.pos.z); if (nav) nav.dir(c.pos.x, c.pos.z, x, z, out);
    return d;
  }
  updateBot(c, dt) {
    const ai = c.ai; ai.think -= dt; if (ai.think <= 0) { ai.think = 0.2 + Math.random() * 0.1; this.botThink(c); }
    ai.react -= dt; ai.pause -= dt;
    let mx = 0, mz = 0, sprint = false, jump = false; const t = ai.target;
    if (ai.push) { ai.goalT = (ai.goalT || 0) - dt; if (ai.goalT <= 0) { ai.goalT = 2.5 + Math.random() * 2.5; const ng = this.mode.botGoal && this.mode.botGoal(c); if (ng) ai.goal = ng; } }
    if (t && t.alive) {
      const dx = t.pos.x - c.pos.x, dz = t.pos.z - c.pos.z, d = Math.hypot(dx, dz) || 1, w = c.weapons[c.cur].def;
      const lead = w.speed ? Math.min(d / w.speed, 0.6) * 0.8 : 0, tx = t.pos.x + t.vel.x * lead, tz = t.pos.z + t.vel.z * lead, ty = t.pos.y + t.h * 0.55;
      const yaw = Math.atan2(tx - c.pos.x, tz - c.pos.z); c.yaw += clamp(angDiff(yaw, c.yaw), -7 * dt, 7 * dt);
      c.pitch = Math.atan2(ty - (c.pos.y + c.h * 0.6), d);
      const f = !ai.los ? 1 : d > ai.pref * 1.15 ? 1 : d < ai.pref * 0.5 ? -0.8 : 0;
      ai.strafeT -= dt; if (ai.strafeT <= 0) { ai.strafeT = 0.5 + Math.random() * 1.6; ai.strafe = pick([-1, 0, 1, 1, -1]); if (Math.random() < 0.12) jump = true; }
      mx = dx / d * f - dz / d * ai.strafe * 0.75; mz = dz / d * f + dx / d * ai.strafe * 0.75;
      sprint = d > ai.pref * 2.2 || (w.type === 'melee' && d > 3) || !!ai.forced && d > ai.pref;
      const gl = ai.push && ai.goal && !ai.forced ? Math.hypot(ai.goal.x - c.pos.x, ai.goal.z - c.pos.z) : 0;
      if (c.waterOnly) {
        const spot = gl > 16 ? ai.goal : ai.atk;
        if (spot) { const sd = this.steerWater(c, spot.x, spot.z, _c); if (sd > 5) { const k = spot === ai.atk && sd < 12 ? 0.6 : 0.2; mx = _c.x - dz / d * ai.strafe * k; mz = _c.z + dx / d * ai.strafe * k; sprint = sd > 22; if (!ai.los && sd > 9) c.yaw += clamp(angDiff(Math.atan2(_c.x, _c.z), c.yaw), -12 * dt, 12 * dt); } else { mx = -dz / d * ai.strafe * 0.7; mz = dx / d * ai.strafe * 0.7; } }
      } else if (gl > 5 && (w.type !== 'melee' || d > 14)) { const gx = (ai.goal.x - c.pos.x) / gl, gz = (ai.goal.z - c.pos.z) / gl; mx = gx - dz / d * ai.strafe * 0.35; mz = gz + dx / d * ai.strafe * 0.35; sprint = gl > 30; }
      if (ai.los && ai.react <= 0 && ai.pause <= 0 && c.cd <= 0 && c.reload <= 0 && d < (w.type === 'melee' ? w.range + t.r : w.range) && Math.abs(angDiff(yaw, c.yaw)) < 0.3) {
        const ey = yaw + ai.errY, ep = c.pitch + ai.errP, dd = Math.hypot(d, ty - c.pos.y);
        this.muzzle(c, _n); _n.set(_n.x + Math.sin(ey) * Math.cos(ep) * dd, w.type === 'launcher' ? t.pos.y + 0.2 : _n.y + Math.sin(ep) * dd, _n.z + Math.cos(ey) * Math.cos(ep) * dd);
        if (this.fire(c, _n) && --ai.burst <= 0) { ai.burst = w.type === 'auto' || w.type === 'flame' ? 4 + Math.floor(Math.random() * 7) : w.type === 'semi' ? 1 + Math.floor(Math.random() * 3) : 1; ai.pause = 0.25 + Math.random() * 0.7; }
      }
    } else {
      c.pitch *= 0.9; ai.idle -= dt;
      if (!ai.goal && ai.idle <= 0) { ai.goal = (this.mode.botGoal && this.mode.botGoal(c)) || this.world.landPointNear(ai.home.x, ai.home.z, 2, ai.home.r); if (c.waterOnly && this.world.h(ai.goal.x, ai.goal.z) > -1) { ai.goal = this.world.waterPointNear(ai.goal.x, ai.goal.z, 160); if (!ai.goal) ai.idle = 2; } }
      if (ai.goal) {
        const dx = ai.goal.x - c.pos.x, dz = ai.goal.z - c.pos.z, d = Math.hypot(dx, dz);
        if (d < 3) { ai.goal = null; ai.idle = ai.rush ? 0 : Math.random() * 3; }
        else { mx = dx / d; mz = dz / d; if (c.waterOnly) { this.steerWater(c, ai.goal.x, ai.goal.z, _c); mx = _c.x; mz = _c.z; } sprint = d > 45 || !!ai.rush; c.yaw += clamp(angDiff(Math.atan2(dx, dz), c.yaw), -5 * dt, 5 * dt); }
      } else c.yaw += Math.sin(this.time * 0.7 + c.model.phase) * dt * 0.4;
      const s = c.weapons[c.cur]; if (s.ammo < s.def.mag * 0.4) this.startReload(c);
    }
    if (ai.detour) { ai.detour.t -= dt; mx = Math.sin(ai.detour.a); mz = Math.cos(ai.detour.a); if (ai.detour.t <= 0) ai.detour = null; }
    ai.wantMove = Math.hypot(mx, mz) > 0.3;
    const kind = c.model.kind;
    if (kind === 'orca' && c.actCd <= 0 && t && t.alive && Math.hypot(t.pos.x - c.pos.x, t.pos.z - c.pos.z) < c.len * 4 + 3 + t.r) this.ability(c);
    else if (kind === 'seal' && c.swim && sprint && c.actCd <= 0 && Math.random() < dt * 0.5) this.ability(c);
    // swimmers on the move with no shot to take go under and come back up to fight
    let vert = 0; if (c.swim) { const wantY = sprint && !(t && ai.los) && ai.wantMove ? (c.waterOnly ? -3 : -1.9) : 0; vert = clamp((wantY - c.pos.y) * 1.2, -1, 1); if (t && ai.los && t.under) vert = clamp((t.pos.y - c.pos.y) * 0.8, -1, 1); }
    this.move(c, dt, mx, mz, sprint, jump, sprint, vert);
  }

  // ---------- taking over a team-mate (Skirmish) ----------
  // the ally nearest the middle of the view, or failing that the nearest one
  switchTarget() { const p = this.player; if (!p || !this.mode || !this.mode.canSwitch) return null; let best = null, bs = 1e9; for (const c of this.chars) { if (c === p || !c.alive || !c.ai || c.team !== p.team || c.vehicle) continue; const dx = c.pos.x - p.pos.x, dz = c.pos.z - p.pos.z, d = Math.hypot(dx, dz); if (d > 220) continue; const off = Math.abs(angDiff(Math.atan2(dx, dz), this.camYaw)), sc = (off < 0.5 ? off * 40 : 60 + off * 10) + d * 0.35; if (sc < bs) { bs = sc; best = c; } } return best; }
  possess(c) {
    const o = this.player; if (!c || c === o || !c.alive || !c.ai) return false;
    const tpl = c.ai; o.isPlayer = false; o.ai = Object.assign(this.newAI({ x: o.pos.x, z: o.pos.z, home: tpl.home }), { rush: tpl.rush, push: tpl.push, sight: tpl.sight }); this.botLoadout(o); o.ai.sight = tpl.sight;
    c.ai = null; c.isPlayer = true; c.dmgMul = c.accMul = c.resist = 1; c.floorHp = 0; c.inv = Math.max(c.inv, 1.2);
    const nm = o.name; o.name = c.name; c.name = nm; c.kills += o.kills; o.kills = 0; if (o.buff) { c.buff = o.buff; o.buff = null; }
    this.player = c; this.camYaw = c.yaw; this.camPitch = 0; this.camDist = 0; if (this.mode.onSwitch) this.mode.onSwitch(o, c);
    this.puff(c.pos.x, c.pos.y + c.h * 0.6, c.pos.z, 10, 0x58b6ff, 2, 0.4); audio.ui(); this.ui.pop({ icon: 'swap', title: 'Taking over', sub: c.cls.name, tone: 'var(--sky)' }); return true;
  }

  // ---------- frozen caches ----------
  spawnShard(x, z, tag, type) {
    if (!type) { const open = this.mode && this.mode.kind === 'open', ks = Object.keys(ITEMS).filter(k => open || !ITEMS[k].open); let tot = 0; for (const k of ks) tot += ITEMS[k].w; let u = Math.random() * tot; type = ks[0]; for (const k of ks) { if (u < ITEMS[k].w) { type = k; break; } u -= ITEMS[k].w; } }
    const h = this.world.h(x, z), grp = new THREE.Group(), layers = [0, 1, 2].map(i => { const m = new THREE.Mesh(iceLayer(i), ICE_MAT); m.renderOrder = 3; grp.add(m); return m; }), item = new THREE.Mesh(itemGeo(type), GLOW_MAT);
    item.position.y = 1.5; item.scale.setScalar(0.8); grp.add(item); const beam = new THREE.Mesh(BEAM_GEO, new THREE.MeshBasicMaterial({ color: ITEMS[type].col, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); beam.position.y = 6; grp.add(beam); grp.position.set(x, h > -0.3 ? h - 0.15 : -0.5, z); grp.rotation.y = Math.random() * 6.28; this.scene.add(grp);
    const sh = { x, y: grp.position.y, z, type, hp: 170, max: 170, grp, layers, item, free: false, tag, ph: Math.random() * 6 }; this.shards.push(sh); return sh;
  }
  removeShards(tag) { for (let i = this.shards.length - 1; i >= 0; i--) if (tag === undefined || this.shards[i].tag === tag) { this.scene.remove(this.shards[i].grp); this.shards.splice(i, 1); } }
  hitShard(sh, dmg, at) {
    if (sh.free || dmg <= 0) return; sh.hp -= dmg; const f = sh.hp / sh.max, near = this.fx.near(at); sh.jolt = 1;
    if (near) { this.fx.debris(at, UP, 3, 0xd9f2ff, 4.5, 0.12); audio.burst(0.06, 2600, 0.25, 4); }
    sh.layers[0].visible = f > 0.66; sh.layers[1].visible = f > 0.33;
    if (sh.hp <= 0) { sh.free = true; sh.layers[2].visible = false; _a.set(sh.x, sh.y + 1.4, sh.z); if (near) { for (let i = 0; i < 4; i++) this.fx.debris(_a, UP, 5, i % 2 ? 0xbfe6fb : 0xffffff, 7, 0.2); this.puff(sh.x, sh.y + 1.2, sh.z, 10, 0xe6f7ff, 2.5, 0.6); audio.burst(0.25, 1800, 0.4, 2); } }
  }
  shardsIn(x, y, z, r, dmg) { for (const sh of this.shards) { if (sh.free) continue; const d = Math.hypot(sh.x - x, sh.z - z); if (d < r + 1.4 && Math.abs(sh.y + 1.3 - y) < r + 2.5) this.hitShard(sh, dmg * (1 - 0.5 * clamp(d / r, 0, 1)), _c.set(sh.x, sh.y + 1.3, sh.z)); } }
  updateShards(dt) {
    const p = this.player;
    for (let i = this.shards.length - 1; i >= 0; i--) { const sh = this.shards[i], it = sh.item; it.rotation.y += dt * (sh.free ? 2.4 : 0.7); sh.jolt = Math.max(0, (sh.jolt || 0) - dt * 5); sh.grp.rotation.z = Math.sin(this.time * 60) * 0.03 * sh.jolt;
      if (!sh.free) continue; it.position.y = 1.3 + Math.sin(this.time * 2.4 + sh.ph) * 0.18; it.scale.setScalar(1.05 + Math.sin(this.time * 5 + sh.ph) * 0.06);
      if (Math.random() < dt * 5) this.part({ x: sh.x + (Math.random() - 0.5) * 1.2, y: sh.y + 0.6 + Math.random() * 1.4, z: sh.z + (Math.random() - 0.5) * 1.2, vy: 1.2, max: 0.8, size: 0.14, col: ITEMS[sh.type].col, a: 0.9, grow: 0.3, k: 2 });
      if (p && p.alive && !p.vehicle && Math.hypot(p.pos.x - sh.x, p.pos.z - sh.z) < 2.3 + p.r && Math.abs(p.pos.y - sh.y) < 4) { this.scene.remove(sh.grp); this.shards.splice(i, 1); this.collect(p, sh.type); } }
  }
  collect(p, type) {
    const it = ITEMS[type]; p.buff = p.buff || {}; audio.coin(); this.puff(p.pos.x, p.pos.y + p.h * 0.6, p.pos.z, 12, it.col, 2.2, 0.4);
    if (it.t) p.buff[type] = this.time + it.t; if (type === 'ration') p.hp = p.maxHp;
    if (type === 'stash') { if (this.mode.earn && this.mode.earn(0.3, 'Frozen stash')) return; this.ui.pop({ icon: 'coin', title: it.name, sub: 'Already picked clean', tone: it.css }); return; }
    this.ui.pop({ icon: it.icon, title: it.name, sub: it.sub, tone: it.css });
  }

  // ---------- the battleship's guns ----------
  // Everything lays on the point under the crosshair, out to the horizon. Each turret fires along the bearing it has
  // actually reached, at the elevation that carries its shell that far, so the slow mounts have to catch up first.
  shipGuns(v, p, inp, dt) {
    const GN = VEH[v.type].guns, W = this.world, cam = this.camera.position, dir = this.vDir, M = v.model.guns; let T = 900;
    for (let t = 40; t < 900; t += 6) { const x = cam.x + dir.x * t, z = cam.z + dir.z * t; if (cam.y + dir.y * t < Math.max(W.h(x, z), 0)) { T = t; break; } }
    const ax = cam.x + dir.x * T, az = cam.z + dir.z * T, ay = Math.max(W.h(ax, az), 0); v.aimYaw = Math.atan2(ax - v.pos.x, az - v.pos.z);
    if (!this.aimRing) { this.aimRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 6, 48), new THREE.MeshBasicMaterial({ color: 0xff7a1a, fog: false, depthTest: false, transparent: true, opacity: 0.9 })); this.aimRing.rotation.x = Math.PI / 2; this.aimRing.renderOrder = 9; this.scene.add(this.aimRing); }
    this.aimRing.visible = true; this.aimRing.position.set(ax, ay + 0.6, az); this.aimRing.scale.setScalar(v.cd3 <= 0 ? GN.siege.blast : GN.main.blast);
    const lay = (t, G) => { // muzzle position and launch direction for one mount
      const ya = v.yaw + t.yaw, sv = Math.sin(v.yaw), cv = Math.cos(v.yaw), bx = v.pos.x + cv * t.x + sv * t.z, bz = v.pos.z - sv * t.x + cv * t.z, by = v.pos.y + t.y + t.ex[1], d = Math.hypot(ax - bx, az - bz), dy = ay - by, v2 = G.speed * G.speed, disc = v2 * v2 - G.g * (G.g * d * d + 2 * dy * v2);
      t.th = clamp(disc < 0 ? 0.78 : Math.atan((v2 - Math.sqrt(disc)) / (G.g * d)), -0.08, 0.8); const ct = Math.cos(t.th), L = t.blen + t.ex[2];
      _b.set(bx + Math.sin(ya) * L * ct, by + Math.sin(t.th) * L, bz + Math.cos(ya) * L * ct); _c.set(Math.sin(ya) * ct, Math.sin(t.th), Math.cos(ya) * ct); };
    const fire = (t, G, n, spread, off) => { lay(t, G); t.kick = 1; const rx = Math.cos(v.yaw + t.yaw), rz = -Math.sin(v.yaw + t.yaw);
      for (let i = 0; i < n; i++) { const o = n > 1 ? (i - (n - 1) / 2) * off : 0; _a.set(_b.x + rx * o, _b.y, _b.z + rz * o); _n.set(_c.x + (Math.random() - 0.5) * spread, _c.y + (Math.random() - 0.5) * spread, _c.z + (Math.random() - 0.5) * spread).normalize(); this.shoot(_a, _n, G.speed, G.g, G.dmg, p, 16, G.blast, 0xffffff, G.size);
        this.puff(_a.x, _a.y, _a.z, G.blast > 20 ? 16 : G.blast > 6 ? 7 : 2, 0xffffff, G.size * 3 + 1.5, G.size + 0.4); if (G.blast > 6) for (let q = 0; q < (G.blast > 20 ? 8 : 3); q++) this.part({ x: _a.x, y: _a.y, z: _a.z, vx: _n.x * (4 + q * 2), vy: 1 + Math.random() * 2, vz: _n.z * (4 + q * 2), max: 2.4, size: G.size * 1.6, col: 0x9aa6b8, k: 3, grow: 4, a: 0.5, drag: 1.2 }); } };
    for (const t of M.main) lay(t, GN.main); for (const t of M.sec) lay(t, GN.sec); lay(M.siege, GN.siege);
    if (inp.fire && v.cd <= 0) { const ready = M.main.filter(t => t.on); if (ready.length) { v.cd = GN.main.cd; for (const t of ready) fire(t, GN.main, 3, 0.014, 1.9); audio.explode(0); this.shake = Math.max(this.shake, 0.45); } }
    if (inp.ads && v.cd2 <= 0) { const ready = M.sec.filter(t => t.on); if (ready.length) { v.cd2 = GN.sec.cd; v.shots2 = ((v.shots2 | 0) + 1) % ready.length; fire(ready[v.shots2], GN.sec, 2, 0.02, 1); audio.shot('launcher', 0); this.shake = Math.max(this.shake, 0.1); } }
    if (inp.take('special')) { if (v.cd3 > 0) this.ui.toast(`Siege gun reloading: ${Math.ceil(v.cd3)} s`); else if (!M.siege.on) this.ui.toast('Siege gun still traversing. Hold your aim.'); else { v.cd3 = GN.siege.cd; fire(M.siege, GN.siege, 1, 0.004, 0); audio.explode(0); audio.burst(0.9, 300, 0.9, 0.5); this.shake = 1.4; v.speed -= 1.2; } }
  }

  // ---------- vehicles ----------
  spawnVehicle(type, x, z, yaw = 0, ac) { const model = makeVehicle(type, ac), v = { type, pos: V().set(x, this.world.ground(x, z), z), yaw, speed: 0, model, driver: null, cd: 0, cd2: 0, cd3: 0, shots: 0, towing: null, towedBy: null, hp: VEH[type].hp || Math.round(120 + (1 - VEH[type].resist) * 700), f: null, dead: false }; this.scene.add(model.root); this.vehicles.push(v); this.placeVehicle(v); return v; }
  placeVehicle(v) {
    const w = this.world, s = VEH[v.type], x = v.pos.x, z = v.pos.z; v.pos.y = s.water ? Math.max(w.h(x, z), s.float || 0) : w.ground(x, z) + 0.06; // a little clearance so treads and skis never share a plane with the snow
    const e = Math.max(1.2, s.r * 0.8); _n.set(w.h(x - e, z) - w.h(x + e, z), 2 * e, w.h(x, z - e) - w.h(x, z + e)).normalize(); if (s.water || v.pos.y <= -0.3) _n.set(0, 1, 0);
    _q.setFromAxisAngle(UP, v.yaw); _q2.setFromUnitVectors(UP, _n); v.model.root.quaternion.copy(_q2).multiply(_q); v.model.root.position.copy(v.pos);
  }
  // orcas cannot climb aboard: they link to their own faction's unmanned hardware from the water nearby
  nearVehicle(p) { if (!this.mode || this.mode.kind !== 'open') return null; let best = null, bd = 1e9; for (const v of this.vehicles) { const s = VEH[v.type]; if (v.driver || v.dead || s.tow || v.towedBy || v.slide || (p.waterOnly && s.f !== 'orcas')) continue; let d = Math.hypot(v.pos.x - p.pos.x, v.pos.z - p.pos.z) - s.r; if (s.ship) { const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), t = clamp((p.pos.x - v.pos.x) * fx + (p.pos.z - v.pos.z) * fz, -42, 42); d = Math.hypot(p.pos.x - v.pos.x - fx * t, p.pos.z - v.pos.z - fz * t) - 10; } const reach = s.ship ? 7 : p.waterOnly ? (s.fixed ? 48 : 22) : 3.2; if (d < reach && d < bd) { bd = d; best = v; } } return best; }
  hitchTarget(v) { if (v.towing || (v.type !== 'waddle' && v.type !== 'buggy')) return null; return this.vehicles.find(t => VEH[t.type].tow && !t.towedBy && Math.hypot(t.pos.x - v.pos.x, t.pos.z - v.pos.z) < 7.5) || null; }
  // what the tow key would do right now: slide the Manta off if water is close, otherwise drop the trailer
  towAction(v) { const t = v.towing; if (!t) return null; if (t.type === 'mantaTrailer') { const wp = this.world.waterPointNear(t.pos.x, t.pos.z, 28, -1.0, 4); if (wp) return { kind: 'release', wp }; } return { kind: 'unhitch' }; }
  tow(v) {
    const act = this.towAction(v), t = v.towing; if (!act) return;
    if (act.kind === 'unhitch') { v.towing = null; t.towedBy = null; this.ui.toast(t.type === 'mantaTrailer' ? 'Trailer unhitched. Tow it near water to launch the Manta.' : 'Trailer unhitched.'); return; }
    // the trailer stays hitched and empties; the Manta slides off the back into the water
    this.scene.remove(t.model.root); t.type = 'trailer'; t.model = makeVehicle('trailer'); this.scene.add(t.model.root); this.placeVehicle(t);
    const m = this.spawnVehicle('manta', t.pos.x, t.pos.z, t.yaw); m.slide = { x0: t.pos.x, z0: t.pos.z, y0: t.pos.y + 0.75, x1: act.wp.x, z1: act.wp.z, t: 0 }; m.model.root.position.y = m.slide.y0; this.ui.toast('Manta released!'); audio.coin();
  }
  // vehicles take damage and can be wrecked: burnt out, slumped, and useless
  hitVehicle(v, dmg, by) { if (v.dead || dmg <= 0) return; v.hp -= dmg; if (v.hp <= 0) this.wreckVehicle(v, by); }
  wreckVehicle(v, by) {
    v.dead = true; if (v.driver) { const d = v.driver; this.exitVehicle(d); if (d.isPlayer) this.ui.toast('Your vehicle has been destroyed!'); }
    if (v.towing) { v.towing.towedBy = null; v.towing = null; } if (v.towedBy) { v.towedBy.towing = null; v.towedBy = null; }
    v.model.root.traverse(o => { if (!o.isMesh || o.material === this.fx.decalMat || o.material === this.fx.scorchMat) return; if (o.material.map) o.material.color.set(0x4a4f5a); else o.material = BURNT; });
    v.model.root.rotateZ(0.1 + Math.random() * 0.1); v.model.root.rotateX((Math.random() - 0.5) * 0.12); v.model.root.position.y -= VEH[v.type].water ? 0.5 : 0.12;
    _pv.set(v.pos.x, v.pos.y + 1.2, v.pos.z); const pd = this.player ? _pv.distanceTo(this.player.pos) : 999; audio.explode(pd); if (pd < 40) this.shake = Math.max(this.shake, 0.6);
    this.puff(_pv.x, _pv.y, _pv.z, 20, 0xffffff, 6, 0.9); this.fx.debris(_pv, UP, 14, 0x38404f, 9, 0.3); this.fx.debris(_pv, UP, 8, FACTIONS[v.f] ? FACTIONS[v.f].color : 0x8a96a8, 8, 0.22);
    if (by && by.isPlayer) this.ui.pop({ icon: 'blast', title: 'Wrecked', sub: VEH[v.type].name, key: 'wreck:' + VEH[v.type].name, tone: 'var(--red)' });
    if (by && by.isPlayer && this.mode.onDestroy) this.mode.onDestroy('vehicle', v.f, v);
  }
  enterVehicle(c, v) { c.vehicle = v; v.driver = c; c.vel.set(0, 0, 0); c.remote = !!c.waterOnly && !VEH[v.type].ship; if (c.isPlayer) { if (VEH[v.type].ship) this.ui.toast('Left mouse: main battery · Right mouse: secondary guns · Q: siege gun'); if (c.remote) this.ui.toast(`Echolocation link: ${VEH[v.type].name}`); if (VEH[v.type].gun2) this.ui.toast('Right mouse / aim button fires the bow machine guns'); } }
  exitVehicle(c) { const v = c.vehicle; if (!v) return; v.driver = null; v.speed = 0; c.vehicle = null; if (this.aimRing) this.aimRing.visible = false; if (c.remote) { c.remote = false; return; } const ex = VEH[v.type].r + 1.4; c.pos.x += Math.cos(v.yaw) * ex; c.pos.z -= Math.sin(v.yaw) * ex; c.pos.y = this.world.ground(c.pos.x, c.pos.z); c.model.root.visible = true; }
  driveVehicle(v, dt, thr, steer) {
    const s = VEH[v.type], w = this.world, h = w.h(v.pos.x, v.pos.z), wet = h < -0.6;
    if (s.fixed) { v.cd -= dt; v.cd2 -= dt; v.model.update(v, dt, 0, this.time); return; }
    let max = s.max; if (s.water ? !wet : wet) max = s.water ? 2 : 4;
    const target = thr * (thr < 0 ? max * 0.4 : max); v.speed += clamp(target - v.speed, -s.acc * 2 * dt, s.acc * dt);
    if (Math.abs(v.speed) > max) v.speed *= 0.94;
    v.yaw -= steer * s.turn * dt * clamp(v.speed / 6, -1, 1);
    const ox = v.pos.x, oz = v.pos.z; v.pos.x += Math.sin(v.yaw) * v.speed * dt; v.pos.z += Math.cos(v.yaw) * v.speed * dt;
    if (!s.water) { const nh = w.h(v.pos.x, v.pos.z); if (nh > h + 0.001 && nh > 0) { const sl = w.slope(v.pos.x, v.pos.z); if (sl > 0.72) { v.pos.x = ox; v.pos.z = oz; v.speed *= 0.6; } else if (sl > 0.15) { const f = clamp(1.15 - sl * 1.25, 0.25, 1); v.pos.x = ox + (v.pos.x - ox) * f; v.pos.z = oz + (v.pos.z - oz) * f; if (f < 0.7) v.speed *= 0.985; } } }
    if (s.ship) { const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw); let shoal = false; for (const o of [43, 22, 0, -22, -43]) if (w.h(v.pos.x + fx * o, v.pos.z + fz * o) > -2.2) shoal = true; if (shoal) { v.pos.x = ox; v.pos.z = oz; if (Math.abs(v.speed) > 1.5 && v.driver && v.driver.isPlayer && this.time - (v.warnT || -9) > 4) { v.warnT = this.time; this.ui.toast('WARN:Too shallow. The Leviathan needs deep water.'); } v.speed *= 0.5; }
}
    else if (w.collide(v.pos, s.r)) v.speed *= 0.9;
    v.pos.x = clamp(v.pos.x, X0 + 25, -X0 - 25); v.pos.z = clamp(v.pos.z, Z0 + 25, -Z0 - 25);
    if (s.water && w.h(v.pos.x, v.pos.z) > -0.5 && w.h(v.pos.x, v.pos.z) >= h) { v.pos.x = ox; v.pos.z = oz; v.speed = 0; }
    this.placeVehicle(v); v.cd -= dt; v.cd2 -= dt; v.cd3 -= dt; v.model.update(v, dt, steer, this.time);
    if (v.towing) { const t = v.towing, hx = v.pos.x - Math.sin(v.yaw) * (s.r + 0.5), hz = v.pos.z - Math.cos(v.yaw) * (s.r + 0.5), dx = hx - t.pos.x, dz = hz - t.pos.z, d = Math.hypot(dx, dz) || 1; t.yaw = Math.atan2(dx, dz); t.pos.x = hx - dx / d * 3.4; t.pos.z = hz - dz / d * 3.4; this.placeVehicle(t); t.model.update({ speed: v.speed }, dt, 0, this.time); }
    if (Math.abs(v.speed) > 8) { for (const o of this.chars) if (o.alive && o !== v.driver && this.hostile(v.driver, o) && Math.hypot(o.pos.x - v.pos.x, o.pos.z - v.pos.z) < s.r + o.r + 0.3 && this.time - (o.ranOver || -9) > 0.8) { o.ranOver = this.time; this.damage(o, 45 + Math.abs(v.speed) * 2.5, v.driver, 'roadkill'); } if (Math.random() < 0.5) { if (!s.water) this.puff(v.pos.x - Math.sin(v.yaw) * 1.5, v.pos.y + 0.2, v.pos.z - Math.cos(v.yaw) * 1.5, 1, 0xffffff, 1.5, 0.7); } }
  }

  // ---------- player ----------
  updatePlayer(dt) {
    const p = this.player, inp = this.input, w = this.world; inp.update();
    this.camYaw -= inp.lookX; this.camPitch = clamp(this.camPitch - inp.lookY * (this.settings.invertY ? -1 : 1), -1.15, 1.2); inp.lookX = inp.lookY = 0;
    if (inp.take('pause')) this.ui.pause(); if (inp.take('map')) this.ui.toggleMap();
    if (inp.take('switch') && this.mode.canSwitch) { const t = this.switchTarget(); if (t) { this.possess(t); return; } else this.ui.toast('No team-mate close enough to take over.'); }
    const slot = p.weapons[p.cur], wd = slot.def, v = p.vehicle;
    const ads = inp.ads && p.alive && !v, cp = Math.cos(this.camPitch), dir = this.vDir.set(Math.sin(this.camYaw) * cp, Math.sin(this.camPitch), Math.cos(this.camYaw) * cp);
    if (p.alive) {
      // gentle aim assist for touch
      if (inp.touch && !v) { let best = null, ba = 0.14; for (const o of this.chars) { if (!o.alive || !this.hostile(p, o)) continue; const d = p.pos.distanceTo(o.pos); if (d > wd.range || d < 2) continue; const a = Math.abs(angDiff(Math.atan2(o.pos.x - p.pos.x, o.pos.z - p.pos.z), this.camYaw)); if (a < ba) { ba = a; best = o; } } if (best) { const d = Math.hypot(best.pos.x - p.pos.x, best.pos.z - p.pos.z); this.camYaw += angDiff(Math.atan2(best.pos.x - p.pos.x, best.pos.z - p.pos.z), this.camYaw) * Math.min(1, dt * 4); this.camPitch += (Math.atan2(best.pos.y + best.h * 0.5 - p.pos.y - p.h * 0.9, d) + 0.06 - this.camPitch) * Math.min(1, dt * 2.5); } }
      if (v) {
        this.driveVehicle(v, dt, inp.mz, inp.mx);
        if (!p.remote) { p.pos.copy(v.pos); p.yaw = v.yaw; p.vel.set(Math.sin(v.yaw) * v.speed, 0, Math.cos(v.yaw) * v.speed); }
        else { p.vel.set(0, 0, 0); if (Math.hypot(v.pos.x - p.pos.x, v.pos.z - p.pos.z) > 170) { this.ui.toast('Echolocation link lost: out of range'); this.exitVehicle(p); return; } }
        const vd = VEH[v.type], G = vd.gun;
        if (vd.ship) this.shipGuns(v, p, inp, dt);
        if (v.model.turret) { v.model.turret.rotation.y = this.camYaw - v.yaw; v.model.elev.rotation.x = -clamp(this.camPitch + 0.06, -0.12, 0.45) - (vd.elevBase || 0); }
        const G2 = vd.gun2; if (G2 && inp.ads && v.cd2 <= 0) { // hull machine guns: fixed forward, nudged toward the crosshair when it is ahead
          v.cd2 = G2.cd; const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), side = (v.shots2 = !v.shots2) ? 1 : -1; _b.set(v.pos.x + fx * 3.7 - fz * 0.78 * side, v.pos.y + 1.0, v.pos.z + fz * 3.7 + fx * 0.78 * side); _c.copy(this.aim).sub(_b).normalize();
          if (_c.x * fx + _c.z * fz < 0.9) _c.set(fx, 0.02, fz); _c.set(_c.x + (Math.random() - 0.5) * 0.03, _c.y + (Math.random() - 0.5) * 0.03, _c.z + (Math.random() - 0.5) * 0.03).normalize();
          this.shoot(_b, _c, G2.speed, 0, G2.dmg, p, 0.6, 0, 0xffffff, G2.size); if (side > 0) audio.shot('auto', 0); }
        if (G && inp.fire && v.cd <= 0) {
          v.cd = G.cd; if (G.salvo && ++v.shots >= G.salvo) { v.shots = 0; v.cd = G.reload; this.ui.toast('Reloading rocket pods…'); }
          v.model.kick = 1; const sy = Math.sin(this.camYaw), cy = Math.cos(this.camYaw);
          _b.set(v.pos.x + Math.sin(v.yaw) * G.tz + sy * G.fwd, v.pos.y + G.h, v.pos.z + Math.cos(v.yaw) * G.tz + cy * G.fwd);
          if (G.g > 0) this.ballistic(_b, this.aim, G.speed, G.g, _c); else _c.copy(this.aim).sub(_b).normalize();
          if (G.spread) _c.set(_c.x + (Math.random() - 0.5) * G.spread, _c.y + (Math.random() - 0.5) * G.spread, _c.z + (Math.random() - 0.5) * G.spread).normalize();
          this.shoot(_b, _c, G.speed, G.g, G.dmg, p, 5, G.blast, 0xffffff, G.size); this.puff(_b.x, _b.y, _b.z, G.dmg > 60 ? 9 : 3, 0xffffff, 2.5, 0.5); audio.shot(G.dmg > 60 ? 'launcher' : 'sniper', 0); this.shake = Math.max(this.shake, G.dmg > 60 ? 0.4 : 0.12);
        }
        if (inp.take('special')) { if (v.towing) this.tow(v); else if (this.mode.onVehicleSpecial) this.mode.onVehicleSpecial(v); }
        if (inp.take('use')) { const ht = this.hitchTarget(v); if (ht) { v.towing = ht; ht.towedBy = v; this.ui.toast('Trailer hitched. Tow the Manta to the water to launch it.'); } else this.exitVehicle(p); }
      } else {
        const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
        // depth follows the view: swim forward while looking down to dive, up to rise. Space rises, Z sinks.
        let vert = 0, hk = 1; const sp = Math.sin(this.camPitch);
        if (p.swim) { if (p.under) { vert = sp * inp.mz * 1.5; hk = Math.max(0.3, Math.cos(this.camPitch)); } else if (this.camPitch < -0.3 && inp.mz > 0.2) vert = sp * inp.mz * 1.5; if (inp.up) vert += 1; if (inp.down) vert -= 1;
          if (!this.swimTip && !p.waterOnly) { this.swimTip = true; this.ui.toast(inp.touch ? 'Swim forward while looking down to dive, up to surface.' : 'Look down and swim forward to dive. Space rises, Z sinks.'); } }
        this.move(p, dt, (fx * inp.mz - fz * inp.mx) * hk, (fz * inp.mz + fx * inp.mx) * hk, inp.sprint && !ads && inp.mz > 0, inp.take('jump'), inp.act, vert);
        if (inp.take('act')) this.ability(p);
        const firing = inp.fire || ads || this.time - p.lastShot < 0.5, moving = Math.hypot(p.vel.x, p.vel.z) > 1;
        if (firing || !moving) p.yaw += angDiff(this.camYaw, p.yaw) * Math.min(1, dt * (firing ? 25 : 6)); else p.yaw += angDiff(Math.atan2(p.vel.x, p.vel.z), p.yaw) * Math.min(1, dt * 10);
        p.pitch = this.camPitch;
        if (inp.take('swap')) this.switchWeapon(p, (p.cur + 1) % p.weapons.length); if (inp.take('w1')) this.switchWeapon(p, 0); if (inp.take('w2')) this.switchWeapon(p, 1);
        if (inp.take('reload')) this.startReload(p);
        if (inp.fire) { if (Math.abs(angDiff(this.camYaw, p.yaw)) < 0.5) this.fire(p, this.aim, ads ? 0.4 : 1); }
        if (inp.take('special')) this.useSpecial(p, this.aim);
        if (inp.take('use')) { const nv = this.nearVehicle(p); if (nv) this.enterVehicle(p, nv); else this.mode.onUse && this.mode.onUse(); }
      }
      inp.take('jump'); inp.take('act');
    } else { this.camYaw += dt * 0.3; inp.edges = {}; }
    // camera
    const big = Math.max(1, p.h / 1.7), vs = v ? VEH[v.type] : null, dist = (v ? vs.cam : ads ? (wd.type === 'sniper' ? 1.4 : 2.6) : 5.4) * (v ? 1 : 0.5 + 0.5 * big), fov = ads ? (wd.type === 'sniper' ? 24 : 48) : p.sliding ? 76 : 68;
    const scoped = ads && wd.type === 'sniper'; if (scoped !== this.scoped) { this.scoped = scoped; document.body.classList.toggle('scoped', scoped); }
    if (Math.abs(this.camera.fov - fov) > 0.1) { this.camera.fov = lerp(this.camera.fov, fov, Math.min(1, dt * 10)); this.camera.updateProjectionMatrix(); }
    const pp = v ? v.pos : p.pos, pivot = this.vPivot.set(pp.x, pp.y + (v ? vs.camH || 2.2 : p.h * 0.95), pp.z), rx = -Math.cos(this.camYaw), rz = Math.sin(this.camYaw), sh = (v ? 0 : ads ? 0.55 : 0.85) * Math.sqrt(big);
    let D = dist; for (let s = 0.25; s <= 1.001; s += 0.125) { const t = dist * s; if (w.pointBlocked(pivot.x - dir.x * t + rx * sh, pivot.y - dir.y * t + 0.2, pivot.z - dir.z * t + rz * sh)) { D = Math.max(0.6, t - dist * 0.125 - 0.2); break; } }
    this.camDist = lerp(this.camDist || D, D, D < (this.camDist || D) ? 1 : Math.min(1, dt * 6));
    const cam = this.camera; cam.position.set(pivot.x - dir.x * this.camDist + rx * sh, pivot.y - dir.y * this.camDist + 0.35, pivot.z - dir.z * this.camDist + rz * sh);
    if (p.under && !v) { cam.position.y = Math.max(cam.position.y, w.h(cam.position.x, cam.position.z) + 0.4); if (cam.position.y > -0.3 && cam.position.y < 0.25) cam.position.y = cam.position.y > -0.03 ? 0.25 : -0.3; }
    else cam.position.y = Math.max(cam.position.y, w.ground(cam.position.x, cam.position.z) + 0.4, 0.3);
    const uw = cam.position.y < -0.05 && w.h(cam.position.x, cam.position.z) < -0.3; if (uw !== !!this.uw) this.setUnderwater(uw);
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt * 2); cam.position.x += (Math.random() - 0.5) * this.shake * 0.5; cam.position.y += (Math.random() - 0.5) * this.shake * 0.5; }
    cam.rotation.set(this.camPitch, this.camYaw + Math.PI, 0);
    // aim point: march the crosshair ray
    const range = (v ? 160 : wd.type === 'melee' ? 6 : wd.range) + this.camDist; let hitT = range; this.aimEnemy = null;
    for (let t = this.camDist + 1; t < range; t += 1.3) {
      const x = cam.position.x + dir.x * t, y = cam.position.y + dir.y * t, z = cam.position.z + dir.z * t;
      if (w.pointBlocked(x, y, z) || (y < -0.4 && !p.under && !this.uw)) { hitT = t; break; }
      let found = false; for (const o of this.chars) { if (!o.alive || o === p) continue; const dx = o.pos.x - x, dy = o.pos.y + o.h * 0.5 - y, dz = o.pos.z - z; if (dx * dx + dy * dy * 0.6 + dz * dz < (o.r + 0.5) ** 2) { found = true; if (this.hostile(p, o)) this.aimEnemy = o; break; } }
      if (found) { hitT = t; break; }
    }
    this.aim.set(cam.position.x + dir.x * hitT, cam.position.y + dir.y * hitT, cam.position.z + dir.z * hitT);
  }

  // ---------- per-frame ----------
  animate(c, dt) {
    const m = c.model; c.recoil = Math.max(0, c.recoil - dt * 9); c.swing = Math.max(0, c.swing - dt); c.flash = Math.max(0, c.flash - dt * 6);
    if (!c.alive) c.deadT += dt;
    // The body follows the way the animal is travelling while the head and weapon stay on the aim. Orcas carry the
    // weapon on a ring mount that can face any way; penguins and seals twist at the waist, and step backwards rather
    // than turn their back on the target.
    if (c.roll > 0) c.roll -= dt;
    if (c.whack > 0) { if (!c.alive) c.whack = 0; else { c.whack += dt; if (!c.whackHit && c.whack >= 0.6) { c.whackHit = true; this.whackLand(c); } if (c.whack > 1.12) c.whack = 0; } }
    if (c.bodyYaw == null) c.bodyYaw = c.yaw;
    if (c.vehicle || !c.alive) { if (c.vehicle) c.bodyYaw = c.yaw; }
    else { const sp = Math.hypot(c.vel.x, c.vel.z), orca = c.model.kind === 'orca', max = orca ? 9 : c.sliding || (c.swim && c.model.kind === 'biped') ? 0 : c.model.kind === 'seal' ? 0.75 : 1.0; let tgt = orca ? c.bodyYaw : c.yaw; c.back = false;
      if (sp > (orca ? 1.2 : 0.8)) { let md = Math.atan2(c.vel.x, c.vel.z), rel = angDiff(md, c.yaw); if (!orca && Math.abs(rel) > 1.9) { md += Math.PI; rel = angDiff(md, c.yaw); c.back = true; } tgt = orca ? md : c.yaw + clamp(rel, -max, max); }
      const wh = c.whack > 0 && c.whack < 0.85; if (wh) tgt = c.whackYaw + Math.PI;
      c.bodyYaw += angDiff(tgt, c.bodyYaw) * Math.min(1, dt * (wh ? 9 : orca ? 4.5 : 9));
      if (!orca) { const tw = angDiff(c.yaw, c.bodyYaw); if (Math.abs(tw) > max) c.bodyYaw = c.yaw - Math.sign(tw) * max; } }
    c.twist = angDiff(c.yaw, c.bodyYaw);
    const hs = Math.hypot(c.vel.x, c.vel.z), wetA = c.swim && c.alive && !c.vehicle; c.diveP = lerp(c.diveP, wetA ? clamp(-Math.atan2(c.vy, Math.max(hs, 2.5)), -0.95, 0.95) : 0, Math.min(1, dt * 6)); m.root.rotation.x = c.diveP;
    if (wetA && !c.under && dt > 0 && (c.sprinting || c.dash > 0) && hs > 4 && this.player && Math.abs(c.pos.x - this.player.pos.x) + Math.abs(c.pos.z - this.player.pos.z) < 110 && Math.random() < dt * 9) { // spray thrown up by a sprint
      const bx = Math.sin(c.bodyYaw), bz = Math.cos(c.bodyYaw), back = (c.len || 0.3) * 1.2; this.drop(c.pos.x - bx * back, 0.05, c.pos.z - bz * back, 1, 2.2, 1.2 * c.sc, 0.09); }
    if (wetA && c.under && dt > 0 && this.player && Math.abs(c.pos.x - this.player.pos.x) + Math.abs(c.pos.z - this.player.pos.z) < 90) { // breath from the mouth, a trail from whatever is doing the kicking
      const fx = Math.sin(c.bodyYaw), fz = Math.cos(c.bodyYaw), orca = m.kind === 'orca', seal = m.kind === 'seal';
      c.breathT -= dt; if (c.breathT <= 0) { c.breathT = 2 + Math.random() * 2.5; const hd = orca ? c.len * 1.6 : seal ? 1.0 * c.sc : 0.5; this.bubble(c.pos.x + fx * hd, c.pos.y + c.h * (orca ? 0.75 : seal ? 0.6 : 0.5), c.pos.z + fz * hd, orca ? 5 : 3, orca ? 0.15 : 0.08, 0.2); }
      if (hs > 1.5 && Math.random() < dt * (2 + hs * 0.9)) { const bk = orca ? c.len * 1.9 : seal ? 1.1 * c.sc : 0.9; this.bubble(c.pos.x - fx * bk, c.pos.y + c.h * 0.35, c.pos.z - fz * bk, 1, orca ? 0.12 : 0.06, orca ? 0.9 : 0.4); }
    }
    m.animate(c, dt, this.time);
    const cw = c.vehicle && !c.remote && VEH[c.vehicle.type].crew;
    if (cw) { // the gun crew stands at the breech and turns with the piece
      const v = c.vehicle, G = VEH[v.type].gun, ya = v.yaw + (v.model.turret ? v.model.turret.rotation.y : 0), sn = Math.sin(ya), cs = Math.cos(ya), x = v.pos.x + cs * cw[0] + sn * cw[1], z = v.pos.z - sn * cw[0] + cs * cw[1];
      m.root.visible = true; m.root.position.set(x, this.world.ground(x, z), z); c.bodyYaw = ya; c.twist = 0; c.crew = clamp(1 - Math.max(0, v.cd) / G.cd, 0, 1); }
    else if (c.vehicle && !c.remote) { const s = VEH[c.vehicle.type].seat; c.crew = null; m.root.visible = s > -5; m.root.position.set(c.pos.x, c.pos.y + s, c.pos.z); }
    else { c.crew = null; m.root.position.set(c.pos.x, c.pos.y - (c.alive ? 0 : Math.max(0, c.deadT - 3) * 0.6), c.pos.z); }
    m.root.rotation.y = c.bodyYaw;
  }
  frame(dt) {
    dt = Math.min(dt, 0.05); const w = this.world;
    if (!this.mode) { // menu attract camera
      this.attractT += dt * 0.05; const l = w.locById.huddle, a = this.attractT; this.camera.position.set(l.x + Math.cos(a) * 150, l.y + 46, l.z + Math.sin(a) * 150); this.camera.lookAt(l.x, l.y + 12, l.z);
      w.update(dt, this.camera, _a.set(l.x, l.y, l.z)); this.renderer.render(this.scene, this.camera); return;
    }
    if (this.paused) { this.renderer.render(this.scene, this.camera); return; }
    this.time += dt; const p = this.player;
    this.mode.update(dt);
    if (!this.mode) return;
    for (const c of this.chars) {
      c.cd -= dt; c.specialCd -= dt; c.inv -= dt; if (c.buff && c.buff.thaw > this.time) { c.specialCd -= dt * 2; if (c.actCd > 0) c.actCd -= dt * 2; }
      if (c.reload > 0) { c.reload -= dt; if (c.reload <= 0) c.weapons[c.cur].ammo = c.weapons[c.cur].def.mag; }
      if (c.alive) { if (this.time - c.lastHit > 6 && c.hp < c.maxHp) c.hp = Math.min(c.maxHp, c.hp + dt * (c.isPlayer ? 7 : 3)); if (c.ai) this.updateBot(c, dt); }
    }
    if (p) this.updatePlayer(dt);
    // parked vehicles are solid and only drawn nearby
    for (const v of this.vehicles) { if (v.slide) { const sl = v.slide; sl.t += dt / 1.5; const k = Math.min(1, sl.t), e = k * k * (3 - 2 * k); v.pos.x = lerp(sl.x0, sl.x1, e); v.pos.z = lerp(sl.z0, sl.z1, e); this.placeVehicle(v); v.model.root.position.y = lerp(sl.y0, v.pos.y, e) + Math.sin(k * Math.PI) * 0.25; v.model.root.rotation.x += (1 - e) * 0.25; if (k >= 1) { v.slide = null; this.puff(v.pos.x, 0.3, v.pos.z, 16, 0xffffff, 3.5, 0.7); } }
      const dx = v.pos.x - this.camera.position.x, dz = v.pos.z - this.camera.position.z, near = dx * dx + dz * dz < 520 * 520; v.model.root.visible = near; if (!near) continue; const vr = VEH[v.type].r * 0.85; for (const c of this.chars) { if (!c.alive || c.vehicle || c.waterOnly) continue; const cx = c.pos.x - v.pos.x, cz = c.pos.z - v.pos.z, m = vr + c.r * 0.6, d2 = cx * cx + cz * cz; if (d2 < m * m && d2 > 1e-4 && Math.abs(c.pos.y - v.pos.y) < 3) { const d = Math.sqrt(d2); c.pos.x = v.pos.x + cx / d * m; c.pos.z = v.pos.z + cz / d * m; } } }
    // soft separation
    const cs = this.chars; for (let i = 0; i < cs.length; i++) { const a = cs[i]; if (!a.alive || a.vehicle) continue; for (let j = i + 1; j < cs.length; j++) { const b = cs[j]; if (!b.alive || b.vehicle) continue; const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, m = a.r + b.r, d2 = dx * dx + dz * dz; if (d2 < m * m && d2 > 1e-4) { const d = Math.sqrt(d2), push = (m - d) * 0.5; a.pos.x -= dx / d * push; a.pos.z -= dz / d * push; b.pos.x += dx / d * push; b.pos.z += dz / d * push; } } }
    for (let i = cs.length - 1; i >= 0; i--) { const c = cs[i]; this.animate(c, dt); if (!c.alive && c.deadT > 5 && !c.isPlayer && !c.keep) this.remove(c); }
    this.updateProjs(dt); this.updateStrikes(dt); this.updateShards(dt); this.updatePuffs(dt); this.fx.update(dt);
    w.update(dt, this.camera, p ? p.pos : this.camera.position);
    this.ui.update(dt);
    this.renderer.render(this.scene, this.camera);
  }
  updateProjs(dt) {
    const w = this.world; let n = 0, n2 = 0;
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const pr = this.projs[i], p = pr.p; pr.life -= dt; pr.v.y -= pr.g * dt;
      const ox = p.x, oy = p.y, oz = p.z; p.addScaledVector(pr.v, dt); let hit = null, done = pr.life <= 0;
      const sx = p.x - ox, sy = p.y - oy, sz = p.z - oz, sl2 = sx * sx + sy * sy + sz * sz;
      if (p.y < -0.25 && w.h(p.x, p.z) < -0.3) { // through water: a splash going in, then heavy drag and a string of bubbles
        if (pr.flame) done = true;
        if (!pr.wet) { pr.wet = true; if (oy >= -0.25) this.splash(p.x, p.z, 0.5 + pr.size * 2); }
        pr.v.multiplyScalar(1 - Math.min(0.9, dt * 1.9)); pr.bt = (pr.bt || 0) + Math.sqrt(sl2); while (pr.bt > 1.3) { pr.bt -= 1.3; const q = Math.random(); this.bubble(ox + sx * q, oy + sy * q, oz + sz * q, 1, 0.04 + pr.size * 0.22, 0.1); }
        if (pr.v.lengthSq() < 49) { done = true; this.bubble(p.x, p.y, p.z, 3, 0.1); }
      } else pr.wet = false;
      for (const o of this.chars) {
        if (!o.alive || o === pr.owner || (pr.owner && !this.hostile(pr.owner, o))) continue;
        const cx = o.pos.x - ox, cy = o.pos.y + o.h * 0.5 - oy, cz = o.pos.z - oz, t = clamp((cx * sx + cy * sy + cz * sz) / sl2, 0, 1), dx = cx - sx * t, dy = (cy - sy * t) * 0.75, dz = cz - sz * t, r = o.r + pr.size * 0.5 + (pr.owner && pr.owner.isPlayer ? 0.18 : 0);
        if (dx * dx + dy * dy + dz * dz < r * r) { hit = o; p.set(ox + sx * t, oy + sy * t, oz + sz * t); break; }
        if (o.len) { const lx = Math.sin(o.yaw) * o.len, lz = Math.cos(o.yaw) * o.len; let h2 = false; for (const e of [-1.7, -0.85, 0.85, 1.7]) { const ax = cx + lx * e, az = cz + lz * e, t2 = clamp((ax * sx + cy * sy + az * sz) / sl2, 0, 1), bx = ax - sx * t2, by = (cy - sy * t2) * 0.75, bz = az - sz * t2; if (bx * bx + by * by + bz * bz < r * r * 0.8) { h2 = true; p.set(ox + sx * t2, oy + sy * t2, oz + sz * t2); break; } } if (h2) { hit = o; break; } }
      }
      if (!hit && !done) { // set-pieces, then vehicles, then the world itself
        _pv.set(ox, oy, oz);
        for (const sh of this.shards) { if (sh.free) continue; const cx = sh.x - ox, cy = sh.y + 1.3 - oy, cz = sh.z - oz; if (Math.abs(cx) > 60 || Math.abs(cz) > 60) continue; const t = clamp((cx * sx + cy * sy + cz * sz) / (sl2 || 1), 0, 1), dx = cx - sx * t, dy = (cy - sy * t) * 0.7, dz = cz - sz * t; if (dx * dx + dy * dy + dz * dz < 1.5 * 1.5) { p.set(ox + sx * t, oy + sy * t, oz + sz * t); if (!pr.blast) this.hitShard(sh, pr.dmg, p); done = true; break; } }
        for (const sp of w.specials) { const dx = sp.c.x - p.x, dz = sp.c.z - p.z; if (dx * dx + dz * dz < sp.reach * sp.reach && sp.test(_pv, p, pr, this.fx, this)) { done = true; break; } }
        if (!done && !pr.flame) for (const v of this.vehicles) { if (!v.model.root.visible || (pr.owner && pr.owner.vehicle === v)) continue; const vd = VEH[v.type], vr = vd.r * 0.85, dx = p.x - v.pos.x, dz = p.z - v.pos.z; if (dx * dx + dz * dz < vr * vr && p.y > v.pos.y - 0.4 && p.y < v.pos.y + Math.min(4.5, (vd.camH || 2.6) * 0.8)) { this.fx.impactVehicle(v, p, _pv, pr); done = true; break; } }
        if (!done) { const wc = w.blocker(p.x, p.y, p.z) || w.blocker(ox + sx * 0.5, oy + sy * 0.5, oz + sz * 0.5); if (wc) { done = true; this.fx.lastOwner = pr.owner; this.fx.impactWorld(p, _pv, pr, wc === 1 ? null : wc); } }
      }
      if (hit || done) {
        if (pr.blast) this.explode(p, pr.blast, pr.dmg, pr.owner); else { if (hit) this.damage(hit, pr.dmg, pr.owner); if (!pr.flame || hit) this.puff(p.x, p.y, p.z, pr.flame ? 1 : 4, pr.col, 1.5, 0.3); }
        if (!pr.flame && pr.tl > 0.5) this.ghosts.push({ p: p.clone(), v: pr.v.clone(), sp: pr.v.length() || 1, tl: pr.tl, wd: pr.size * 0.85, t: 0.22 });
        this.projs.splice(i, 1); continue;
      }
      if (pr.flame) pr.size += dt * 2.2;
      pr.trav = (pr.trav || 0) + Math.sqrt(sl2);
      _d.position.copy(p); const sp = pr.v.length(); _d.scale.set(pr.size, pr.size, pr.size + (pr.flame ? 0 : sp * 0.006)); _d.lookAt(p.x + pr.v.x, p.y + pr.v.y, p.z + pr.v.z); _d.updateMatrix();
      this.projMesh.setMatrixAt(n, _d.matrix); this.projMesh.setColorAt(n, _col.set(pr.col)); n++;
      if (!pr.flame) { // dark rim + blue streak so white snowballs read against white snow
        const st = pr.size + sp * 0.006; _d.scale.set(pr.size * 1.5 + 0.05, pr.size * 1.5 + 0.05, st * 1.12 + 0.08); _d.updateMatrix(); this.outMesh.setMatrixAt(n2, _d.matrix);
        const tl = Math.min(sp * 0.2, 34, pr.trav - pr.size * 0.5) * (pr.wet ? 0.3 : 1), wd = pr.size * 0.85; this.trail(n2, p, pr.v, sp, tl, wd); pr.tl = tl; n2++;
      }
    }
    // fading remnants of trails whose snowball has just landed
    for (let i = this.ghosts.length - 1; i >= 0 && n2 < 255; i--) { const gh = this.ghosts[i]; gh.t -= dt; if (gh.t <= 0) { this.ghosts.splice(i, 1); continue; } const k = gh.t / 0.22; this.outMesh.setMatrixAt(n2, ZERO); this.trail(n2, gh.p, gh.v, gh.sp, gh.tl * k, gh.wd * k); n2++; }
    this.outMesh.count = this.trailMesh.count = n2; this.outMesh.instanceMatrix.needsUpdate = true; this.trailMesh.instanceMatrix.needsUpdate = true;
    this.projMesh.count = n; this.projMesh.instanceMatrix.needsUpdate = true; this.projMesh.instanceColor.needsUpdate = true;
  }
  // tapered vapour streak: wide at the snowball, vanishing to a point `len` metres back along its path
  trail(i, head, v, sp, len, wd) {
    if (len < 0.05) { this.trailMesh.setMatrixAt(i, ZERO); return; }
    _d.position.copy(head).addScaledVector(v, -len * 0.5 / sp); _d.scale.set(wd, wd, len); _d.lookAt(_d.position.x + v.x, _d.position.y + v.y, _d.position.z + v.z); _d.updateMatrix(); this.trailMesh.setMatrixAt(i, _d.matrix);
  }
  updateStrikes(dt) {
    this.ring.visible = false;
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i]; s.t -= dt;
      if (s.t > 0) { this.ring.visible = true; this.ring.position.set(s.x, s.y + 0.4, s.z); this.ring.scale.setScalar(s.r * (0.6 + 0.4 * Math.abs(Math.sin(this.time * 6)))); continue; }
      s.gap -= dt; if (s.gap <= 0) { s.gap = 0.3; s.n--; const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * s.r; _a.set(s.x + Math.cos(a) * d - 8, s.y + 75, s.z + Math.sin(a) * d - 6); _b.set(0.1, -1, 0.08).normalize(); this.shoot(_a, _b, 70, 0, s.dmg, s.owner, 3, 6.5, 0xffffff, 0.8); }
      if (s.n <= 0) this.strikes.splice(i, 1);
    }
  }
  updatePuffs(dt) {
    const P = this.pPos, C = this.pCol, D = this.pDat; let n = 0; this.pU.uS.value = this.renderer.domElement.height / (2 * Math.tan(this.camera.fov * Math.PI / 360));
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const f = this.puffs[i]; f.life += dt; if (f.life > f.max) { this.puffs.splice(i, 1); continue; } const k = f.life / f.max; let size, al;
      if (f.b) { // air bubbles wobble upward and burst at the surface
        f.vy += (1.7 - f.vy) * dt * 2; f.x += (f.vx + Math.sin(f.life * 7 + f.ph) * 0.25) * dt; f.y += f.vy * dt; f.z += (f.vz + Math.cos(f.life * 6 + f.ph) * 0.25) * dt; f.vx *= 1 - dt * 2; f.vz *= 1 - dt * 2;
        if (f.y > -0.06) { this.puffs.splice(i, 1); continue; } size = f.size * Math.min(1, f.life * 8); al = f.a * (k > 0.8 ? (1 - k) / 0.2 : 1);
      } else {
        f.vy -= f.g * dt; if (f.drag) { const d = 1 - Math.min(1, f.drag * dt); f.vx *= d; f.vz *= d; if (f.vy > 0 || f.k === 3) f.vy *= d; } f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
        if (f.sea && f.y < 0 && f.vy < 0) { if (Math.random() < 0.25) this.ripple(f.x, f.z, 0.1, 0.7, 0.6, 0.35); this.puffs.splice(i, 1); continue; }
        size = f.size * (1 + (f.grow - 1) * k); al = f.a * (f.k === 3 ? Math.min(1, k * 6) * (1 - k) : f.k === 2 ? 1 - k * k * k : (1 - k) * (1 - k * 0.3));
      }
      const o = n * 3; P[o] = f.x; P[o + 1] = f.y; P[o + 2] = f.z; _col.set(f.col); C[o] = _col.r; C[o + 1] = _col.g; C[o + 2] = _col.b; D[o] = size; D[o + 1] = al; D[o + 2] = f.k; n++;
    }
    const ge = this.pMesh.geometry; ge.setDrawRange(0, n); ge.attributes.position.needsUpdate = true; ge.attributes.aCol.needsUpdate = true; ge.attributes.aDat.needsUpdate = true;
    let m = 0; _d.rotation.set(0, 0, 0);
    for (let i = this.ripples.length - 1; i >= 0; i--) { const r = this.ripples[i]; r.t += dt; if (r.t > r.life) { this.ripples.splice(i, 1); continue; } const k = r.t / r.life, e = 1 - (1 - k) * (1 - k), a = r.a * (1 - k) * 0.55;
      _d.position.set(r.x, 0.03, r.z); _d.scale.setScalar(r.r0 + (r.r1 - r.r0) * e); _d.updateMatrix(); this.ripMesh.setMatrixAt(m, _d.matrix); this.ripMesh.setColorAt(m, _col.setRGB(a, a, a)); m++; }
    this.ripMesh.count = m; this.ripMesh.instanceMatrix.needsUpdate = true; this.ripMesh.instanceColor.needsUpdate = true;
    this.updateWakes(dt);
    // chimney smoke and fumarole steam near the camera
    const cp = this.camera.position; this.smokeT = (this.smokeT || 0) - dt; if (this.smokeT <= 0) { this.smokeT = 0.3; for (const sm of this.world.smokes) { const dx = sm.x - cp.x, dz = sm.z - cp.z; if (dx * dx + dz * dz < 230 * 230 && Math.random() < (sm.big ? 0.9 : 0.75)) this.smoke(sm.x, sm.y, sm.z, sm.big); } }
  }
}

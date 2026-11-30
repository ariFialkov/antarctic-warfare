// Game modes + the "fate" system.
//
// Every staked round has its outcome rolled BEFORE play begins (rollFate). The mode "directors"
// below then steer the simulated battle (bot buffs, reinforcements, fire support, hunters) so the
// visible result always lands on the pre-rolled one. rollFate is the single source of truth and is
// the only thing that would need to move server-side for a real-stakes deployment.
import * as THREE from '../vendor/three.module.min.js';
import { FACTIONS, CLASSES, VEHICLES, mulberry32, clamp, lerp, pick } from './data.js';
import { audio } from './audio.js';
import { Kit, bakedMat } from './kit.js';
import { ic } from './icons.js';

export const BR_TABLE = [[1, 0.05, 8], [2, 0.06, 4], [3, 0.08, 2], [4, 0.07, 1], [5, 0.07, 1]]; // place, probability, payout multiplier
export const LIFE_TABLE = [[0.28, 0.35], [0.6, 0.25], [1, 0.2], [1.5, 0.1], [2.5, 0.06], [4, 0.03], [8, 0.01]]; // Open World life: earnings as a multiple of the hospital fee, probability (expected 0.948)
export const SKIRMISH_WIN = 0.475, SKIRMISH_PAY = 2, BR_PLAYERS = 24;

export function rollFate(kind) {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0], r = mulberry32(seed);
  if (kind === 'skirmish') { const win = r() < SKIRMISH_WIN; return { kind, seed, win, mult: win ? SKIRMISH_PAY : 0, endT: 130 + r() * 70, margin: 4 + Math.floor(r() * 12), phase: r() * 6.28 }; }
  if (kind === 'br') { let u = r(), place = 0, mult = 0; for (const [p, pr, m] of BR_TABLE) { if (u < pr) { place = p; mult = m; break; } u -= pr; } if (!place) place = 6 + Math.floor(r() * (BR_PLAYERS - 7)); return { kind, seed, place, mult }; }
  if (kind === 'life') { let u = r(), mult = LIFE_TABLE[LIFE_TABLE.length - 1][0]; for (const [m, pr] of LIFE_TABLE) { if (u < pr) { mult = m; break; } u -= pr; } return { kind, seed, mult, pick: r() }; }
  const u = r(); return { kind, seed, crash: u < 0.05 ? 0.35 + r() * 0.6 : Math.min(40, 0.95 / (1 - u)) }; // sortie: loot multiplier at which hunters arrive
}

function revive(g, c, x, z) {
  if (c.waterOnly) { const wp = g.world.waterPointNear(x, z); if (wp) { x = wp.x; z = wp.z; } }
  c.alive = true; c.hp = c.maxHp; c.pos.set(x, g.world.ground(x, z), z); c.vel.set(0, 0, 0); c.deadT = 0; c.inv = 2.5; c.reload = 0; c.model.reset(); c.model.root.visible = true;
  for (const w of c.weapons) w.ammo = w.def.mag;
}
// floating objectives for fights on the water
function buoyMesh() { const k = new Kit(); k.p('cyl', 0xff8a1f, 0, 0.45, 0, 2.3, 1.1, 2.3).p('taper', 0xffffff, 0, 1.55, 0, 1.7, 1.2, 1.7).p('cyl6', 0x6c7a8c, 0, 3.2, 0, 0.16, 2.4, 0.16).p('dome', 0x35d0c0, 0, 4.3, 0, 1.4, 1, 1.4).p('sphL', 0xfff0a8, 0, 4.9, 0, 0.5).p('cyl', 0x1c2030, 0, 0.95, 0, 2.45, 0.18, 2.45); return k.bake(bakedMat); }
function bargeMesh() { const k = new Kit(); k.p('rbox', 0x8a5a36, 0, 0.35, 0, 5, 1.1, 9).p('box', 0x5e3b22, 0, 0.95, 0, 4.4, 0.15, 8.4).p('rbox', 0xd9c49a, -1, 1.65, 1.5, 1.6, 1.3, 1.6).p('rbox', 0x35d0c0, 1, 1.55, -1, 1.5, 1.1, 1.5).p('rbox', 0xd9433b, -0.8, 1.55, -2.6, 1.4, 1.1, 1.4).p('rbox', 0xf2c230, 0.9, 1.6, 2.9, 1.3, 1.2, 1.3).p('cyl6', 0x6c7a8c, 0, 2.7, -3.9, 0.14, 3.4, 0.14).p('box', 0xffffff, 0.65, 4, -3.9, 1.2, 0.7, 0.06); return k.bake(bakedMat); }
function ringMesh(r) { const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.3, 6, 48), new THREE.MeshBasicMaterial({ color: 0xffffff })); m.rotation.x = Math.PI / 2; return m; }
const TEAM_COL = { A: 0x3aa0ff, B: 0xff4a4a, null: 0xffffff }, TEAM_CSS = { A: '#3aa0ff', B: '#ff4a4a', null: '#ffd23a' };
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const ENEMY_OF = { penguins: ['seals', 'orcas', 'walrus'], seals: ['penguins', 'orcas', 'walrus'], orcas: ['penguins', 'seals', 'walrus'] };

// =====================================================================================
export class SkirmishMode {
  constructor(o) { Object.assign(this, o); this.kind = 'skirmish'; this.canSwitch = true; }
  // a body the player has left behind fights on as a bot; one left dead goes back into the reinforcement queue
  onSwitch(o) { if (!o.alive) this.queue.push({ team: o.team, faction: o.faction, name: o.name, t: 2 }); this.respawnT = 0; }
  start() {
    const g = this.game, w = g.world, r = Math.random;
    this.enemyF = pick(ENEMY_OF[this.faction]); const wet = this.faction === 'orcas' || this.enemyF === 'orcas'; // orcas fight where there are canals
    const loc = this.loc = pick(w.locs.filter(l => wet ? l.arch : l.size >= 2 && !l.arch)), A = loc.arch; this.variant = A ? pick(['locks', 'buoys', 'barge']) : r() < 0.5 ? 'classic' : 'objective';
    this.obj = A ? { x: loc.x + Math.sin(loc.seaA) * (A.r0 + 11), y: 0.5, z: loc.z + Math.cos(loc.seaA) * (A.r0 + 11) } : { x: loc.x, y: loc.y + 0.4, z: loc.z };
    this.bounds = { x: loc.x, z: loc.z, r: 165 }; this.t = 0; this.limit = 240; this.tick = 0; this.tickets = { A: 30, B: 30 }; this.queue = []; this.hold = 0; this.holder = null; this.b = 0; this.reinf = 0; this.fsT = 0; this.pace = 1; this.playerEvade = 1.3;
    this.winner = this.fate.win ? 'A' : 'B'; this.loser = this.fate.win ? 'B' : 'A';
    let ang = 0; for (let i = 0; i < 24; i++) { ang = r() * 6.28; if (A || (w.h(loc.x + Math.sin(ang) * 90, loc.z + Math.cos(ang) * 90) > 1.2 && w.h(loc.x - Math.sin(ang) * 90, loc.z - Math.cos(ang) * 90) > 1.2)) break; }
    this.base = { A: { x: loc.x + Math.sin(ang) * 90, z: loc.z + Math.cos(ang) * 90 }, B: { x: loc.x - Math.sin(ang) * 90, z: loc.z - Math.cos(ang) * 90 } };
    if (A) this.setupWet();
    const sp = (team) => w.landPointNear(this.base[team].x, this.base[team].z, 0, 14, r, true);
    let p = sp('A'); g.player = g.spawn({ faction: this.faction, cls: this.cls, team: 'A', name: this.profile.name, isPlayer: true, x: p.x, z: p.z }); g.camYaw = A ? Math.atan2(loc.x - p.x, loc.z - p.z) : ang + Math.PI; g.camPitch = 0;
    const aux = r() < 0.3;
    for (let i = 0; i < 7; i++) { p = sp('A'); this.addBot('A', aux && i > 4 ? 'albatross' : this.faction, p); }
    for (let i = 0; i < 8; i++) { p = sp('B'); this.addBot('B', this.enemyF, p); }
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(15, 0.35, 6, 48), new THREE.MeshBasicMaterial({ color: 0xffffff })); this.ring.rotation.x = Math.PI / 2; this.ring.position.set(this.obj.x, this.obj.y, this.obj.z); this.ring.visible = this.variant === 'objective'; g.scene.add(this.ring);
    const OBJ = { penguins: 'Hold the Avalanche battery site', seals: 'Secure the breach point', orcas: 'Hold the Super-Calver dig site' };
    this.objective = this.variant === 'objective' ? OBJ[this.faction] + ' (the ring) to drain enemy reinforcements' : 'Classic battle: wipe out enemy reinforcements';
    for (let i = 0; i < 5; i++) { const q = w.landPointNear(loc.x, loc.z, 18, 90, r, !!A); g.spawnShard(q.x, q.z); }
    g.ui.toast(`${loc.name} — ${FACTIONS[this.faction].name} vs ${FACTIONS[this.enemyF].name}`); if (aux) g.ui.toast('Albatross auxiliaries have joined your side');
  }
  addBot(team, faction, p, name) { const c = this.game.spawn({ faction, team, x: p.x, z: p.z, name }); c.ai.rush = true; c.ai.sight = 90; c.ai.push = !!this.wet; return c; }
  dispose() { this.game.scene.remove(this.ring); for (const m of this.props || []) this.game.scene.remove(m); }
  // ---- fights on the water: every battle with orcas in it is built round objectives that sit in the canals ----
  setupWet() {
    const g = this.game, w = g.world, l = this.loc, A = l.arch, seg = 6.2832 / A.K, mid = (A.r0 + 22 + l.R) / 2, P = (a, d) => ({ x: l.x + Math.sin(a) * d, y: 0, z: l.z + Math.cos(a) * d });
    this.wet = true; this.props = []; this.oT = this.faction === 'orcas' ? 'A' : 'B'; this.lT = this.oT === 'A' ? 'B' : 'A'; this.nav = w.navNear(l.x, l.z); this.dr = 0;
    const kL = Math.floor(A.K / 2), bo = this.base[this.oT] = P(l.seaA, l.R + 12), bl = this.base[this.lT] = P(l.seaA + (kL + 0.5) * seg, mid); this.bounds.r = Math.max(165, l.R + 55);
    const cand = []; for (let k = 0; k < A.K; k++) { const a = l.seaA + k * seg; cand.push(P(a, A.r0 + 11), P(a + seg / 2, A.r0 + 11), P(a, mid), P(a, l.R + 12)); }
    this.spots = cand.filter(c => w.h(c.x, c.z) < -1.5 && this.nav.dist(c.x, c.z, bo.x, bo.z) >= 0);
    const add = (m, x, z) => { m.position.set(x, 0.3, z); g.scene.add(m); this.props.push(m); return m; };
    if (this.variant === 'locks') this.pts = this.pickSpots(3, 45).map((p, i) => ({ x: p.x, z: p.z, name: 'ABC'[i], owner: null, cap: 0, ring: add(ringMesh(16), p.x, p.z) }));
    else if (this.variant === 'buoys') this.buoys = this.pickSpots(3, 45).map(p => ({ x: p.x, z: p.z, fuse: 0, alive: true, t: 0, mesh: add(buoyMesh(), p.x, p.z), ring: add(ringMesh(7.5), p.x, p.z) }));
    else {
      const dl = w.waterPointNear(P(l.seaA + kL * seg, mid).x, P(l.seaA + kL * seg, mid).z, 60, -1.5, 5) || bo; this.dock = { [this.oT]: bo, [this.lT]: dl };
      let best = null, bs = 1e9; for (const c of this.spots) { const a = this.nav.dist(c.x, c.z, bo.x, bo.z), b = this.nav.dist(c.x, c.z, dl.x, dl.z); if (a < 40 || b < 40) continue; const sc = Math.abs(a - b) + Math.random() * 12; if (sc < bs) { bs = sc; best = c; } }
      best = best || this.spots[0] || bo; this.barge = { x: best.x, z: best.z, sx: best.x, sz: best.z, yaw: 0, push: null, mesh: add(bargeMesh(), best.x, best.z), ring: add(ringMesh(17), best.x, best.z) };
      for (const t of ['A', 'B']) { const m = add(ringMesh(9), this.dock[t].x, this.dock[t].z); m.material.color.set(TEAM_COL[t]); }
    }
  }
  pickSpots(n, sep, taken = []) {
    const pool = this.spots.slice().sort(() => Math.random() - 0.5), out = [];
    for (let relax = 1; relax > 0.2 && out.length < n; relax -= 0.25) for (const c of pool) { if (out.length >= n) break; if (out.includes(c)) continue; if (dist2(c, this.base.A) < 45 * relax || dist2(c, this.base.B) < 45 * relax) continue; if (out.concat(taken).some(o => dist2(o, c) < sep * relax)) continue; out.push(c); }
    return out;
  }
  drain(team, n) { if (this.over) return; if (team === this.winner && this.tickets[team] <= 4) return; this.tickets[team] = Math.max(0, this.tickets[team] - n); this.guard(); }
  wetGoal(c) {
    const w = this.game.world, ai = c.ai, orca = c.waterOnly; let tgt, rad;
    if (this.variant === 'barge') { tgt = this.barge; rad = 13; }
    else {
      const list = this.variant === 'locks' ? this.pts : this.buoys.filter(b => b.alive); ai.ptT = (ai.ptT || 0) - 1;
      if (!list.includes(ai.pt) || ai.ptT <= 0) { ai.ptT = 4 + Math.floor(Math.random() * 4); let best = null, bs = -1; for (const p of list) { let sc = (0.4 + Math.random()) / (1 + dist2(c.pos, p) / 70); if (this.variant === 'locks' && p.owner !== c.team) sc *= 2.2; if (sc > bs) { bs = sc; best = p; } } ai.pt = best; }
      tgt = ai.pt || this.loc; rad = this.variant === 'locks' ? 13 : c.team === this.lT ? 5 : 22;
    }
    for (let i = 0; i < 8; i++) { const a = Math.random() * 6.283, d = Math.random() * rad, x = tgt.x + Math.sin(a) * d, z = tgt.z + Math.cos(a) * d, h = w.h(x, z); if (orca ? h < -1.3 : (h < -0.6 || h > 0.4)) return { x, y: 0, z }; }
    return orca ? w.waterPointNear(tgt.x, tgt.z, 60, -1.3, 5) : { x: tgt.x, y: 0, z: tgt.z };
  }
  wetFrame(dt) {
    const bg = this.barge, t = this.t;
    if (this.buoys) for (const b of this.buoys) { b.mesh.position.y = 0.1 + Math.sin(t * 1.4 + b.x) * 0.12; b.mesh.rotation.z = Math.sin(t * 1.1 + b.z) * 0.06; b.ring.material.color.set(b.fuse > 0 && Math.sin(t * 14) > 0 ? 0xff4a4a : TEAM_COL[this.oT]); }
    if (!bg) return;
    if (bg.push) { const dk = this.dock[bg.push]; if (this.nav.dir(bg.x, bg.z, dk.x, dk.z, _v1)) { bg.x += _v1.x * 3.4 * dt; bg.z += _v1.z * 3.4 * dt; let da = Math.atan2(_v1.x, _v1.z) - bg.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); bg.yaw += clamp(da, -1.2 * dt, 1.2 * dt); }
      if (dist2(bg, dk) < 9) { const won = bg.push === 'A'; this.game.ui.toast(won ? 'Barge delivered to your dock! (enemy −4)' : 'WARN:The enemy landed the barge at their dock (−4)'); audio.coin(); this.drain(won ? 'B' : 'A', 4); bg.x = bg.sx; bg.z = bg.sz; bg.push = null; } }
    bg.mesh.position.set(bg.x, -0.2 + Math.sin(t * 1.3) * 0.08, bg.z); bg.mesh.rotation.y = bg.yaw; bg.ring.position.set(bg.x, 0.3, bg.z); bg.ring.material.color.set(TEAM_COL[bg.push]);
  }
  wetTick() {
    const g = this.game, near = (p, r) => { let a = 0, b = 0; for (const c of g.chars) if (c.alive && dist2(c.pos, p) < r + c.r * 0.5) c.team === 'A' ? a++ : b++; return a > b ? 'A' : b > a ? 'B' : null; };
    this.dr++;
    if (this.pts) {
      for (const pt of this.pts) { const h = near(pt, 16); if (h && h !== pt.owner) { if (++pt.cap >= 5) { pt.owner = h; pt.cap = 0; g.ui.toast(h === 'A' ? `Lock ${pt.name} is yours!` : `WARN:Lock ${pt.name} has fallen to the enemy`); } } else pt.cap = Math.max(0, pt.cap - 1); pt.ring.material.color.set(TEAM_COL[pt.owner]); }
      if (this.dr >= 7) { this.dr = 0; const na = this.pts.filter(p => p.owner === 'A').length, nb = this.pts.filter(p => p.owner === 'B').length; if (na !== nb) this.drain(na > nb ? 'B' : 'A', Math.abs(na - nb) >= 3 ? 2 : 1); }
    } else if (this.buoys) {
      for (const b of this.buoys) {
        if (!b.alive) { if (--b.t <= 0) { const p = this.pickSpots(1, 40, this.buoys.filter(o => o.alive))[0]; if (p) { b.x = p.x; b.z = p.z; b.alive = true; b.mesh.visible = b.ring.visible = true; b.mesh.position.set(p.x, 0.1, p.z); b.ring.position.set(p.x, 0.3, p.z); g.ui.toast(this.oT === 'A' ? 'A fresh sonar buoy is anchored' : 'The pod has anchored another sonar buoy'); } else b.t = 5; } continue; }
        let n = 0; for (const c of g.chars) if (c.alive && c.team === this.lT && dist2(c.pos, b) < 7.5 + c.r * 0.5) n++;
        b.fuse = n ? b.fuse + 1 : Math.max(0, b.fuse - 0.5);
        if (b.fuse >= 4) { b.alive = false; b.t = 14; b.fuse = 0; b.mesh.visible = b.ring.visible = false; g.explode(_v1.set(b.x, 1, b.z), 5, 0, null); g.ui.toast(this.lT === 'A' ? 'Sonar buoy scuttled! (enemy −3)' : 'WARN:They scuttled one of our sonar buoys (−3)'); this.drain(this.oT, 3); if (this.over) return; }
      }
      if (this.dr >= 10) { this.dr = 0; if (this.buoys.some(b => b.alive)) this.drain(this.lT, 1); }
    } else if (this.barge) this.barge.push = near(this.barge, 17);
  }
  wetObjective() {
    if (this.pts) { const na = this.pts.filter(p => p.owner === 'A').length, nb = this.pts.filter(p => p.owner === 'B').length; return `Hold the canal locks to drain enemy reinforcements · yours ${na} · theirs ${nb} · open ${3 - na - nb}`; }
    if (this.buoys) { const n = this.buoys.filter(b => b.alive).length, p = this.game.player; if (this.oT === 'A') return `Guard your sonar buoys: each one standing bleeds enemy reinforcements · ${n} standing`; const b = this.buoys.find(b => b.alive && b.fuse > 0 && dist2(b, p.pos) < 9); return `Scuttle the orca sonar buoys: swim alongside one for 4 seconds · ${n} standing` + (b ? ` · charge ${Math.min(4, Math.ceil(b.fuse))}/4` : ''); }
    const bg = this.barge; return 'Escort the supply barge to your dock: it follows whichever side has more fighters alongside' + (bg.push === 'A' ? ' · heading your way' : bg.push === 'B' ? ' · the enemy has it!' : ' · adrift');
  }
  botGoal(c) { if (this.wet) return this.wetGoal(c); const l = this.variant === 'objective' ? this.obj : this.loc, w = this.game.world; if (this.variant === 'objective' || Math.random() < 0.6) return w.landPointNear(l.x, l.z, 0, this.variant === 'objective' ? 13 : 45, Math.random, true); const e = this.base[c.team === 'A' ? 'B' : 'A']; return w.landPointNear(e.x, e.z, 10, 45, Math.random, true); }
  filterDamage(v, amt, a) { return v.isPlayer ? amt * 0.55 : a && a.ai ? amt * 0.5 * this.pace : amt; }
  onKill(v) {
    if (this.over) return; this.tickets[v.team] = Math.max(0, this.tickets[v.team] - 1);
    if (v.isPlayer) this.respawnT = 4; else this.queue.push({ team: v.team, faction: v.faction, name: v.name, t: 3 + Math.random() * 3 });
    this.guard();
  }
  guard() { // the pre-rolled winner can never run dry
    if (this.tickets[this.winner] <= 3 && this.tickets[this.loser] > 0) { this.tickets[this.winner] += 8; this.reinf++; this.game.ui.toast(this.winner === 'A' ? 'Albatross airlift: reinforcements have arrived! (+8)' : 'Enemy reinforcements have landed (+8)'); }
    if (this.tickets[this.loser] <= 0) this.finish();
  }
  fireSupport() { // visible fire mission against the side fated to lose
    const g = this.game, foes = g.chars.filter(c => c.alive && c.team === this.loser && !c.isPlayer); if (!foes.length) return;
    const t = pick(foes), owner = g.chars.find(c => c.alive && c.team === this.winner && !c.isPlayer) || null;
    g.callStrike(t.pos, owner, 7, 8, 1.2, 130); if (this.winner === 'A') g.ui.toast('Friendly fire mission inbound!'); else g.ui.toast('WARN:Enemy fire mission inbound!');
  }
  update(dt) {
    const g = this.game, p = g.player; if (this.over) return; this.t += dt;
    for (let i = this.queue.length - 1; i >= 0; i--) { const q = this.queue[i]; q.t -= dt; if (q.t <= 0) { this.queue.splice(i, 1); const s = g.world.landPointNear(this.base[q.team].x, this.base[q.team].z, 0, 14, Math.random, true); this.addBot(q.team, q.faction, s, q.name).inv = 2; } }
    if (!p.alive) { this.respawnT -= dt; if (this.respawnT <= 0) { const mate = g.switchTarget(); if (!(mate && g.possess(mate))) { const s = g.world.landPointNear(this.base.A.x, this.base.A.z, 0, 12, Math.random, true); revive(g, p, s.x, s.z); } } }
    if (this.wet) this.wetFrame(dt);
    this.tick -= dt; if (this.tick > 0) return; this.tick = 1;
    if (this.wet) { this.wetTick(); if (this.over) return; }
    if (this.variant === 'objective') {
      let a = 0, b = 0; for (const c of g.chars) if (c.alive && dist2(c.pos, this.obj) < 15 + c.r) c.team === 'A' ? a++ : b++;
      const h = a > b ? 'A' : b > a ? 'B' : null; if (h !== this.holder) { this.holder = h; this.hold = 0; } this.ring.material.color.set(h === 'A' ? 0x3aa0ff : h === 'B' ? 0xff4a4a : 0xffffff);
      if (h && ++this.hold >= 6) { this.hold = 0; const e = h === 'A' ? 'B' : 'A'; this.tickets[e] = Math.max(0, this.tickets[e] - 1); this.guard(); if (this.over) return; }
    }
    // director: steer ticket curves toward the fated result
    const f = this.fate, prog = Math.min(1.2, this.t / f.endT), wob = 5 * Math.sin(prog * 6.28 + f.phase) * Math.max(0, 1 - prog);
    const Ls = 30 * (1 - Math.pow(Math.min(1, prog), 1.25)) + wob, Ws = 30 - (30 - f.margin) * Math.pow(Math.min(1, prog), 0.9) - wob;
    const err = (this.tickets[this.loser] - Ls) - (this.tickets[this.winner] - Ws); this.b = clamp(err / 5, -1, 1);
    this.pace = clamp(1 + (this.tickets.A + this.tickets.B - Ls - Ws) / 10, 0.2, 1.8);
    const bp = Math.max(this.b, 0), bn = Math.max(-this.b, 0);
    for (const c of g.chars) { if (!c.ai) continue; const win = c.team === this.winner; c.dmgMul = win ? 1 + 1.4 * bp - 0.45 * bn : 1 - 0.45 * bp + 1.4 * bn; c.accMul = win ? 1 - 0.65 * bp + 1.3 * bn : 1 + 1.3 * bp - 0.65 * bn; c.resist = win ? 1 - 0.45 * bp + 0.4 * bn : 1 + 0.5 * bp - 0.45 * bn; c.ai.noStrike = !win && bp > 0.3; }
    this.fsT -= 1;
    if (this.fsT <= 0 && ((prog > 0.6 && err > 4) || prog >= 1)) { this.fsT = prog >= 1 ? 3 : 7; this.fireSupport(); }
    if (this.t >= this.limit) { this.tickets[this.loser] = Math.min(this.tickets[this.loser], this.tickets[this.winner] - 1); this.finish(); }
  }
  finish() {
    if (this.over) return; this.over = true; const g = this.game, win = this.fate.win; g.player.inv = 1e9;
    g.ui.result({ title: win ? 'VICTORY' : 'DEFEAT', win, sub: `${this.loc.name} · ${this.tickets.A} – ${this.tickets.B}`, payout: Math.round(this.stake * this.fate.mult), stake: this.stake, kills: g.player.kills });
  }
  hud() { return { top: `<b class="ally">${this.tickets.A}</b><span>${fmtT(Math.max(0, this.limit - this.t))}</span><b class="enemy">${this.tickets.B}</b>`, objective: this.wet ? this.wetObjective() : this.objective, dead: !this.game.player.alive ? `Down · Taking over a team-mate in ${Math.ceil(Math.max(0, this.respawnT))}…` : null, switchTo: this.game.player.alive ? this.game.switchTarget() : null }; }
  markers() {
    if (this.pts) return this.pts.map(p => ({ x: p.x, z: p.z, col: TEAM_CSS[p.owner] }));
    if (this.buoys) return this.buoys.filter(b => b.alive).map(b => ({ x: b.x, z: b.z, col: TEAM_CSS[this.oT] }));
    if (this.barge) return [{ x: this.barge.x, z: this.barge.z, col: '#ffd23a' }, { x: this.dock.A.x, z: this.dock.A.z, col: TEAM_CSS.A }, { x: this.dock.B.x, z: this.dock.B.z, col: TEAM_CSS.B }];
    return this.variant === 'objective' ? [{ x: this.obj.x, z: this.obj.z, col: '#ffd23a' }] : [];
  }
}
const VEHICLES_FIXED = v => v.type === 'tsunami' || v.type === 'cannon' || v.type === 'mortar';
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// =====================================================================================
export class BRMode {
  constructor(o) { Object.assign(this, o); this.kind = 'br'; }
  start() {
    const g = this.game, w = g.world, r = Math.random, N = BR_PLAYERS, P = this.fate.place;
    const wetP = this.faction === 'orcas', loc = this.loc = pick(w.locs.filter(l => wetP ? l.arch : l.size >= 2)); this.R0 = 230; this.zone = { x: loc.x, z: loc.z, r: this.R0 }; this.bounds = { x: loc.x, z: loc.z, r: this.R0 + 25 };
    const fa = r() * 6.28, fd = r() * 70; this.final = { x: loc.x + Math.cos(fa) * fd, z: loc.z + Math.sin(fa) * fd };
    this.t = 0; this.tick = 0; this.elimT = 6; this.hunt = null; this.duelT = 0; this.playerEvade = 2.6;
    for (let i = 0; i < 14; i++) { const q = this.game.world.landPointNear(this.zone.x, this.zone.z, 10, this.zone.r * 0.9); this.game.spawnShard(q.x, q.z); }
    this.tP = lerp(45, 200, Math.pow((N - P) / (N - 1), 0.75)) * (0.9 + r() * 0.2);
    const pool = ['penguins', 'penguins', 'penguins', 'seals', 'seals', 'seals', 'walrus', 'albatross'].concat(loc.arch ? ['orcas', 'orcas', 'orcas', 'orcas'] : []);
    const sp = () => w.landPointNear(loc.x, loc.z, 40, this.R0 * 0.92, r, true);
    let s = sp(); g.player = g.spawn({ faction: this.faction, cls: this.cls, team: 'P', name: this.profile.name, isPlayer: true, x: s.x, z: s.z }); g.camYaw = Math.atan2(loc.x - s.x, loc.z - s.z);
    for (let i = 1; i < N; i++) { s = sp(); const c = g.spawn({ faction: this.lobby === 'own' ? this.faction : pick(pool), team: 'T' + i, x: s.x, z: s.z }); c.ai.sight = 60; c.ai.noStrike = true; }
    g.zoneMesh.visible = true; g.ui.toast(`Dropping into ${loc.name}. ${N} players. Last one standing wins.`);
  }
  alive() { let n = 0; for (const c of this.game.chars) if (c.alive) n++; return n; }
  botGoal() { return this.game.world.landPointNear(this.zone.x, this.zone.z, 0, Math.max(6, this.zone.r * 0.8), Math.random, true); }
  filterDamage(v, amt, a, how) {
    if (v.ai && a && a.ai) return Math.max(0, Math.min(amt * 0.3, v.hp - v.maxHp * 0.08)); // bots wear each other down; the schedule decides who falls
    if (v.isPlayer && !this.hunt) return amt * (v.hp < v.maxHp * 0.35 ? 0.3 : 0.55);
    return amt;
  }
  vetoDeath(v) {
    if (!v.isPlayer || this.hunt) return false;
    v.hp = v.maxHp * 0.45; v.inv = 2.5; this.playerEvade += 0.6; if (dist2(v.pos, this.zone) > this.zone.r) this.tP = Math.min(this.tP, this.t + 15); for (const c of this.game.chars) if (c.ai && c.ai.target === v) { c.ai.target = null; c.ai.react = 1.5; } this.game.ui.toast('SECOND WIND! Blubber reserves kicked in'); this.game.puff(v.pos.x, v.pos.y + 1, v.pos.z, 12, 0x5cf2a8, 2.5, 0.5); audio.coin(); return true;
  }
  onKill(v, k) {
    const g = this.game, p = g.player;
    if (v.isPlayer) { this.place = this.alive() + 1; this.endT = 2.8; return; }
    const n = this.alive(), P = this.fate.place;
    if (p.alive && n === 1) { this.place = 1; this.endT = 1.5; return; }
    if (p.alive && P > 1 && n <= P && !this.hunt) this.startHunt();
  }
  startHunt() { // the player's fated placement has arrived
    const g = this.game, p = g.player, bots = g.chars.filter(c => c.alive && c.ai).sort((a, b) => dist2(a.pos, p.pos) - dist2(b.pos, p.pos));
    this.hunt = { t: 0, snipe: 0, hunters: bots.slice(0, 2) }; this.playerEvade = 1;
    for (const c of bots) c.floorHp = 1;
    for (const h of this.hunt.hunters) { h.ai.forced = p; h.ai.sight = 400; h.accMul = 0.3; h.resist = 0.15; h.dmgMul = 1.1; }
  }
  update(dt) {
    const g = this.game, p = g.player, z = this.zone, P = this.fate.place; this.t += dt;
    if (this.endT != null) { this.endT -= dt; if (this.endT <= 0 && !this.over) this.finish(); if (this.over) return; }
    const duel = P === 1 && p.alive && this.alive() === 2;
    if (duel) { this.duelT += dt; z.x = lerp(z.x, p.pos.x, dt * 0.25); z.z = lerp(z.z, p.pos.z, dt * 0.25); z.r = Math.max(8, z.r - dt * 5); }
    else { const k = clamp((this.t - 15) / 190, 0, 1); z.r = Math.max(10, lerp(this.R0, 14, k)); z.x = lerp(this.loc.x, this.final.x, k); z.z = lerp(this.loc.z, this.final.z, k); }
    g.zoneMesh.position.set(z.x, 60, z.z); g.zoneMesh.scale.set(z.r, 1, z.r); g.zoneMesh.material.opacity = 0.28 + Math.sin(this.t * 2) * 0.06;
    if (this.hunt && p.alive) {
      const h = this.hunt; h.t += dt; for (const c of h.hunters) c.dmgMul = 1.1 + h.t * 0.35;
      if (h.t > 8) { h.snipe -= dt; if (h.snipe <= 0) { h.snipe = 0.6; const k = h.hunters.find(c => c.alive) || null; if (k) { g.eye(k, _v1); g.shoot(_v1, _v2.copy(p.pos).sub(_v1).normalize(), 400, 0, 0, k, 0.05, 0, 0xffffff, 0.15); audio.shot('sniper', 30); } g.damage(p, 34 / (k ? k.dmgMul : 1), k, 'snipe'); } }
    }
    this.tick -= dt; if (this.tick > 0) return; this.tick = 0.5;
    const storm = 2 + this.t * 0.03;
    for (const c of g.chars) { if (c.alive && dist2(c.pos, z) > z.r) { g.damage(c, storm / c.resist, null, 'storm'); if (c.ai && !c.ai.target) c.ai.goal = null; } if (c.ai) c.ai.home = z; }
    if (this.endT != null || this.hunt || !p.alive) return;
    if (duel) { const last = g.chars.find(c => c.alive && c.ai); if (last) { last.accMul = 3; last.dmgMul = 0.3; last.resist = 1.7; last.ai.forced = p; if (this.duelT > 38) g.kill(last, null, 'storm'); } return; }
    // scheduled eliminations keep the lobby shrinking on pace
    this.elimT -= 0.5; const n = this.alive(), floor = Math.max(P, 2), target = Math.max(floor, BR_PLAYERS - (BR_PLAYERS - P) * clamp((this.t - 8) / (this.tP - 8), 0, 1));
    if (n > target && this.elimT <= 0) {
      this.elimT = 1.5 + Math.random() * 3;
      const bots = g.chars.filter(c => c.alive && c.ai); let v = null, best = -1;
      for (const c of bots) { const la = c.lastAttacker, sc = (1 - c.hp / c.maxHp) * 120 + (la && la.alive && la.ai ? 40 : 0) + (c.ai.target === p ? -300 : 0) + Math.random() * 40 + (dist2(c.pos, z) > z.r ? 150 : 0); if (sc > best) { best = sc; v = c; } }
      if (v) { let k = v.lastAttacker && v.lastAttacker.alive && v.lastAttacker.ai ? v.lastAttacker : null, kd = k ? 0 : 90; for (const c of bots) if (c !== v) { const d = dist2(c.pos, v.pos); if (d < kd) { kd = d; k = c; } } g.kill(v, k, k ? null : 'storm'); }
    }
  }
  finish() {
    this.over = true; const g = this.game, pl = this.place; g.player.inv = 1e9; g.zoneMesh.visible = false;
    g.ui.result({ title: pl === 1 ? 'LAST ONE STANDING!' : `#${pl} of ${BR_PLAYERS}`, win: this.fate.mult >= 1, sub: `${this.loc.name} · ${this.lobby === 'own' ? FACTIONS[this.faction].name + ' only' : 'All animals'}`, payout: Math.round(this.stake * this.fate.mult), stake: this.stake, kills: g.player.kills });
  }
  hud() { const g = this.game, out = g.player.alive && dist2(g.player.pos, this.zone) > this.zone.r; return { top: `<span>${ic('user')}${this.alive()} <small>alive</small></span><span>${ic('ko')}${g.player.kills}</span>`, objective: out ? 'WARN:You are in the blizzard! Get inside the zone' : 'Survive. Stay inside the blizzard wall.', dead: !g.player.alive ? 'Eliminated' : null, zone: this.zone }; }
  markers() { return []; }
}
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();

// =====================================================================================
// Open World economy. Play is a sequence of rounds. Each round draws a hospital bill (the stake, S) and the total the
// player can earn before that bill lands (P). Earnings are paid as they happen, never beyond P. Dying before P is
// reached is free and the round carries on; the reward that reaches P summons an attack that cannot be survived,
// and that death carries the bill.
export const LIFE_TIERS = [25, 50, 100, 250, 500, 1000], TIER_WEIGHT = [25, 25, 22, 15, 9, 4]; // possible hospital bills and how often each comes up
// rewards are fixed coin amounts (fraction × PAY_BASE), the same in every round, so nothing hints at the size of the coming bill
export const PAY_BASE = 100, PAY = { kill: 0.04, battle: 0.3, prop: 0.012, pod: 0.05, wheel: 0.6, machine: 0.15, fish: 0.06 };
const VPAY = { leviathan: 2, waddle: 0.12, buggy: 0.15, skiff: 0.12, manta: 0.2, icecrawler: 0.35, rockhopper: 0.3, gentoo: 0.45, mlrs: 0.5, schooner: 0.3, longboat: 0.3, remora: 0.35, corvette: 0.7, cannon: 0.24, mortar: 0.16, tsunami: 0.6, mantaTrailer: 0.2, trailer: 0.06 }; // trade-in value; wrecking pays half
const SNIPER = { penguins: 'marksman', seals: 'sniper', orcas: 'echo', walrus: 'floegun' };
export class OpenWorldMode {
  constructor(o) { Object.assign(this, o); this.kind = 'open'; this.faction = this.profile.faction; this.cls = this.profile.cls; }
  rel(fa, fb) { if (fa === fb) return false; if (fa === 'albatross' || fb === 'albatross') return fa === 'walrus' || fb === 'walrus'; return true; }
  hostile(a, b) { if (a.team === 'hunters' || b.team === 'hunters') return a.isPlayer || b.isPlayer; return this.rel(a.team, b.team); }
  friendlyLoc(l) { return !this.rel(l.f, this.faction); }
  start() {
    const g = this.game, w = g.world, pr = this.profile;
    this.t = 0; this.tick = 0; this.spawned = new Set(); this.patrolT = 20; this.battleT = 60; this.saveT = 10; this.mission = null; this.battle = null; this.fate = null; this.fishing = null; this.playerEvade = 1.5; pr.fish = pr.fish || 0;
    const home = w.locById[FACTIONS[this.faction].home];
    const s = pr.pos && w.h(pr.pos.x, pr.pos.z) > -5 ? pr.pos : { x: home.board.x, z: home.board.z + 7 };
    g.player = g.spawn({ faction: this.faction, cls: this.cls, team: this.faction, name: pr.name, isPlayer: true, x: s.x, z: s.z });
    for (const l of w.locs) { // vehicles parked at every settlement, owned by its faction
      const r = mulberry32(l.px * 7 + l.py), pt = () => w.landPointNear(l.board.x, l.board.z, 5, 16, r);
      let p = pt(); g.spawnVehicle('waddle', p.x, p.z, r() * 6.28).f = l.f;
      if (l.f === 'penguins' && l.size >= 2) { p = pt(); g.spawnVehicle('gentoo', p.x, p.z, r() * 6.28).f = l.f; }
      if (l.f === 'seals' || l.f === 'orcas') { for (let i = 0; i < 30; i++) { const a = r() * 6.28, d = l.R + 10 + r() * 60, x = l.x + Math.cos(a) * d, z = l.z + Math.sin(a) * d; if (w.h(x, z) < -1.5) { g.spawnVehicle('manta', x, z, a).f = l.f; break; } } }
    }
    this.round = pr.round;
    if (this.round && this.round.fated) { const fee = this.round.S; this.settle(); g.ui.toast(`You were taken down while you were away. Hospital bill −${fee}.`); } // closing the game mid-attack does not dodge the bill
    else if (!this.round) this.newRound();
    this.newMission(); g.ui.toast(`Welcome to ${w.nearestLoc(s.x, s.z).name}, ${pr.name}. Earn coins any way you like. Stay alive.`);
  }
  dispose() { this.savePos(); this.endBattle(); }
  savePos() { const p = this.game.player; if (p && p.alive) { this.profile.pos = { x: p.pos.x, z: p.pos.z }; this.save(); } }
  // ----- the round -----
  newRound() { // the bill for this round is drawn at random from the tiers the player can cover
    const pr = this.profile; pr.round = null; const cap = Math.max(this.spendable ? this.spendable() : this.wallet.coins, LIFE_TIERS[0]), f = rollFate('life');
    let tot = 0; LIFE_TIERS.forEach((t, i) => { if (t <= cap) tot += TIER_WEIGHT[i]; }); let u = f.pick * tot, S = LIFE_TIERS[0]; for (let i = 0; i < LIFE_TIERS.length; i++) { if (LIFE_TIERS[i] > cap) break; S = LIFE_TIERS[i]; if (u < TIER_WEIGHT[i]) break; u -= TIER_WEIGHT[i]; }
    pr.round = this.round = { S, P: Math.max(1, Math.round(S * f.mult)), earned: 0, fated: false, seed: f.seed }; this.fate = null; this.playerEvade = 1.5; this.save();
  }
  earn(frac, label) {
    const r = this.round, g = this.game; if (!r || r.fated || !g.player.alive) return 0;
    let amt = Math.max(1, Math.round(frac * PAY_BASE)); const left = r.P - r.earned, last = amt >= left; if (last) amt = left;
    if (amt > 0) { r.earned += amt; this.wallet.coins += amt; this.profile.stats.banked += amt; g.ui.reward(amt, label); audio.coin(); }
    if (last) this.triggerFate(); else this.save();
    return amt;
  }
  // The round has paid out in full, so this life has to end. It ends the way any life out here might: an ordinary raiding
  // party turns up, in plain view, and a fight follows that the player can take part in and even win rounds of. The
  // outcome is fixed all the same. More squads arrive as the first are beaten, wounds stop closing, the raiders shoot
  // straighter the longer it runs, and past a certain point every burst they fire finds its mark.
  triggerFate() {
    const g = this.game, r = this.round; r.fated = true; this.save(); // persisted first: from here the fee is owed whatever the player does
    this.mission = null; this.fishing = null; g.beacon.visible = false; this.playerEvade = 1;
    this.fate = { t: 0, tick: 0, wave: 0, ef: pick(ENEMY_OF[this.faction]), hunters: [], sure: 38 + Math.random() * 10, veh: 0, lastDir: g.camYaw + Math.PI };
    this.fateWave(g.camYaw + Math.PI + (Math.random() - 0.5) * 1.6, 80 + Math.random() * 25, 4);
  }
  fateWave(ang, dist, n) {
    const g = this.game, p = g.player, w = g.world, f = this.fate, F = FACTIONS[f.ef].name, cx = p.pos.x + Math.sin(ang) * dist, cz = p.pos.z + Math.cos(ang) * dist; f.wave++; f.lastDir = ang;
    for (let i = 0; i < n; i++) { const pt = w.landPointNear(cx, cz, 0, 9, Math.random, true); let fc = f.ef; if (fc === 'orcas' && !w.waterPointNear(pt.x, pt.z, 100)) fc = this.faction === 'walrus' ? 'seals' : 'walrus';
      const c = g.spawn({ faction: fc, team: 'hunters', x: pt.x, z: pt.z }); c.ai.forced = p; c.ai.sight = 400; c.ai.rush = true; c.resist = Math.max(0.3, 0.7 - f.wave * 0.1); f.hunters.push(c); }
    const brg = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(((Math.atan2(Math.sin(ang), -Math.cos(ang)) + 6.2832) % 6.2832) / 0.7854) % 8];
    g.ui.toast(f.wave === 1 ? `BATTLE:${F} raiding party to the ${brg}. They have seen you.` : `BATTLE:More ${F} coming in from the ${brg}!`);
  }
  updateFate(dt) {
    const g = this.game, p = g.player, f = this.fate; f.t += dt; f.tick -= dt; const P = Math.min(1.4, f.t / f.sure);
    p.lastHit = Math.max(p.lastHit, g.time - 5.5); // no time to catch a breath: wounds do not close while the raiders are on you
    f.hunters = f.hunters.filter(c => g.chars.includes(c)); const live = f.hunters.filter(c => c.alive);
    for (const c of live) { c.dmgMul = 0.16 + 1.5 * P * P; c.accMul = 1.7 - 1.35 * Math.min(1, P); } this.playerEvade = 2.4 - 1.4 * Math.min(1, P);
    if (f.tick > 0) return; f.tick = 0.5;
    // raiders left far behind are replaced by a party cutting the player off
    for (const c of live) if (dist2(c.pos, p.pos) > 170) { c.ai.forced = null; c.ai.passive = true; c.gone = 2; f.hunters.splice(f.hunters.indexOf(c), 1); }
    const near = f.hunters.filter(c => c.alive && c.gone == null);
    if (near.length < (f.t > f.sure ? 2 : 3) && g.chars.length < 40) { const mv = Math.hypot(p.vel.x, p.vel.z) > 4 ? Math.atan2(p.vel.x, p.vel.z) + (Math.random() - 0.5) * 0.8 : f.lastDir + 1.6 + Math.random() * 3; this.fateWave(mv, f.t > f.sure ? 45 : 70 + Math.random() * 20, 3 + (f.wave > 2 ? 1 : 0)); }
    // armour only buys time: the raiders bring something for it
    if (p.vehicle && !p.remote && near.length) { f.veh -= 0.5; if (f.veh <= 0) { f.veh = 2.4; const k = near[0], v = p.vehicle; g.eye(k, _v1); _v2.set(v.pos.x, v.pos.y + 1.2, v.pos.z).sub(_v1).normalize(); g.shoot(_v1, _v2, 95, 0, 0, k, 3, 3, 0xffb070, 0.4); audio.shot('launcher', dist2(k.pos, p.pos)); g.hitVehicle(v, (VEHICLES[v.type].hp || 120 + (1 - VEHICLES[v.type].resist) * 700) * 0.11, k); } }
    // from here on the raiders do not miss: steady, visible fire that wears the last of the health away
    if (f.t > f.sure && p.alive && !(p.vehicle && !p.remote)) { const k = near.find(c => g.world.los(g.eye(c, _v1), g.eye(p, _v2))) || near[0]; if (k) { g.eye(k, _v1); _v2.set(p.pos.x, p.pos.y + p.h * 0.55, p.pos.z).sub(_v1).normalize(); const wd = k.weapons[k.cur].def; g.shoot(_v1, _v2, Math.max(wd.speed || 120, 120), 0, 0, k, 0.6, 0, wd.col || 0xffffff, 0.16); audio.shot(wd.type === 'melee' ? 'auto' : wd.type, dist2(k.pos, p.pos)); k.lastShot = g.time;
        g.damage(p, (7 + (f.t - f.sure) * 1.6) / (k.dmgMul || 1), k, 'snipe'); } }
  }
  settle() { // the life is over: charge the fee and open the next round
    const r = this.round, g = this.game; this.wallet.coins -= r.S; this.profile.stats.games++; this.lastLife = { fee: r.S, earned: r.earned };
    for (const h of this.fate ? this.fate.hunters : []) { h.ai.forced = null; h.ai.passive = true; h.floorHp = 0; h.gone = 5; }
    this.fate = null; this.mission = null; this.fishing = null; g.beacon.visible = false; this.respawnT = 5.5; this.newRound();
  }
  sellFish() { const n = this.profile.fish || 0; let sum = 0; for (let i = 0; i < n && !this.round.fated; i++) { sum += this.earn(PAY.fish, 'Fresh fish sold'); this.profile.fish--; } this.save(); return sum; }
  endBattle() { const b = this.battle; if (b && b.mesh) this.game.scene.remove(b.mesh); this.battle = null; }
  botGoal(c) { const o = c.ai.obj, w = this.game.world; if (!o) return null; for (let i = 0; i < 6; i++) { const a = Math.random() * 6.283, d = Math.random() * o.r, x = o.x + Math.sin(a) * d, z = o.z + Math.cos(a) * d; if (!c.waterOnly || w.h(x, z) < -1.3) return { x, y: 0, z }; } return { x: o.x, y: 0, z: o.z }; }
  garrison(l) {
    const g = this.game, n = 2 + l.size * 2;
    for (let i = 0; i < n; i++) { const p = g.world.landPointNear(l.x, l.z, 6, l.R * 0.9); const c = g.spawn({ faction: l.f, team: l.f, x: p.x, z: p.z, home: { x: l.x, z: l.z, r: l.R * 0.9 }, tag: l.id }); c.loc = l; }
  }
  squad(faction, x, z, n, home, team) { const out = []; if (faction === 'orcas' && !this.game.world.waterPointNear(x, z, 140)) faction = this.faction === 'seals' ? 'penguins' : 'seals'; for (let i = 0; i < n; i++) { const p = this.game.world.landPointNear(x, z, 0, 8, Math.random, true); const c = this.game.spawn({ faction, team: team || faction, x: p.x, z: p.z, home: home || { x, z, r: 25 } }); out.push(c); } return out; }
  // pacing for the last fight: until the raiders' aim tightens for good, health cannot fall faster than a steady slide
  filterDamage(v, amt, a, how) { if (v.ai && a && a.ai) return amt * 0.5; if (!v.isPlayer) return amt; const f = this.fate; if (!f) return amt * 0.6; if (how === 'snipe') return amt; const floor = v.maxHp * clamp(1 - f.t / (f.sure * 0.9), 0.06, 1) - 6; return Math.max(0, Math.min(amt, v.hp - floor)); }
  newMission() {
    const g = this.game, w = g.world, p = g.player.pos, wet = g.player.waterOnly; let r = Math.random(); if (wet && r >= 0.55 && r < 0.8) r = 0.9;
    const far = (f) => { const c = w.locs.filter(l => f(l) && (!wet || l.arch || l.coastal) && dist2(l, p) > 160 && dist2(l, p) < 900); return c.length ? pick(c) : null; };
    let m = null;
    if (r < 0.3) { const n = 3 + Math.floor(Math.random() * 3); m = { type: 'bounty', n, done: 0, reward: 0.1 * n, text: `Bounty: take down ${n} hostiles` }; }
    else if (r < 0.55) { const l = far(l => this.friendlyLoc(l)); if (l) m = { type: 'deliver', loc: l, reward: 0.2 + dist2(l, p) / 1000, text: `Deliver supplies to ${l.name}` }; }
    else if (r < 0.8) { const l = far(l => !this.friendlyLoc(l)); if (l) m = { type: 'raid', loc: l, n: 3, done: 0, reward: 0.5 + dist2(l, p) / 1100, text: `Raid ${l.name}: defeat 3 defenders` }; }
    else { const l = far(() => true); if (l) m = { type: 'recon', loc: l, reward: 0.18 + dist2(l, p) / 1050, text: `Recon the ${l.kind.toLowerCase()} at ${l.name}` }; }
    this.mission = m || { type: 'bounty', n: 3, done: 0, reward: 0.3, text: 'Bounty: take down 3 hostiles' };
  }
  completeMission() { const m = this.mission; this.mission = null; this.earn(m.reward, 'Mission complete!'); if (!this.round.fated) this.newMission(); }
  onKill(v, k) {
    const g = this.game;
    if (v.isPlayer) { // going down before the round has paid out is free: the medics cover it and the round carries on
      if (this.round.fated) this.settle(); else { this.lastLife = { fee: 0, earned: this.round.earned }; this.fishing = null; this.respawnT = 5.5; }
      return; }
    if (k && k.isPlayer && v.team !== 'hunters') { this.profile.stats.kills++; const m = this.mission; this.earn(PAY.kill, `${v.name} down`); if (!this.round.fated && m && m === this.mission) { if (m.type === 'bounty' && ++m.done >= m.n) this.completeMission(); else if (m.type === 'raid' && v.tag === m.loc.id && ++m.done >= m.n) this.completeMission(); } }
    if (this.battle && this.battle.foes.includes(v) && this.battle.foes.every(c => !c.alive)) { g.ui.toast('BATTLE:Battle won! The line holds.'); this.endBattle(); this.earn(PAY.battle, 'Battle bonus'); }
  }
  // wrecking things that belong to a hostile faction pays
  onDestroy(kind, f, v) {
    if (!f || !this.rel(f, this.faction)) return;
    if (kind === 'vehicle') this.earn((VPAY[v.type] || 0.1) * 0.5, `${VEHICLES[v.type].name} destroyed`); else if (kind === 'prop') this.earn(PAY.prop, 'Enemy supplies wrecked');
    else if (kind === 'pod') this.earn(PAY.pod, 'Gondola knocked off'); else if (kind === 'wheel') this.earn(PAY.wheel, 'Landmark destroyed: the Ferris wheel!'); else if (kind === 'machine') this.earn(PAY.machine, 'Enemy installation knocked out');
  }
  // a stolen hostile vehicle can be traded in at any town of your own faction
  tradeOffer() {
    const g = this.game, p = g.player, v = p.vehicle; if (!v || p.remote || !v.f || !this.rel(v.f, this.faction) || VEHICLES[v.type].fixed) return null;
    const l = g.world.nearestLoc(v.pos.x, v.pos.z, l => l.f === this.faction); if (!l || dist2(l, v.pos) > l.R + (VEHICLES[v.type].water ? 90 : 0)) return null;
    return { loc: l, amt: Math.max(1, Math.round((VPAY[v.type] || 0.1) * PAY_BASE)), name: VEHICLES[v.type].name };
  }
  onVehicleSpecial(v) { const o = this.tradeOffer(), g = this.game; if (!o) return; g.exitVehicle(g.player); g.scene.remove(v.model.root); g.vehicles.splice(g.vehicles.indexOf(v), 1); this.earn((VPAY[v.type] || 0.1), `${o.name} traded in at ${o.loc.name}`); }
  fishSpot() { const p = this.game.player; if (p.vehicle) return null; for (const s of this.game.world.fishSpots) if (Math.abs(s.x - p.pos.x) < 4.5 && Math.abs(s.z - p.pos.z) < 4.5) return s; return null; }
  reach() { return this.game.player.waterOnly ? 17 : 6; }
  onUse() {
    const g = this.game, p = g.player, l = g.world.nearestLoc(p.pos.x, p.pos.z), fs = this.fishSpot();
    if (fs && !this.fate) { if ((this.profile.fish || 0) >= 8) g.ui.toast('Your pack is full of fish. Sell them at a friendly Mission Board.'); else if (!this.fishing) { this.fishing = { t: 2.5 + Math.random() * 3, x: p.pos.x, z: p.pos.z }; g.ui.toast('Line in the water… hold still.'); } return; }
    if (dist2(l.board, p.pos) < this.reach()) { if (this.friendlyLoc(l)) g.ui.openBoard(this, l); else g.ui.toast('This board belongs to a hostile faction.'); }
  }
  update(dt) {
    const g = this.game, w = g.world, p = g.player; this.t += dt;
    if (!p.alive) { this.respawnT -= dt; if (this.respawnT <= 0) { const l = w.nearestLoc(p.pos.x, p.pos.z, l => l.f === this.faction) || w.locById[FACTIONS[this.faction].home]; revive(g, p, l.board.x, l.board.z + 7); g.ui.toast(this.lastLife.fee ? `Patched up at ${l.name}. Hospital bill −${this.lastLife.fee}.` : `Patched up at ${l.name}. No charge this time.`); if (!this.mission) this.newMission(); } }
    const f = this.fate;
    if (f && p.alive) this.updateFate(dt);
    if (this.fishing) { const fi = this.fishing; fi.t -= dt; if (!p.alive || p.vehicle || Math.hypot(p.pos.x - fi.x, p.pos.z - fi.z) > 2.5) { this.fishing = null; g.ui.toast('You reeled in early. Nothing on the line.'); } else if (fi.t <= 0) { this.fishing = null; this.profile.fish = (this.profile.fish || 0) + 1; this.save(); g.ui.toast(`Caught ${pick(['an Antarctic toothfish', 'a silverfish', 'a fat icefish', 'a rockcod'])}! (${this.profile.fish} carried)`); audio.coin(); g.puff(fi.x, p.pos.y + 0.3, fi.z, 5, 0xffffff, 1.5, 0.3); } }
    this.tick -= dt; if (this.tick > 0) return; this.tick = 0.5;
    // ice caches lie out in the wilderness, well away from any town; they appear as the player comes near and grow back some minutes after being taken
    if (!this.sites) { const rr = mulberry32(90210), W = 4380, H = 3210; this.sites = []; for (let i = 0; i < 9000 && this.sites.length < 130; i++) { const x = (rr() - 0.5) * W, z = (rr() - 0.5) * H, hh = w.h(x, z); if (hh > -0.3 ? hh < 1 || w.slope(x, z) > 0.5 : rr() > 0.008) continue; if (w.locs.some(l => Math.hypot(l.x - x, l.z - z) < l.R * 1.7 + 70) || this.sites.some(q => Math.hypot(q.x - x, q.z - z) < 170)) continue; this.sites.push({ x, z, sh: null, t: 0 }); } }
    for (const q of this.sites) { const d = dist2(q, p.pos); if (q.sh && !g.shards.includes(q.sh)) { q.sh = null; q.t = this.t + 420; } if (!q.sh && d < 330 && this.t >= q.t) q.sh = g.spawnShard(q.x, q.z, q); else if (q.sh && d > 470) { g.removeShards(q); q.sh = null; } }
    // settlement garrisons stream in/out around the player
    for (const l of w.locs) { const d = dist2(l, p.pos); if (d < 270 && !this.spawned.has(l.id)) { this.spawned.add(l.id); this.garrison(l); } else if (d > 430 && this.spawned.has(l.id)) { this.spawned.delete(l.id); for (const c of g.chars.filter(c => c.loc === l)) g.remove(c); } }
    for (const c of g.chars.slice()) { if (c.isPlayer || c.loc) continue; if (c.gone != null) { c.gone -= 0.5; if (c.gone <= 0) g.remove(c); } else if (c.team !== 'hunters' && dist2(c.pos, p.pos) > 380) g.remove(c); }
    // roaming patrols to jump (or be jumped by)
    this.patrolT -= 0.5;
    if (this.patrolT <= 0 && p.alive && g.chars.length < 34) { this.patrolT = 22 + Math.random() * 25; const a = g.camYaw + Math.PI + (Math.random() - 0.5) * 2.4, d = 110 + Math.random() * 50, fc = Math.random() < 0.75 ? pick(ENEMY_OF[this.faction]) : 'albatross'; this.squad(fc, p.pos.x + Math.sin(a) * d, p.pos.z + Math.cos(a) * d, 2 + Math.floor(Math.random() * 2), { x: p.pos.x, z: p.pos.z, r: 60 }); }
    this.battleT -= 0.5;
    if (this.battleT <= 0 && p.alive && !this.battle && g.chars.length < 30) { this.battleT = 100 + Math.random() * 70; const a = Math.random() * 6.28, bx = p.pos.x + Math.sin(a) * 130, bz = p.pos.z + Math.cos(a) * 130, ef = pick(ENEMY_OF[this.faction]);
      const wp = ef === 'orcas' || this.faction === 'orcas' ? w.waterPointNear(bx, bz, 140, -1.8, 10) : null;
      if (wp) {
        // a fight with orcas is fought over a sonar buoy out on the water, so the shore party has to swim for it
        const mine = this.faction === 'orcas', sh = w.landPointNear(wp.x, wp.z, mine ? 60 : 25, mine ? 110 : 70), home = { x: wp.x, z: wp.z, r: 22 }, mesh = buoyMesh(); mesh.position.set(wp.x, 0.1, wp.z); g.scene.add(mesh);
        const friends = this.squad(this.faction, mine ? wp.x : sh.x, mine ? wp.z : sh.z, 4, home), foes = this.squad(ef, mine ? sh.x : wp.x, mine ? sh.z : wp.z, 5, home);
        for (const c of friends.concat(foes)) { c.ai.push = true; c.ai.obj = { x: wp.x, z: wp.z, r: c.waterOnly ? 20 : 5 }; }
        this.battle = { x: wp.x, z: wp.z, foes, buoy: { fuse: 0, mine }, mesh };
        g.ui.toast(mine ? `BATTLE:${FACTIONS[ef].name} raiders are swimming for our sonar buoy near ${w.nearestLoc(wp.x, wp.z).name}! Defend it.` : `BATTLE:Orcas have anchored a sonar buoy near ${w.nearestLoc(wp.x, wp.z).name}! Swim alongside it for 4 seconds to scuttle it, or drive the pod off.`);
      } else { const home = { x: bx, z: bz, r: 22 }; this.squad(this.faction, bx - 14, bz, 4, home); this.battle = { x: bx, z: bz, foes: this.squad(ef === 'orcas' ? pick(ENEMY_OF[this.faction].filter(f => f !== 'orcas')) : ef, bx + 14, bz, 5, home) }; g.ui.toast(`BATTLE:${FACTIONS[this.battle.foes[0].faction].name} are attacking near ${w.nearestLoc(bx, bz).name}! Your faction needs you.`); } }
    const bt = this.battle;
    if (bt && bt.buoy) { bt.mesh.position.y = 0.1 + Math.sin(this.t * 1.4) * 0.12; let n = 0; for (const c of g.chars) if (c.alive && !c.waterOnly && dist2(c.pos, bt) < 8 && (bt.buoy.mine ? bt.foes.includes(c) : c.isPlayer || c.faction === this.faction)) n++;
      if (n && !bt.buoy.fuse && !bt.buoy.mine && dist2(p.pos, bt) < 8) g.ui.toast('Setting the scuttling charge… hold here.');
      bt.buoy.fuse = n ? bt.buoy.fuse + 0.5 : Math.max(0, bt.buoy.fuse - 0.25);
      if (bt.buoy.fuse >= (bt.buoy.mine ? 9 : 4)) { g.explode(_v1.set(bt.x, 1, bt.z), 5, 0, null); for (const c of bt.foes) if (c.alive) { c.ai.passive = true; c.gone = 7; }
        if (bt.buoy.mine) g.ui.toast('The raiders scuttled our sonar buoy and slipped away.'); else { g.ui.toast('BATTLE:Sonar buoy scuttled! The pod withdraws.'); this.earn(PAY.battle, 'Battle bonus'); }
        this.endBattle(); } }
    if (this.battle && dist2(this.battle, p.pos) > 420) this.endBattle();
    const m = this.mission;
    if (m && m.loc) { g.beacon.visible = true; g.beacon.position.set(m.loc.x, m.loc.y + 150, m.loc.z); if ((m.type === 'deliver' || m.type === 'recon') && dist2(m.loc, p.pos) < (p.waterOnly ? m.loc.R + 75 : 32)) this.completeMission(); } else g.beacon.visible = false;
    this.saveT -= 0.5; if (this.saveT <= 0) { this.saveT = 10; this.savePos(); }
  }
  hud() {
    const g = this.game, p = g.player, r = this.round, m = this.mission, l = g.world.nearestLoc(p.pos.x, p.pos.z), nv = p.alive && !p.vehicle ? g.nearVehicle(p) : null; let prompt = null, prompt2 = null;
    if (p.alive) { if (p.vehicle) prompt = g.hitchTarget(p.vehicle) ? 'Hitch trailer' : p.remote ? 'Unlink' : 'Exit vehicle'; else if (nv) prompt = p.waterOnly ? 'Link: ' + VEHICLES[nv.type].name : VEHICLES[nv.type].fixed ? 'Man the gun' : nv.f && this.rel(nv.f, this.faction) ? 'Steal ' + VEHICLES[nv.type].name : 'Drive'; else if (this.fishSpot() && !this.fate) prompt = this.fishing ? null : 'Fish'; else if (dist2(l.board, p.pos) < this.reach()) prompt = 'Mission Board';
      if (p.vehicle && p.vehicle.towing) prompt2 = g.towAction(p.vehicle).kind === 'release' ? 'Release Manta into the water' : 'Unhitch trailer'; else { const o = this.tradeOffer(); if (o) prompt2 = `Trade in ${o.name} (+${o.amt})`; } }
    const stolen = p.vehicle && p.vehicle.f && this.rel(p.vehicle.f, this.faction) && !p.remote;
    return { top: `<span>${ic('coin')}+${r.earned} <small>since last bill</small></span>${this.profile.fish ? `<span>${ic('fish')}${this.profile.fish}</span>` : ''}`,
      objective: this.fate ? 'Raiding party engaging. Fight them off.' : this.fishing ? 'Fishing… hold still' : stolen ? `Stolen ${VEHICLES[p.vehicle.type].name}: drive it to one of your faction's towns to trade it in` : m ? m.text + (m.n ? ` (${m.done}/${m.n})` : '') + (m.loc ? ` · ${Math.round(dist2(m.loc, p.pos))}m` : '') : '',
      dead: !p.alive ? (this.lastLife && this.lastLife.fee ? `WASTED · Hospital bill −${this.lastLife.fee}` : 'KNOCKED OUT · Hospital bill: free this time') + ` · back in ${Math.ceil(Math.max(0, this.respawnT))}…` : null, prompt, prompt2, locked: !!this.fate && p.alive };
  }
  markers() { const out = []; if (this.mission && this.mission.loc) out.push({ x: this.mission.loc.x, z: this.mission.loc.z, col: '#ffd23a' }); if (this.battle) out.push({ x: this.battle.x, z: this.battle.z, col: '#ff4a4a' }); return out; }
}

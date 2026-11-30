// Catalog page: builds cards from the game's own data tables and renders each model to an image.
import * as THREE from '../vendor/three.module.min.js';
import { FACTIONS, CLASSES, WEAPONS, SPECIALS, VEHICLES } from '../js/data.js';
import { weaponMesh, makeVehicle } from '../js/models.js';
import { makeChar } from '../js/animals.js';
import { ic } from '../js/icons.js';

const $ = s => document.querySelector(s), main = $('#main'), jobs = [];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TYPE = { semi: 'Semi-automatic', auto: 'Automatic', shotgun: 'Shotgun', sniper: 'Sniper rifle', launcher: 'Launcher', flame: 'Sprayer', melee: 'Melee' };
const SPECIAL_TEXT = {
  grenade: 'Lobs a packed-snow charge in an arc. 80 damage at the centre, 6.5 m blast.',
  strike: 'Marks the spot you are aiming at. After 1.8 s six shells fall within 9 m, 75 damage each with a 6.5 m blast.',
  heal: 'Restores 50% of your health at once and 30% to every ally within 10 m.',
  dash: 'A 0.3 second burst forward at 24 m/s. Closes distance or breaks contact.',
};
const BODY = { seals: 1.3, walrus: 1.4, orcas: 2.1 };
const n1 = v => (Math.round(v * 10) / 10).toString(), tint = f => `style="--tint:${FACTIONS[f].css}"`;
const bar = (label, v, max, text) => `<div class="bar"><span>${label}</span><i style="--w:${Math.max(3, Math.min(100, v / max * 100))}%"></i><b>${text ?? n1(v)}</b></div>`;
const rows = r => `<table>${r.filter(Boolean).map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;
let seq = 0;
const card = (f, title, sub, body, job, tagText) => { const id = 'pic' + seq++; if (job) jobs.push([id, job]); return `<article class="card" data-f="${f}" ${tint(f)}><div class="pic ${job ? 'wait' : ''}" id="${id}">${job ? '' : `<span class="ico">${ic(sub.ico)}</span>`}<span class="tag">${esc(tagText || FACTIONS[f].name)}</span></div><div class="body"><h4>${esc(title)}</h4>${body}</div></article>`; };

// who carries what
const users = {}; for (const f in CLASSES) for (const c of CLASSES[f]) for (const w of c.w) (users[w] = users[w] || []).push({ f, c });
const maxDps = Math.max(...Object.values(WEAPONS).map(w => w.dmg * (w.pellets || 1) * w.rate));

let html = `<h2 id="factions">Factions</h2><p>Three playable armies and two that appear as allies, enemies and bounty hunters.</p><div class="fac">${Object.entries(FACTIONS).map(([f, F]) => `<div data-f="${f}" ${tint(f)}><b>${F.name}</b> <small>· ${F.tag}${F.playable ? '' : ' · not playable'}</small><p>${esc(F.blurb)}</p>${rows([['Base health', F.hp], ['Body size', (BODY[f] || 1) + '×'], ['Land speed', f === 'orcas' ? 'water only' : Math.round(F.land * 100) + '%'], ['Swim speed', Math.round(F.swim * 100) + '%']])}</div>`).join('')}</div>`;

html += `<h2 id="archetypes">Archetypes</h2><p>The roles you pick before a match. Health and speed already include the faction's base stats.</p>`;
for (const f in CLASSES) { const F = FACTIONS[f];
  html += `<section data-f="${f}"><h3><i style="background:${F.css}"></i>${F.name} <small>${F.playable ? 'playable' : 'bots only'}</small></h3><div class="grid">${CLASSES[f].map(c => { const sp = SPECIALS[c.special], hp = Math.round(F.hp * c.hp);
    return card(f, c.name, null, `<p>${esc(c.desc || 'Non-playable faction unit.')}</p>${bar('Health', hp, 200, hp)}${f === 'orcas' ? '' : bar('Land', 6.4 * F.land * c.speed, 9, n1(6.4 * F.land * c.speed) + ' m/s')}${bar('Swim', 5 * F.swim * c.speed, 11, n1(5 * F.swim * c.speed) + ' m/s')}${rows([['Primary', WEAPONS[c.w[0]].name], ['Secondary', WEAPONS[c.w[1]] ? WEAPONS[c.w[1]].name : 'none'], ['Special', `${sp.icon} ${c.strike || sp.name}`], ['Special cooldown', sp.cd + ' s'], f === 'penguins' ? ['Sprint', 'belly-slide, 1.75×'] : f === 'orcas' ? ['Movement', 'cannot leave water'] : ['Sprint', '1.5×']])}`, () => char(f, c)); }).join('')}</div></section>`; }

html += `<h2 id="weapons">Weapons</h2><p>Damage is per hit (per pellet for shotguns). DPS is sustained fire ignoring reloads.</p><div class="grid">${Object.entries(WEAPONS).map(([id, w]) => { const u = users[id] || [], f = u[0] ? u[0].f : 'penguins', dps = w.dmg * (w.pellets || 1) * w.rate, melee = w.type === 'melee';
  return card(f, w.name, null, `${bar('Damage', w.dmg * (w.pellets || 1), 90, w.pellets ? `${w.dmg}×${w.pellets}` : w.dmg)}${bar('Fire rate', w.rate, 20, n1(w.rate) + '/s')}${bar('Range', w.range, 220, n1(w.range) + ' m')}${bar('DPS', dps, maxDps, Math.round(dps))}${rows([['Type', TYPE[w.type]], !melee && ['Magazine', w.mag], !melee && ['Reload', w.reload + ' s'], !melee && ['Projectile speed', w.speed + ' m/s'], w.blast && ['Blast radius', w.blast + ' m'], ['Carried by', u.map(x => x.c.name).join(', ') || '—']])}`, () => weapon(id), TYPE[w.type]); }).join('')}</div>`;

html += `<h2 id="vehicles">Vehicles</h2><p>All drivable in Open World: walk up and press E. Armour is the share of incoming damage the vehicle absorbs for its driver.</p><div class="grid">${Object.entries(VEHICLES).map(([id, v]) => { const g = v.gun;
  return card(v.f, v.name, null, `<p>${esc(v.desc)}</p>${bar('Top speed', v.max, 30, v.max + ' m/s')}${bar('Armour', (1 - v.resist) * 100, 100, Math.round((1 - v.resist) * 100) + '%')}${bar('Handling', v.turn, 2, n1(v.turn))}${rows([['Type', v.fixed ? 'Fixed emplacement' : v.tow ? 'Towed trailer' : v.water ? 'Water only' : 'Land'], v.gun2 && ['Secondary', `${v.gun2.name}: ${v.gun2.dmg} dmg, ${Math.round(1 / v.gun2.cd)}/s`], ['Acceleration', v.acc + ' m/s²'], ['Driver', v.seat < -5 ? 'Enclosed' : 'Exposed'], ['Weapon', g ? g.name : 'Unarmed'], g && ['Damage / blast', `${g.dmg} / ${g.blast} m`], g && ['Fire interval', g.cd + ' s' + (g.salvo ? ` × ${g.salvo}, then ${g.reload} s` : '')], g && ['Shell speed', g.speed + ' m/s']])}`, () => vehicle(id, v), v.fixed ? 'Artillery' : v.tow ? 'Trailer' : v.water ? 'Naval' : 'Ground'); }).join('')}</div>`;

html += `<h2 id="specials">Specials</h2><p>One per archetype, on its own cooldown.</p><div class="grid">${Object.entries(SPECIALS).map(([id, s]) => { const us = []; for (const f in CLASSES) for (const c of CLASSES[f]) if (c.special === id && FACTIONS[f].playable) us.push(c.strike ? `${c.name} (${c.strike})` : c.name);
  return card('penguins', s.name, { ico: s.icon }, `<p>${SPECIAL_TEXT[id]}</p>${rows([['Cooldown', s.cd + ' s'], ['Used by', us.join(', ')]])}`, null, 'Special'); }).join('')}</div>`;
main.innerHTML = html;

// faction filter
const fl = $('#filters'); fl.innerHTML = `<button class="on" data-f="">All</button>` + Object.entries(FACTIONS).map(([f, F]) => `<button data-f="${f}">${F.name}</button>`).join('');
fl.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; fl.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); const f = b.dataset.f; main.querySelectorAll('[data-f]').forEach(el => el.classList.toggle('hide', !!f && el.dataset.f !== f)); });

// ---------- model renders ----------
const W = 720, H = 480; let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); renderer.setSize(W, H, false); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; } catch (e) { renderer = null; }
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, W / H, 0.05, 400), sun = new THREE.DirectionalLight(0xfff4e0, 2.6), box = new THREE.Box3(), ctr = new THREE.Vector3(), size = new THREE.Vector3();
scene.add(new THREE.HemisphereLight(0xe6f3ff, 0xa8c8ea, 1.5), sun, sun.target); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.ShadowMaterial({ opacity: 0.22 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
function snap(obj, dir, pad = 1.12, ground = true) {
  scene.add(obj); obj.updateMatrixWorld(true); box.setFromObject(obj); box.getCenter(ctr); box.getSize(size);
  const r = size.length() / 2 * pad, d = r / Math.sin(cam.fov * Math.PI / 360);
  cam.position.copy(ctr).addScaledVector(dir.normalize(), d); cam.lookAt(ctr); cam.near = d / 50; cam.far = d * 4; cam.updateProjectionMatrix();
  floor.visible = ground; floor.position.set(ctr.x, box.min.y, ctr.z); floor.scale.setScalar(r * 3);
  sun.position.set(ctr.x + r * 1.2, ctr.y + r * 2.4, ctr.z + r * 1.6); sun.target.position.copy(ctr); const sc = sun.shadow.camera; sc.left = sc.bottom = -r * 1.6; sc.right = sc.top = r * 1.6; sc.near = 0.1; sc.far = r * 8; sc.updateProjectionMatrix();
  renderer.render(scene, cam); const url = renderer.domElement.toDataURL('image/png'); scene.remove(obj); return url;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function char(f, c) {
  const m = makeChar(f, c.id), wet = f === 'orcas'; m.setWeapon(c.w[0]); m.root.scale.setScalar(BODY[f] || 1);
  const fake = { vel: { x: 0, z: 0 }, sliding: false, swim: wet, alive: true, pitch: 0, yaw: 0, flash: 0, swing: 0, recoil: 0, reload: 0, cd: 0, vehicle: null, cur: 0, weapons: [{ def: WEAPONS[c.w[0]] }] };
  for (let i = 0; i < 90; i++) m.animate(fake, 0.016, 2 + i * 0.016);
  return snap(m.root, wet ? V(1, 0.45, 0.9) : V(0.75, 0.3, 1), wet ? 0.62 : 0.8);
}
function weapon(id) { const g = weaponMesh(id); g.rotation.z = 0.12; return snap(g, V(1, 0.28, 0.3), 0.62, false); }
function vehicle(id, v) { const m = makeVehicle(id, FACTIONS[v.f].color); if (m.turret) m.turret.rotation.y = -0.35; if (m.elev) m.elev.rotation.x = -0.12; return snap(m.root, V(0.85, 0.42, 1), 0.76, !v.water); }
(function next() { const j = jobs.shift(); if (!j) return; const el = document.getElementById(j[0]); el.classList.remove('wait');
  if (renderer) { try { const img = new Image(); img.alt = el.parentNode.querySelector('h4').textContent; img.src = j[1](); el.prepend(img); } catch (e) { console.error(e); el.insertAdjacentHTML('afterbegin', `<span class="ico">${ic('snow')}</span>`); } } else el.insertAdjacentHTML('afterbegin', `<span class="ico">${ic('snow')}</span>`);
  setTimeout(next, 0); })();

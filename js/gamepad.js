// Controller support. In play it follows the usual shooter layout; in menus it moves a focus ring between buttons.
//   Left stick move · click to sprint        Right stick look
//   RT fire · LT zoom or scope               A jump, hold to rise in water · D-pad down sinks
//   B or RB slide, dash, tail whack          X interact and reload · Y swap weapon
//   LB special ability                       D-pad up take over a team-mate (Skirmish)
//   Start pause · Back/View map
const DZ = 0.16, axis = v => { const a = Math.abs(v); return a < DZ ? 0 : Math.sign(v) * (a - DZ) / (1 - DZ); };
export class Pad {
  constructor(input, ui, game) { this.input = input; this.ui = ui; this.game = game; this.prev = []; this.rep = 0; this.sprint = false; this.focus = null;
    addEventListener('gamepadconnected', e => { ui.toast && game.mode && ui.toast('Controller connected: ' + e.gamepad.id.split('(')[0].trim()); });
    for (const ev of ['mousemove', 'keydown', 'touchstart']) addEventListener(ev, e => { if (ev === 'mousemove' && !e.movementX && !e.movementY) return; if (input.padActive) { input.padActive = false; this.setFocus(null); } }, { passive: true }); }
  pad() { const ps = navigator.getGamepads ? navigator.getGamepads() : []; for (const p of ps) if (p && p.connected && p.buttons.length >= 10) return p; return null; }
  poll(dt) {
    const gp = this.pad(), inp = this.input; if (!gp) { if (inp.pad) inp.pad = null; return; }
    const b = gp.buttons.map(x => x.pressed || x.value > 0.45), hit = i => b[i] && !this.prev[i], lx = axis(gp.axes[0] || 0), ly = axis(gp.axes[1] || 0), rx = axis(gp.axes[2] || 0), ry = axis(gp.axes[3] || 0);
    if (b.some(Boolean) || lx || ly || rx || ry) inp.padActive = true;
    if (inp.enabled) this.play(gp, b, hit, lx, ly, rx, ry, dt); else { inp.pad = null; this.menu(b, hit, lx, ly, rx, ry, dt); }
    this.prev = b;
  }
  play(gp, b, hit, lx, ly, rx, ry, dt) {
    const inp = this.input; this.setFocus(null);
    if (hit(10)) this.sprint = !this.sprint; if (ly > -0.5) this.sprint = false;
    inp.pad = { mx: lx, mz: -ly, sprint: this.sprint, act: b[1] || b[5], up: b[0], down: b[13] };
    const slow = b[6] ? 0.45 : 1, curve = v => v * (0.35 + 0.65 * Math.abs(v)); inp.lookX += curve(rx) * 3.1 * slow * inp.sens * dt; inp.lookY += curve(ry) * 2.1 * slow * inp.sens * dt;
    if (b[7] !== !!this.prev[7]) inp.fire = b[7]; if (b[6] !== !!this.prev[6]) inp.ads = b[6];
    if (hit(0)) inp.press('jump'); if (hit(1) || hit(5)) inp.press('act'); if (hit(2)) { inp.press('use'); inp.press('reload'); } if (hit(3)) inp.press('swap'); if (hit(4)) inp.press('special'); if (hit(12)) inp.press('switch'); if (hit(9)) inp.press('pause'); if (hit(8)) inp.press('map');
  }
  // ---- menus: a focus ring that steps to the nearest control in the direction pushed ----
  items() { return [...this.ui.root.querySelectorAll('[data-act], a.btn, input')].filter(e => !e.disabled && e.offsetParent !== null && !(e.classList.contains('overlay') || e.classList.contains('mapview'))); }
  setFocus(el) { if (this.focus === el) return; if (this.focus) this.focus.classList.remove('gpf'); this.focus = el; if (el) { el.classList.add('gpf'); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }
  step(dx, dy) {
    const items = this.items(); if (!items.length) return; if (!this.focus || !this.focus.isConnected || !items.includes(this.focus)) { this.setFocus(items.find(e => e.classList.contains('orange') && !e.classList.contains('sm')) || items.find(e => e.classList.contains('mode')) || items[0]); return; }
    const r = this.focus.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; let best = null, bs = 1e9;
    for (const e of items) { if (e === this.focus) continue; const q = e.getBoundingClientRect(), ex = q.left + q.width / 2 - cx, ey = q.top + q.height / 2 - cy, along = ex * dx + ey * dy, across = Math.abs(ex * dy) + Math.abs(ey * dx); if (along < 6) continue; const sc = along + across * 2.4; if (sc < bs) { bs = sc; best = e; } }
    if (best) { this.setFocus(best); return; }
    if (this.focus.type === 'range' && dx) { const el = this.focus; el.value = +el.value + dx * (+el.step || 1) * 2; el.dispatchEvent(new Event('input')); }
  }
  menu(b, hit, lx, ly, rx, ry, dt) {
    const ui = this.ui, st = ui.overlay === 'map' ? ui.mapSt : null;
    if (st) { st.x += (lx + rx) * 420 * dt / (st.z / st.z0); st.y += (ly + ry) * 420 * dt / (st.z / st.z0); if (b[7]) st.z *= 1 + dt * 1.4; if (b[6]) st.z /= 1 + dt * 1.4; if (hit(1) || hit(8) || hit(9)) ui.act_resume(); if (hit(3)) ui.act_mapme(); return; }
    if (this.focus && !this.focus.isConnected) this.focus = null;
    let dx = (b[15] ? 1 : 0) - (b[14] ? 1 : 0) || (Math.abs(lx) > 0.55 ? Math.sign(lx) : 0), dy = (b[13] ? 1 : 0) - (b[12] ? 1 : 0) || (Math.abs(ly) > 0.55 ? Math.sign(ly) : 0); if (dx && dy) { if (Math.abs(lx) > Math.abs(ly)) dy = 0; else dx = 0; }
    if (dx || dy) { this.rep -= dt; if (this.rep <= 0) { this.step(dx, dy); this.rep = this.held ? 0.14 : 0.36; this.held = true; } } else { this.rep = 0; this.held = false; }
    if (this.focus && this.focus.type === 'range' && (b[14] || b[15]) && false) return;
    if (hit(0)) { if (!this.focus) this.step(0, 1); else if (this.focus.tagName === 'INPUT') this.focus.focus(); else this.focus.click(); }
    if (hit(1) || (hit(9) && ui.overlay)) { const back = ui.root.querySelector('[data-act=resume]') || ui.root.querySelector('[data-act=slots]') || (ui.root.querySelector('.modes') ? null : ui.root.querySelector('[data-act=menu]')); if (back && !back.disabled) back.click(); }
    const sc = ui.root.querySelector('.card > .bd, .screen'); if (sc && ry) sc.scrollTop += ry * 900 * dt;
  }
}

// Menus, HUD, minimap, save data.
import * as THREE from '../vendor/three.module.min.js';
import { FACTIONS, CLASSES, WEAPONS, SPECIALS, VEHICLES, CODEX, clamp } from './data.js';
import { SkirmishMode, BRMode, OpenWorldMode, rollFate, BR_TABLE, BR_PLAYERS, SKIRMISH_WIN, SKIRMISH_PAY, LIFE_TIERS, LIFE_TABLE } from './modes.js';
import { X0, Z0, CELL, NX, NZ } from './world.js';
import { audio } from './audio.js';
import { ic } from './icons.js';
import { ITEMS } from './game.js';
import { buildMapArt, MAP_S } from './mapart.js';

const KEY = 'antarctic-warfare-v1';
export const store = {
  data: (() => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; } })() || { slots: [null, null, null], active: -1, settings: { quality: matchMedia('(pointer: coarse)').matches ? 0 : 2, sens: 1, volume: 0.6, invertY: false } },
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (e) { /* storage full or blocked */ } },
  get profile() { return this.data.slots[this.data.active] || null; },
};
// An Open World life that has earned anything owes its hospital fee. That amount is held: it cannot be staked in
// other modes, and deleting the character settles it. This is what stops "earn a little, abandon, repeat".
const owes = sl => sl && sl.round && (sl.round.earned > 0 || sl.round.fated) ? sl.round.S : 0;
store.held = (except) => store.data.slots.reduce((t, sl) => t + (sl === except ? 0 : owes(sl)), 0);
store.spend = (except) => store.data.account.coins - store.held(except);
// one shared wallet + callsign for every mode; save slots hold Open World characters only
if (!store.data.account) { const a = store.data.slots.find(Boolean); store.data.account = { name: a ? a.name : '', coins: a ? Math.max(...store.data.slots.filter(Boolean).map(x => x.coins || 0)) : 1000, faction: a ? a.faction : 'penguins', cls: a ? a.cls : 'rifleman', stats: { kills: 0, wins: 0, games: 0 } }; }
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);
const STAKES = [25, 50, 100, 250, 500], PLAYABLE = ['penguins', 'seals', 'orcas'];
const _v = new THREE.Vector3();
const coin = n => `<span class="coin">${ic('coin')}${n}</span>`, pic = (f, c) => `img/c-${f}-${c}.webp`;
const card = (icon, title, body, cls = '', right = '') => `<div class="card ${cls}"><header>${ic(icon)}<h2>${title}</h2>${right}</header><div class="bd">${body}</div></div>`;
const FONT = '"Barlow SC", "Arial Narrow", sans-serif';
// what a reward is called on screen, worked out from the label the game gives it
const REWARDS = [
  [/ down$/, l => ({ kind: 'pop', icon: 'ko', title: 'Takedown', sub: l.replace(/ down$/, ''), key: 'kill:' + l.replace(/ down$/, '') })],
  [/^Battle bonus/, () => ({ kind: 'banner', icon: 'skirmish', k: 'Battle', title: 'Battle won', sub: 'The line holds' })],
  [/^Mission complete/, () => ({ kind: 'banner', icon: 'landmark', k: 'Mission', title: 'Mission complete', tone: 'var(--teal)' })],
  [/^Landmark destroyed/, l => ({ kind: 'banner', icon: 'blast', k: 'Demolition', title: 'Landmark destroyed', sub: l.split(': ')[1] || '', tone: 'var(--red)' })],
  [/traded in/, l => ({ kind: 'banner', icon: 'swap', k: 'Trade-in', title: 'Vehicle sold', sub: l })],
  [/destroyed$/, l => ({ kind: 'pop', icon: 'blast', title: 'Wrecked', sub: l.replace(/ destroyed$/, ''), key: 'wreck:' + l.replace(/ destroyed$/, ''), tone: 'var(--red)' })],
  [/supplies/, () => ({ kind: 'pop', icon: 'crate', title: 'Supplies wrecked', tone: 'var(--sky)' })],
  [/Gondola/, () => ({ kind: 'pop', icon: 'blast', title: 'Gondola down', tone: 'var(--red)' })],
  [/installation/, () => ({ kind: 'pop', icon: 'blast', title: 'Installation out', tone: 'var(--red)' })],
  [/stash/, () => ({ kind: 'pop', icon: 'coin', title: 'Frozen stash', tone: 'var(--gold)' })],
  [/fish/i, () => ({ kind: 'pop', icon: 'fish', title: 'Catch sold', tone: 'var(--teal)' })],
];
const STREAK = ['Takedown', 'Double takedown', 'Triple takedown', 'Rampage', 'Unstoppable'];

export class UI {
  constructor() {
    this.root = $('ui'); this.hudEl = $('hud'); this.mini = $('minimap').getContext('2d'); this.ov = $('overlay2d'); this.ovc = this.ov.getContext('2d');
    this.frame = 0; this.overlay = null; this.setup = {}; this.shown = null; this.streak = 0; this.streakT = 0;
    this.root.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (!el) return; audio.init(); audio.ui(); const fn = this['act_' + el.dataset.act]; if (fn) fn.call(this, el.dataset, el); });
    addEventListener('keydown', e => { if (this.overlay === 'map' && ['KeyM', 'Escape', 'Tab'].includes(e.code)) { e.preventDefault(); this.act_resume(); } });
    const rs = () => { const d = Math.min(devicePixelRatio, 2); this.ov.width = innerWidth * d; this.ov.height = innerHeight * d; this.ovd = d; }; rs(); addEventListener('resize', rs);
    for (const el of document.querySelectorAll('[data-ic]')) el.innerHTML = ic(el.dataset.ic);
  }
  get p() { return store.data.account; }
  get spend() { return store.spend(); }
  wallet() { const h = store.held(); return `<span class="chip">${ic('coin')}${this.p.coins}${h ? `<small>${h} held</small>` : ''}</span>`; }
  html(h) { this.root.innerHTML = h; }
  showHud(on) {
    this.hudEl.hidden = !on;
    if (on) { this.root.innerHTML = ''; this.overlay = null; for (const id of ['feed', 'toasts', 'pops', 'banner', 'killfx']) $(id).innerHTML = ''; const p = this.game.player; $('hudName').innerHTML = p ? `${ic(p.faction)}${esc(p.name)}` : ''; this.shown = null; this.topHtml = null; this.streak = 0; }
    else this.ovc.clearRect(0, 0, this.ov.width, this.ov.height);
  }

  // ---------- profile slots ----------
  showSlots() {
    const s = store.data.slots;
    this.html(`<div class="screen center">${card('compass', 'Open World', `<p class="muted">Pick a character to carry on with, or enlist a new one. Three save slots, kept on this device.</p><div class="slots">${s.map((p, i) => p
      ? `<div class="slot full" style="--sel:${FACTIONS[p.faction].css}"><img src="${pic(p.faction, p.cls)}" alt=""><span class="fac">${ic(p.faction)}${FACTIONS[p.faction].name}</span><b>${esc(p.name)}</b><span class="muted">${CLASSES[p.faction].find(c => c.id === p.cls).name}</span><span class="muted">${p.stats.kills} takedowns · ${p.stats.banked} earned</span>${owes(p) ? `<span class="due">Round in progress · hospital bill ${owes(p)} pending</span>` : ''}<span class="grow"></span><div class="row" style="width:100%"><button class="btn sm orange grow" data-act="slot" data-i="${i}">${ic('play')}Play</button><button class="btn sm ghost" data-act="del" data-i="${i}">${ic('trash')}</button></div></div>`
      : `<button class="slot" data-act="new" data-i="${i}">${ic('plus')}<b style="max-width:none">Empty slot</b><span class="muted">Enlist a new character</span></button>`).join('')}</div>`, 'wide', `<button class="btn sm dark" data-act="menu">${ic('back')}Back</button>`)}</div>`);
  }
  act_slot(d) { store.data.active = +d.i; store.save(); this.game.start(new OpenWorldMode({ profile: store.profile, wallet: this.p, save: () => store.save(), spendable: () => store.spend(store.profile) })); }
  act_del(d, el) { const fee = owes(store.data.slots[+d.i]); if (el.dataset.sure) { if (fee) { this.p.coins -= fee; audio.lose(); } store.data.slots[+d.i] = null; if (store.data.active === +d.i) store.data.active = -1; store.save(); this.showSlots(); } else { el.dataset.sure = 1; el.textContent = fee ? `Sure? Settles the ${fee} hospital bill` : 'Sure?'; el.classList.add('red'); el.classList.remove('ghost'); } }
  act_new(d) { this.setup = { kind: 'new', slot: +d.i, faction: 'penguins', cls: 'rifleman', name: '' }; this.showCreate(); }
  factionPick(sel) { return `<div class="pick">${PLAYABLE.map(f => `<button class="opt fac pic ${f === sel ? 'on' : ''}" style="--sel:${FACTIONS[f].css}" data-act="fac" data-f="${f}"><img src="${pic(f, CLASSES[f][0].id)}" alt=""><b>${ic(f)}${FACTIONS[f].name}</b>${FACTIONS[f].blurb}</button>`).join('')}</div>`; }
  classPick(f, sel) { return `<div class="pick roles">${CLASSES[f].map(c => `<button class="opt cls ${c.id === sel ? 'on' : ''}" style="--sel:${FACTIONS[f].css}" data-act="cls" data-c="${c.id}"><img src="${pic(f, c.id)}" alt=""><b>${c.name}</b>${c.desc}<em>${c.w.map(w => WEAPONS[w].name).join(' + ')} · ${c.strike || SPECIALS[c.special].name}</em></button>`).join('')}</div>`; }
  showCreate() {
    const s = this.setup, keep = $('nameIn') ? $('nameIn').value : s.name;
    this.html(`<div class="screen center">${card('user', 'Enlist', `<input id="nameIn" type="text" maxlength="14" placeholder="Callsign" value="${esc(keep)}"><h3>Faction</h3>${this.factionPick(s.faction)}<h3>Role</h3>${this.classPick(s.faction, s.cls)}<div class="row foot"><button class="btn ghost" data-act="slots">${ic('back')}Back</button><span class="grow"></span><button class="btn orange big" data-act="create">Enlist</button></div>`, 'wide')}</div>`);
  }
  act_slots() { this.showSlots(); }
  act_fac(d) { const s = this.setup; s.faction = d.f; s.cls = CLASSES[d.f][0].id; this.refreshSetup(); }
  act_cls(d) { this.setup.cls = d.c; this.refreshSetup(); }
  refreshSetup() { if (this.setup.kind === 'new') this.showCreate(); else this.showSetup(); }
  act_create() { const s = this.setup, name = ($('nameIn').value || '').trim() || 'Recruit' + Math.floor(Math.random() * 900 + 100); store.data.slots[s.slot] = { name, faction: s.faction, cls: s.cls, stats: { kills: 0, wins: 0, games: 0, banked: 0 }, pos: null }; this.act_slot({ i: s.slot }); }

  // ---------- main menu ----------
  showMenu() {
    const mode = (act, k, art, hero, icon, tag, tone, title, text) => `<button class="mode" data-act="${act}" ${k ? `data-k="${k}"` : ''} style="--tone:${tone}"><img class="hero" src="img/c-${hero}.webp" alt=""><span class="art" style="background-image:url(img/mode-${art}.webp)"><span class="tag">${ic(icon)}${tag}</span></span><span class="txt"><b>${title}</b><small>${text}</small></span></button>`;
    this.html(`<div class="screen"><div class="menu-head"><div><div class="logo">${ic('mark')}<div><span>Antarctic</span><b>Warfare</b></div></div><p class="tagline">Penguins, seals and orcas at war over the last continent. Pick a side and get your flippers cold.</p></div>
      <div class="row"><a class="btn sm dark" href="weapons-catalog/" target="_blank" rel="noopener">${ic('grid')}Weapons catalog${ic('external')}</a>${this.wallet()}</div></div>
      <div class="modes">
        ${mode('open', '', 'open', 'seals-navigator', 'compass', 'Free roam', 'var(--teal)', 'Open World', 'Roam all of Antarctica with a saved character. Take missions, jump patrols, wreck and steal, sell your catch.')}
        ${mode('setup', 'skirmish', 'skirmish', 'penguins-rifleman', 'skirmish', '8 v 8', 'var(--orange)', 'Skirmish', 'A quick battle against a random opponent at a random location. The winner doubles their stake.')}
        ${mode('setup', 'br', 'br', 'orcas-gunner', 'crown', `${BR_PLAYERS} animals`, '#8b6bff', 'Battle Royale', 'One shrinking blizzard. The top five get paid and the last one standing takes eight times the stake.')}
      </div>
      <div class="menu-foot"><button class="btn sm dark" data-act="codex">${ic('book')}Armoury</button><button class="btn sm dark" data-act="settings">${ic('gear')}Settings</button><button class="btn sm dark" data-act="info">${ic('info')}How it works</button>${this.spend < 25 ? `<button class="btn sm orange" data-act="relief">${ic('krill')}Claim krill relief +500</button>` : ''}<button class="btn sm dark" data-act="fs">${ic('expand')}Fullscreen</button></div></div>`);
  }
  act_relief() { if (this.spend < 25) { this.p.coins += 500; store.save(); audio.coin(); } this.showMenu(); }
  act_fs() { const d = document.documentElement; if (document.fullscreenElement) document.exitFullscreen(); else (d.requestFullscreen || d.webkitRequestFullscreen || (() => { })).call(d); }
  act_menu() { const m = this.game.mode; if (m && m.kind === 'open' && m.hud().locked) { this.act_resume(); this.toast("WARN:You can't leave in the middle of a fight."); return; } if (m) this.game.stop(); this.game.paused = false; this.showMenu(); }
  act_open() { this.showSlots(); }
  act_setup(d) { const p = this.p; this.setup = { kind: d.k, faction: p.faction, cls: p.cls, stake: Math.min(100, STAKES.filter(s => s <= this.spend).pop() || 25), lobby: 'all' }; this.showSetup(); }
  showSetup() {
    const s = this.setup, p = this.p, br = s.kind === 'br'; if ($('nameIn')) p.name = $('nameIn').value;
    this.html(`<div class="screen center">${card(br ? 'crown' : 'skirmish', br ? 'Battle Royale' : 'Skirmish', `<input id="nameIn" type="text" maxlength="14" placeholder="Callsign" value="${esc(p.name || '')}"><h3>Faction</h3>${this.factionPick(s.faction)}${br ? `<h3>Role</h3>${this.classPick(s.faction, s.cls)}` : `<p class="muted" style="margin-top:10px">You start as a random fighter and can take over any team-mate during the battle.</p>`}
      ${br ? `<h3>Lobby</h3><div class="tabs"><button class="opt ${s.lobby === 'all' ? 'on' : ''}" data-act="lobby" data-l="all"><b>All animals</b></button><button class="opt ${s.lobby === 'own' ? 'on' : ''}" data-act="lobby" data-l="own"><b>${FACTIONS[s.faction].name} only</b></button></div>` : ''}
      <h3>Stake</h3><div class="tabs">${STAKES.map(v => `<button class="opt ${v === s.stake ? 'on' : ''}" data-act="stake" data-v="${v}" ${v > this.spend ? 'disabled style="opacity:.4"' : ''}><b>${coin(v)}</b></button>`).join('')}</div>
      <p class="muted" style="margin-top:10px">${br ? `Payouts: 1st ${BR_TABLE[0][2]}× · 2nd ${BR_TABLE[1][2]}× · 3rd ${BR_TABLE[2][2]}× · 4th and 5th get their stake back.` : `Victory pays ${SKIRMISH_PAY}× your stake.`}</p>
      <div class="row foot"><button class="btn ghost" data-act="menu">${ic('back')}Back</button><span class="grow"></span><button class="btn orange big" data-act="deploy" ${s.stake > this.spend ? 'disabled' : ''}>Find match</button></div>`, 'wide', this.wallet())}</div>`);
  }
  act_lobby(d) { this.setup.lobby = d.l; this.showSetup(); }
  act_stake(d) { if (+d.v <= this.spend) { this.setup.stake = +d.v; this.showSetup(); } }
  act_deploy() {
    const s = this.setup, p = this.p; if (s.stake > this.spend) return;
    p.name = (($('nameIn') ? $('nameIn').value : p.name) || '').trim() || 'Recruit' + Math.floor(Math.random() * 900 + 100); p.faction = s.faction; if (s.kind === 'skirmish') s.cls = CLASSES[s.faction][Math.floor(Math.random() * CLASSES[s.faction].length)].id; else p.cls = s.cls;
    p.coins -= s.stake; p.stats.games++; store.save();
    const fate = rollFate(s.kind), n = s.kind === 'br' ? BR_PLAYERS - 1 : 15, g = this.game;
    this.html(`<div class="overlay">${card('signal', '<span class="pulse"></span><span id="mmT">Searching for players</span>', `<p class="muted">${s.kind === 'br' ? (s.lobby === 'own' ? FACTIONS[s.faction].name + ' only lobby' : 'All animals lobby') : 'Random opponent · random location'} · region: South Pole</p><ul id="mmL"><li class="me">${esc(p.name)}<span>${ic(s.faction)}</span></li></ul>`, 'mm')}</div>`);
    let i = 0; const idx0 = g.nameIdx;
    const step = () => { if (!$('mmL')) return; if (i < n) { const k = 1 + Math.floor(Math.random() * 3); for (let j = 0; j < k && i < n; j++, i++) { const li = document.createElement('li'); li.innerHTML = `${esc(g.botName())}<span>${ic('signal')}${Math.floor(18 + Math.random() * 60)} ms</span>`; $('mmL').appendChild(li); } setTimeout(step, 120 + Math.random() * 380); } else { $('mmT').textContent = 'Match found'; audio.coin(); g.nameIdx = idx0; setTimeout(() => { if ($('mmL')) g.start(new (s.kind === 'br' ? BRMode : SkirmishMode)({ faction: s.faction, cls: s.cls, stake: s.stake, lobby: s.lobby, fate, profile: { name: p.name } })); }, 900); } };
    setTimeout(step, 500);
  }
  result(o) {
    const p = this.p; this.game.input.setEnabled(false); p.coins += o.payout; if (o.win) p.stats.wins++; p.stats.kills += o.kills; store.save(); o.payout > 0 ? audio.win() : audio.lose();
    const good = o.payout >= o.stake;
    setTimeout(() => { this.overlay = 'result'; this.html(`<div class="overlay">${card(good ? 'trophy' : 'ko', 'After action', `<h1>${esc(o.title)}</h1><p class="muted">${esc(o.sub)}</p><div class="pay">${o.payout > 0 ? `${ic('coin')}+${o.payout}` : `Stake lost · ${o.stake}`}</div><div class="statline"><div><b>${o.kills}</b><span>Takedowns</span></div><div><b>${o.stake}</b><span>Stake</span></div><div><b>${p.coins}</b><span>Balance</span></div></div><div class="row foot" style="justify-content:center"><button class="btn ghost" data-act="menu">Main menu</button><button class="btn orange" data-act="again">${ic('reload')}Play again</button></div>`, `result ${good ? 'win' : 'lose'}`)}</div>`); }, 900);
  }
  act_again() { const k = this.game.mode.kind, s = this.setup; this.game.stop(); this.setup = { ...s, kind: k, stake: Math.min(s.stake, STAKES.filter(v => v <= this.spend).pop() || 25) }; this.showSetup(); }

  // ---------- in-game overlays ----------
  open(name, html, freeze) { this.overlay = name; this.game.input.setEnabled(false); if (freeze) this.game.paused = true; this.html(html); }
  act_resume() { this.overlay = null; this.game.paused = false; this.html(''); this.game.input.setEnabled(true); }
  pause() {
    if (this.overlay) { if (this.overlay !== 'result') this.act_resume(); return; } const m = this.game.mode, lock = m.kind === 'open' && m.hud().locked;
    this.open('pause', `<div class="overlay">${card('pause', 'Paused', `<p class="muted">${m.kind === 'open' ? 'Progress is saved automatically.' : 'The match is live. Leaving now forfeits your stake.'}</p><div class="gap"></div><div style="display:grid;gap:8px"><button class="btn orange block" data-act="resume">${ic('play')}Resume</button><button class="btn ghost block" data-act="settings">${ic('gear')}Settings</button><button class="btn ghost block" data-act="controls">${ic('info')}Controls</button><button class="btn red block" data-act="menu" ${lock ? 'disabled' : ''}>${m.kind === 'open' ? (lock ? "Can't leave: under attack" : 'Save and quit') : 'Forfeit and quit'}</button></div>`, 'slim')}</div>`, m.kind === 'open');
  }
  act_controls() {
    const rows = [['Move', '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>'], ['Sprint, on land and in water', '<kbd>Shift</kbd>'], ['Penguin belly-slide (hold, downhill) · seal water dash · orca tail whack', '<kbd>C</kbd> or <kbd>V</kbd>'], ['Aim and fire', 'Mouse · <kbd>LMB</kbd>'], ['Zoom or scope (hold)', '<kbd>RMB</kbd>'], ['Jump', '<kbd>Space</kbd>'], ['Dive and surface', 'Swim forward while looking down or up · <kbd>Space</kbd> rises · <kbd>Z</kbd> sinks'], ['Swap weapon', '<kbd>1</kbd><kbd>2</kbd> · wheel'], ['Reload', '<kbd>R</kbd>'], ['Special ability', '<kbd>Q</kbd>'], ['Interact, vehicles, mission boards', '<kbd>E</kbd>'], ['Take over a team-mate (Skirmish)', '<kbd>T</kbd>'], ['Map', '<kbd>M</kbd>'], ['Touch', 'Left stick moves, drag the right side to aim, push the stick far to sprint']];
    const padRows = [['Move · sprint', 'Left stick · click it'], ['Look', 'Right stick'], ['Fire · zoom or scope', '<kbd>RT</kbd> · <kbd>LT</kbd>'], ['Jump, hold to rise in water', '<kbd>A</kbd>'], ['Sink in water', 'D-pad down'], ['Slide · dash · tail whack', '<kbd>B</kbd> or <kbd>RB</kbd>'], ['Interact and reload', '<kbd>X</kbd>'], ['Swap weapon', '<kbd>Y</kbd>'], ['Special ability · siege gun', '<kbd>LB</kbd>'], ['Take over a team-mate (Skirmish)', 'D-pad up'], ['Pause · map', '<kbd>Start</kbd> · <kbd>Back</kbd>'], ['Menus', 'D-pad or left stick to move, <kbd>A</kbd> select, <kbd>B</kbd> back, right stick scrolls']];
    this.html(`<div class="overlay">${card('info', 'Controls', `<h3 style="margin-top:0">Keyboard and mouse</h3><table class="table">${rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table><h3>Controller</h3><table class="table">${padRows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table><div class="row foot"><span class="grow"></span><button class="btn" data-act="${this.game.mode ? 'resume' : 'menu'}">${ic('check')}OK</button></div>`)}</div>`);
  }
  get art() { return this._art || (this._art = buildMapArt(this.game.world)); }
  toggleMap() {
    if (this.overlay === 'map') return this.act_resume(); if (this.overlay) return;
    const g = this.game, m = g.mode;
    this.open('map', `<div class="mapview"><canvas id="bigmap"></canvas><div class="mapbar"><h2>${ic('map')}Antarctica</h2><button class="btn sm dark" data-act="mapzoom" data-d="1">${ic('plus')}</button><button class="btn sm dark" data-act="mapzoom" data-d="-1">&minus;</button><button class="btn sm dark" data-act="mapme">${ic('arrow')}Find me</button><button class="btn sm orange" data-act="resume">${ic('close')}Close</button></div>
      <div class="legend"><span class="you">${ic('arrow')}You</span>${Object.keys(FACTIONS).map(f => `<span><i style="background:${FACTIONS[f].css}"></i>${FACTIONS[f].name}</span>`).join('')}<span><i style="background:#ffd23a"></i>Objective</span></div><div class="maphint">Drag to pan · scroll to zoom</div></div>`, m.kind === 'open');
    const cv = $('bigmap'), c = cv.getContext('2d'), art = this.art, pp = g.player.pos, WW = NX * CELL, WH = NZ * CELL;
    const st = this.mapSt = { z: 1, x: pp.x, z0: 1, y: pp.z, t0: performance.now() };
    const size = () => { const d = Math.min(devicePixelRatio, 2); cv.width = cv.clientWidth * d; cv.height = cv.clientHeight * d; st.d = d; st.z0 = Math.min(cv.clientWidth / WW, cv.clientHeight / WH); }; size(); st.z = st.z0 * 2.6;
    const lim = () => { st.z = clamp(st.z, st.z0, st.z0 * 14); const hw = Math.min(WW / 2, cv.clientWidth / 2 / st.z), hh = Math.min(WH / 2, cv.clientHeight / 2 / st.z); st.x = clamp(st.x, X0 + hw, X0 + WW - hw); st.y = clamp(st.y, Z0 + hh, Z0 + WH - hh); };
    let drag = null; const pts = new Map();
    cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); drag = { x: e.clientX, y: e.clientY, pinch: 0 }; };
    cv.onpointermove = e => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { const [a, b] = [...pts.values()], dd = Math.hypot(a.x - b.x, a.y - b.y); if (drag.pinch) st.z *= dd / drag.pinch; drag.pinch = dd; }
      else if (drag) { st.x -= (e.clientX - drag.x) / st.z; st.y -= (e.clientY - drag.y) / st.z; drag.x = e.clientX; drag.y = e.clientY; } lim(); };
    cv.onpointerup = cv.onpointercancel = e => { pts.delete(e.pointerId); if (drag) drag.pinch = 0; const r = [...pts.values()][0]; if (r && drag) { drag.x = r.x; drag.y = r.y; } };
    cv.onwheel = e => { st.z *= e.deltaY < 0 ? 1.18 : 1 / 1.18; lim(); };
    const diamond = (x, y, r, fill, w = 2) => { c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.fillStyle = fill; c.fill(); c.lineWidth = w; c.strokeStyle = '#fff'; c.stroke(); };
    const draw = () => {
      if (this.overlay !== 'map' || !cv.isConnected) return; requestAnimationFrame(draw);
      if (cv.width !== Math.round(cv.clientWidth * st.d)) size(); lim();
      const d = st.d, W = cv.width, H = cv.height, z = st.z * d, X = x => (x - st.x) * z + W / 2, Y = y => (y - st.y) * z + H / 2, t = (performance.now() - st.t0) / 1000;
      c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#0e2e68'; c.fillRect(0, 0, W, H); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
      c.drawImage(art, X(X0), Y(Z0), WW * z, WH * z);
      const zn = m.hud().zone; if (zn) { c.strokeStyle = '#fff'; c.lineWidth = 2.5 * d; c.setLineDash([8 * d, 6 * d]); c.beginPath(); c.arc(X(zn.x), Y(zn.z), zn.r * z, 0, 6.3); c.stroke(); c.setLineDash([]); }
      const labels = st.z > st.z0 * 1.9; c.textAlign = 'center'; c.lineJoin = 'round';
      for (const l of g.world.locs) { const x = X(l.x), y = Y(l.z); if (x < -80 || y < -40 || x > W + 80 || y > H + 40) continue; diamond(x, y, (4 + l.size * 1.3) * d, FACTIONS[l.f].css, 1.6 * d);
        if (l.size > 1 || labels) { c.font = `${l.size > 1 ? 700 : 600} ${(l.size > 1 ? 13 : 11.5) * d}px ${FONT}`; c.lineWidth = 3.5 * d; c.strokeStyle = 'rgba(255,255,255,.92)'; c.strokeText(l.name, x, y - 11 * d); c.fillStyle = '#0d2a55'; c.fillText(l.name, x, y - 11 * d); } }
      for (const k of m.markers()) { const x = X(k.x), y = Y(k.z), pu = (t * 0.9) % 1; c.strokeStyle = k.col; c.globalAlpha = 1 - pu; c.lineWidth = 2 * d; c.beginPath(); c.arc(x, y, (8 + pu * 16) * d, 0, 6.3); c.stroke(); c.globalAlpha = 1; diamond(x, y, 8 * d, k.col, 2 * d); }
      // the player: pulsing rings, a heading arrow and a tag, always drawn last so nothing covers it
      const px = X(g.player.pos.x), py = Y(g.player.pos.z);
      for (let i = 0; i < 2; i++) { const pu = (t * 0.7 + i * 0.5) % 1; c.globalAlpha = (1 - pu) * 0.9; c.strokeStyle = '#ff7a1a'; c.lineWidth = 3 * d; c.beginPath(); c.arc(px, py, (10 + pu * 34) * d, 0, 6.3); c.stroke(); } c.globalAlpha = 1;
      c.save(); c.translate(px, py); c.rotate(-g.camYaw + Math.PI); c.beginPath(); c.moveTo(0, -13 * d); c.lineTo(9 * d, 10 * d); c.lineTo(0, 5 * d); c.lineTo(-9 * d, 10 * d); c.closePath(); c.fillStyle = '#ff7a1a'; c.fill(); c.lineWidth = 3 * d; c.strokeStyle = '#fff'; c.stroke(); c.restore();
      c.font = `800 ${13 * d}px ${FONT}`; const tw = c.measureText('YOU').width + 12 * d; c.fillStyle = '#ff7a1a'; c.fillRect(px - tw / 2, py - 36 * d, tw, 17 * d); c.fillStyle = '#fff'; c.fillText('YOU', px, py - 23 * d);
    };
    draw();
  }
  act_mapzoom(d) { const s = this.mapSt; if (s) s.z *= +d.d > 0 ? 1.5 : 1 / 1.5; }
  act_mapme() { const s = this.mapSt, p = this.game.player.pos; if (s) { s.x = p.x; s.y = p.z; s.z = Math.max(s.z, s.z0 * 3.5); } }
  openBoard(mode, loc) {
    const p = this.p, r = mode.round, fish = mode.profile.fish || 0;
    this.boardMode = mode; this.boardLoc = loc;
    this.open('board', `<div class="overlay">${card('board', `${esc(loc.name)} mission board`, `<p class="muted">${loc.kind} · ${FACTIONS[loc.f].name}</p>
      <div class="statline" style="justify-content:flex-start"><div><b>${coin(r.earned)}</b><span>Earned since last bill</span></div><div><b>${fish}</b><span>Fish carried</span></div></div>
      <p class="muted">Getting knocked out is usually free: the medics patch you up and send you back. Every so often a bill lands instead, and its size varies (${LIFE_TIERS[0]} to ${LIFE_TIERS[LIFE_TIERS.length - 1]} coins). Rewards are worth the same whatever bill is coming; a bigger bill simply means a longer run before it lands.</p>
      <h3>Ways to earn</h3><p class="muted">Take down hostiles, win battles, finish missions, wreck enemy vehicles, guns, supplies and landmarks, steal enemy vehicles and trade them in at one of your towns, and sell fish here.</p>
      <div class="row foot"><button class="btn ghost" data-act="resume">${ic('back')}Back to it</button><span class="grow"></span><button class="btn orange" data-act="sellfish" ${fish ? '' : 'disabled'}>${ic('fish')}Sell ${fish} fish</button></div>`, '', this.wallet())}</div>`, true);
  }
  act_sellfish() { this.boardMode.sellFish(); this.act_resume(); }
  act_codex(d) {
    const f = (d && d.f) || 'penguins';
    this.html(`<div class="overlay">${card('book', 'Armoury', `<div class="tabs">${Object.keys(FACTIONS).map(k => `<button class="opt ${k === f ? 'on' : ''}" style="--sel:${FACTIONS[k].css}" data-act="codex" data-f="${k}"><b>${ic(k)}${FACTIONS[k].name}</b></button>`).join('')}</div><p style="margin-top:12px"><b>${FACTIONS[f].tag}.</b> ${FACTIONS[f].blurb}</p>
      <div style="--sel:${FACTIONS[f].css}"><h3>Personnel</h3><dl>${CLASSES[f].map(c => `<div><dt>${c.name}</dt><dd>${c.desc || 'Non-playable faction unit.'}<i>${c.w.map(w => WEAPONS[w].name).join(', ')}</i></dd></div>`).join('')}</dl>
      ${CODEX.filter(c => c.f === f).map(c => `<h3>${c.cat}</h3><dl>${c.items.map(([n, t]) => `<div><dt>${n}</dt><dd>${t}</dd></div>`).join('')}</dl>`).join('')}</div>`, 'wide codex', `<button class="btn sm orange" data-act="menu">${ic('close')}Close</button>`)}</div>`);
  }
  act_settings() {
    const s = store.data.settings, back = this.game.mode ? 'resume' : 'menu';
    this.html(`<div class="overlay">${card('gear', 'Settings', `<h3 style="margin-top:0">Graphics · applies after reload</h3><div class="tabs">${['Low', 'Medium', 'High'].map((n, i) => `<button class="opt ${s.quality === i ? 'on' : ''}" data-act="q" data-v="${i}"><b>${n}</b></button>`).join('')}</div>
      <h3>Look sensitivity</h3><input type="range" min="0.3" max="2.5" step="0.05" value="${s.sens}" id="sSens"><h3>Volume</h3><input type="range" min="0" max="1" step="0.05" value="${s.volume}" id="sVol">
      <h3>Aim</h3><div class="tabs"><button class="opt ${s.invertY ? 'on' : ''}" data-act="inv"><b>Invert Y: ${s.invertY ? 'on' : 'off'}</b></button></div><div class="row foot"><span class="grow"></span><button class="btn" data-act="${back}">${ic('check')}Done</button></div>`)}</div>`);
    $('sSens').oninput = e => { s.sens = +e.target.value; this.game.input.sens = s.sens; store.save(); }; $('sVol').oninput = e => { s.volume = +e.target.value; audio.setVolume(s.volume); store.save(); };
  }
  act_q(d) { store.data.settings.quality = +d.v; store.save(); this.act_settings(); }
  act_inv() { const s = store.data.settings; s.invertY = !s.invertY; store.save(); this.act_settings(); }
  act_info() {
    this.html(`<div class="overlay">${card('info', 'How it works', `<p>Antarctic Warfare is an action game wrapped around a <b>game of chance</b>. Coins are play money with no cash value.</p><p>The result of every staked round is drawn at random <b>before</b> the round starts. Your play changes how the battle looks and feels, not who wins. Other "players" are simulated.</p>
      <table class="table"><tr><td>Skirmish: chance of victory</td><td>${(SKIRMISH_WIN * 100).toFixed(1)}% · pays ${SKIRMISH_PAY}×</td></tr>${BR_TABLE.map(([p, pr, m]) => `<tr><td>Battle Royale: finish #${p}</td><td>${(pr * 100).toFixed(0)}% · pays ${m}×</td></tr>`).join('')}<tr><td>Open World: each round</td><td>A hospital bill of ${LIFE_TIERS.join(', ')} coins is drawn at random (never more than you can cover), along with the total you can earn before it lands: ${LIFE_TABLE.map(([m, pr]) => `${m}× the bill (${Math.round(pr * 100)}%)`).join(', ')}. About 95% return. Rewards are fixed amounts that do not depend on the bill, so a larger bill means a longer round. Getting knocked out before that total is reached costs nothing. The reward that reaches it brings an attack you cannot survive, and that knockout carries the bill; you cannot leave once it begins. Once a round has earned anything its bill is owed: it is held back from your spendable balance, and deleting the character settles it.</td></tr></table>
      <div class="row foot"><span class="grow"></span><button class="btn" data-act="menu">${ic('check')}Got it</button></div>`)}</div>`);
  }

  // the label for an action on whatever the player is holding: keyboard or controller
  key(a) { const pad = this.game.input.padActive; return (pad ? { use: 'X', special: 'LB', act: 'B', switch: 'D-pad up' } : { use: 'E', special: 'Q', act: 'C', switch: 'T' })[a]; }

  // ---------- HUD: messages, pop-ups ----------
  toast(t) {
    let tone = '', icon = 'info'; const m = /^(WARN|BATTLE):/.exec(t); if (m) { t = t.slice(m[0].length); tone = m[1] === 'WARN' ? 'warn' : 'battle'; icon = m[1] === 'WARN' ? 'warn' : 'skirmish'; }
    const el = document.createElement('div'); el.className = tone; el.innerHTML = ic(icon) + esc(t); const box = $('toasts'); box.appendChild(el); while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => el.classList.add('out'), 4000); setTimeout(() => el.remove(), 4350);
  }
  // a small card beside the crosshair; a second call with the same key inside a moment adds to the first
  pop(o) {
    const box = $('pops'), now = performance.now(), old = o.key && this.lastPop && this.lastPop.key === o.key && now - this.lastPop.t < 600 && this.lastPop.el.isConnected ? this.lastPop.el : null;
    if (old) { if (o.amt) old.insertAdjacentHTML('beforeend', `<span class="a">${ic('coin')}+${o.amt}</span>`); return; }
    const el = document.createElement('div'); el.className = 'pop'; if (o.tone) el.style.setProperty('--tone', o.tone);
    el.innerHTML = `${ic(o.icon || 'star')}<span><div class="t">${esc(o.title)}</div>${o.sub ? `<div class="s">${esc(o.sub)}</div>` : ''}</span>${o.amt ? `<span class="a">${ic('coin')}+${o.amt}</span>` : ''}`;
    box.appendChild(el); while (box.children.length > 4) box.firstChild.remove(); this.lastPop = { key: o.key, t: now, el };
    setTimeout(() => el.classList.add('out'), 2600); setTimeout(() => el.remove(), 2950);
  }
  banner(o) {
    const box = $('banner'), el = document.createElement('div'); el.className = 'banner'; if (o.tone) el.style.setProperty('--tone', o.tone);
    el.innerHTML = `<div class="bar"></div><div class="k">${ic(o.icon || 'star')}${esc(o.k || '')}</div><div class="t">${esc(o.title)}</div>${o.sub ? `<div class="s">${esc(o.sub)}</div>` : ''}${o.amt ? `<div class="a">${ic('coin')}+${o.amt}</div>` : ''}<div class="bar"></div>`;
    box.innerHTML = ''; box.appendChild(el); setTimeout(() => el.remove(), 3400);
  }
  reward(amt, label) { for (const [re, fn] of REWARDS) if (re.test(label)) { const o = fn(label); o.amt = amt; return o.kind === 'banner' ? this.banner(o) : this.pop(o); } this.pop({ icon: 'coin', title: label, amt, tone: 'var(--gold)' }); }
  killFx() { const k = $('killfx'); k.innerHTML = '<i></i>' + [0, 60, 120, 180, 240, 300].map(r => `<b style="--r:${r + 30}deg"></b>`).join(''); clearTimeout(this.kfT); this.kfT = setTimeout(() => { k.innerHTML = ''; }, 520); }
  feed(k, v, how) {
    const g = this.game, p = g.player, cls = c => c === p ? 'me' : p && !g.hostile(p, c) ? 'a' : 'e', el = document.createElement('div');
    el.innerHTML = how === 'storm' || !k ? `${ic('snow')}<span class="${cls(v)}">${esc(v.name)}</span> lost to the blizzard` : `<span class="${cls(k)}">${esc(k.name)}</span>${ic(how === 'roadkill' ? 'sled' : how === 'blast' ? 'blast' : how === 'whack' ? 'orcas' : 'scope')}<span class="${cls(v)}">${esc(v.name)}</span>`;
    if (k === p || v === p) el.className = 'mine';
    const box = $('feed'); box.appendChild(el); while (box.children.length > 5) box.firstChild.remove(); setTimeout(() => el.remove(), 6000);
    if (k === p && v !== p && p) { const now = g.time; this.streak = now - this.streakT < 7 ? this.streak + 1 : 0; this.streakT = now; this.killFx(); this.pop({ icon: 'ko', title: STREAK[Math.min(this.streak, STREAK.length - 1)], sub: v.name, key: 'kill:' + v.name, tone: this.streak ? 'var(--gold)' : null }); }
  }
  hurt() { const v = $('vignette'); v.style.transition = 'none'; v.style.opacity = 0.75; requestAnimationFrame(() => { v.style.transition = 'opacity .6s'; v.style.opacity = 0; }); }
  hitmarker(kill) { const c = $('crosshair'); c.classList.remove('hit', 'kill'); void c.offsetWidth; c.classList.add(kill ? 'kill' : 'hit'); clearTimeout(this.hmT); this.hmT = setTimeout(() => c.classList.remove('hit', 'kill'), kill ? 220 : 120); }

  // ---------- HUD: per-frame ----------
  update() {
    const g = this.game, p = g.player, m = g.mode; if (!p || !m) return; this.frame++;
    const info = m.hud(), slot = p.weapons[p.cur];
    if (this.frame % 4 === 0) {
      const hp = Math.ceil(Math.max(0, p.hp)), hf = $('hpFill'); hf.style.width = clamp(p.hp / p.maxHp * 100, 0, 100) + '%'; hf.classList.toggle('low', p.hp < p.maxHp * 0.35);
      if (this.hpShown !== hp) { this.hpShown = hp; $('hpText').innerHTML = `${ic('heart')}${hp}<small>/ ${p.maxHp}</small>`; }
      $('wName').textContent = p.vehicle ? VEHICLES[p.vehicle.type].name : slot.def.name;
      const shp = p.vehicle && VEHICLES[p.vehicle.type].ship, am = shp ? `<small>siege gun ${p.vehicle.cd3 > 0 ? Math.ceil(p.vehicle.cd3) + ' s' : 'ready'}</small>` : p.vehicle ? '' : p.reload > 0 ? '<small>reloading</small>' : slot.def.type === 'melee' ? '<small>melee</small>' : `${slot.ammo}<small>/ ${slot.def.mag}</small>`; if (this.amShown !== am) { this.amShown = am; $('wAmmo').innerHTML = am; } $('wAmmo').classList.toggle('low', !p.vehicle && slot.def.type !== 'melee' && slot.ammo <= slot.def.mag * 0.25);
      const sp = SPECIALS[p.cls.special], kind = p.model.kind, ab = kind === 'orca' ? 'blast' : kind === 'seal' ? 'wind' : 'dash';
      if (this.spShown !== sp.icon + ab) { this.spShown = sp.icon + ab; $('spIcon').innerHTML = ic(sp.icon); $('abIcon').innerHTML = ic(ab); $('btnSpecial').innerHTML = ic(sp.icon); $('btnAct').innerHTML = ic(ab); }
      $('spFill').style.height = clamp(p.specialCd / sp.cd * 100, 0, 100) + '%'; $('special').classList.toggle('ready', p.specialCd <= 0); $('btnSpecial').style.opacity = p.specialCd > 0 ? 0.4 : 1;
      const ac = Math.max(0, p.actCd || 0); $('abFill').style.height = clamp(ac / 3 * 100, 0, 100) + '%'; $('ability').classList.toggle('ready', ac <= 0 && kind !== 'biped');
      if (this.topHtml !== info.top) $('topbar').innerHTML = this.topHtml = info.top;
      const ob = info.objective || ''; if (this.obShown !== ob) { this.obShown = ob; const w = ob.startsWith('WARN:'), el = $('objective'); el.classList.toggle('warn', w); el.innerHTML = (w ? ic('warn') : '') + esc(w ? ob.slice(5) : ob); }
      const dm = $('deadmsg'); dm.hidden = !info.dead; if (info.dead && this.dmShown !== info.dead) { this.dmShown = info.dead; const parts = info.dead.split(' · '); dm.innerHTML = `<b>${esc(parts[0])}</b><span>${esc(parts.slice(1).join(' · '))}</span>`; }
      const q2 = shp ? (p.vehicle.cd3 > 0 ? null : 'Fire the siege gun') : info.prompt2, p2 = $('prompt2'); p2.hidden = !q2; if (q2) p2.innerHTML = `<kbd>${this.key('special')}</kbd>${esc(q2)}`;
      let bh = ''; if (p.buff) for (const k in p.buff) { const left = p.buff[k] - g.time; if (left > 0) bh += `<div class="buff" style="--tone:${ITEMS[k].css}">${ic(ITEMS[k].icon)}<i style="width:${clamp(left / ITEMS[k].t * 100, 0, 100)}%"></i></div>`; } if (this.bfShown !== bh) { this.bfShown = bh; $('buffs').innerHTML = bh; }
      const pr = $('prompt'); pr.hidden = !info.prompt; if (info.prompt) pr.innerHTML = `<kbd>${this.key('use')}</kbd>${esc(info.prompt)}`; $('btnUse').style.visibility = info.prompt ? 'visible' : 'hidden'; if (info.prompt) $('btnUse').textContent = info.prompt.split(' ')[0].toUpperCase();
      const sw = $('switch'), st = info.switchTo; sw.hidden = !st; if (st) { const lab = `${st.cls.name} · ${Math.round(st.pos.distanceTo(p.pos))} m`; if (this.swShown !== lab) { this.swShown = lab; sw.innerHTML = `<kbd>${this.key('switch')}</kbd>${ic('swap')}<span>Take over <b>${esc(lab)}</b></span>`; } }
      const dp = $('depth'), dv = p.under && p.alive ? (Math.max(0, -0.42 - p.pos.y)).toFixed(1) : null; dp.hidden = dv == null; if (dv != null && this.dpShown !== dv) { this.dpShown = dv; dp.innerHTML = `<small>Depth</small>${dv}<small>m</small>`; }
      this.coins(); $('crosshair').classList.toggle('foe', !!g.aimEnemy); $('crosshair').style.visibility = p.alive ? 'visible' : 'hidden';
    }
    if (this.frame % 2 === 0) this.drawMini(info);
    this.drawPlates();
  }
  // the balance rolls toward its new value, flashes, and throws off the difference
  coins() {
    const el = $('coinsHud'), now = this.p.coins;
    if (this.shown == null) { this.shown = this.target = now; el.innerHTML = `${ic('coin')}<span>${now}</span>`; return; }
    if (now !== this.target) { const d = now - this.target; this.target = now; el.classList.remove('gain', 'loss'); void el.offsetWidth; el.classList.add(d > 0 ? 'gain' : 'loss'); const fl = document.createElement('em'); fl.textContent = (d > 0 ? '+' : '−') + Math.abs(d); if (d < 0) fl.className = 'neg'; el.appendChild(fl); setTimeout(() => fl.remove(), 1300); }
    if (this.shown !== this.target) { const d = this.target - this.shown; this.shown = Math.abs(d) < 2 ? this.target : Math.round(this.shown + d * 0.35); el.querySelector('span').textContent = this.shown; }
  }
  drawMini(info) {
    const g = this.game, p = g.player, c = this.mini, N = c.canvas.width, h = N / 2, k = N / 168, R = 170, S = h / R, a = MAP_S / CELL;
    c.fillStyle = '#0e2e68'; c.fillRect(0, 0, N, N); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.drawImage(this.art, (p.pos.x - X0 - R) * a, (p.pos.z - Z0 - R) * a, R * 2 * a, R * 2 * a, 0, 0, N, N);
    const X = x => h + (x - p.pos.x) * S, Z = z => h + (z - p.pos.z) * S;
    const diamond = (x, y, r, fill, stroke, w) => { c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.fillStyle = fill; c.fill(); c.lineWidth = w; c.strokeStyle = stroke; c.stroke(); };
    c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 1 * k; c.beginPath(); c.arc(h, h, 85 * S, 0, 6.3); c.stroke();
    for (const l of g.world.locs) { const x = X(l.x), z = Z(l.z); if (x < -10 || x > N + 10 || z < -10 || z > N + 10) continue; diamond(x, z, (3.5 + l.size * 0.8) * k, FACTIONS[l.f].css, '#fff', 1.4 * k); }
    if (info.zone) { c.strokeStyle = '#fff'; c.lineWidth = 2.5 * k; c.beginPath(); c.arc(X(info.zone.x), Z(info.zone.z), info.zone.r * S, 0, 6.3); c.stroke(); }
    for (const sh of g.shards) { const dx = sh.x - p.pos.x, dz = sh.z - p.pos.z; if (dx * dx + dz * dz > R * R) continue; diamond(X(sh.x), Z(sh.z), 3.2 * k, '#7fe9ff', '#0d2a55', 1.3 * k); }
    for (const v of g.vehicles) { if (v.driver || v.dead) continue; const dx = v.pos.x - p.pos.x, dz = v.pos.z - p.pos.z; if (dx * dx + dz * dz > 110 * 110) continue; c.strokeStyle = 'rgba(13,42,85,.85)'; c.lineWidth = 1.3 * k; c.strokeRect(X(v.pos.x) - 2 * k, Z(v.pos.z) - 2 * k, 4 * k, 4 * k); }
    for (const o of g.chars) { if (!o.alive || o === p) continue; const d = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z); if (d > R) continue; const hs = g.hostile(p, o); if (hs && d > 70 && g.time - o.lastShot > 2) continue; c.beginPath(); c.arc(X(o.pos.x), Z(o.pos.z), (hs ? 3 : 2.3) * k, 0, 6.3); c.fillStyle = hs ? '#ff3b4e' : '#2f8ff0'; c.fill(); c.lineWidth = 1.2 * k; c.strokeStyle = hs ? '#fff' : 'rgba(255,255,255,.75)'; c.stroke(); }
    for (const mk of g.mode.markers()) { let dx = (mk.x - p.pos.x) * S, dz = (mk.z - p.pos.z) * S; const d = Math.hypot(dx, dz), e = h - 12 * k; if (d > e) { dx *= e / d; dz *= e / d; } diamond(h + dx, h + dz, 6 * k, mk.col, '#071a35', 2 * k); }
    // the player: a view cone and a bright arrow that nothing else on the map looks like
    c.save(); c.translate(h, h); c.rotate(-g.camYaw + Math.PI);
    const gr = c.createRadialGradient(0, 0, 0, 0, 0, 62 * k); gr.addColorStop(0, 'rgba(255,255,255,.42)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 62 * k, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(0, -10 * k); c.lineTo(7 * k, 8 * k); c.lineTo(0, 4 * k); c.lineTo(-7 * k, 8 * k); c.closePath(); c.fillStyle = '#ff7a1a'; c.fill(); c.lineWidth = 2.4 * k; c.strokeStyle = '#fff'; c.lineJoin = 'round'; c.stroke(); c.restore();
  }
  drawPlates() {
    const g = this.game, p = g.player, c = this.ovc, d = this.ovd, W = this.ov.width, H = this.ov.height; c.clearRect(0, 0, W, H); if (this.overlay && this.overlay !== 'result') return;
    c.font = `700 ${12.5 * d}px ${FONT}`; c.textAlign = 'center';
    for (const o of g.chars) {
      if (!o.alive || o === p) continue; const dist = o.pos.distanceTo(p.pos), h = g.hostile(p, o);
      if (dist > (h ? 55 : 90) && o !== g.aimEnemy && !(h && g.time - o.lastHit < 3 && o.lastAttacker === p)) continue;
      _v.set(o.pos.x, o.pos.y + o.h + 0.45, o.pos.z).project(g.camera); if (_v.z > 1 || Math.abs(_v.x) > 1.05 || Math.abs(_v.y) > 1.05) continue;
      const x = (_v.x * 0.5 + 0.5) * W, y = (-_v.y * 0.5 + 0.5) * H, a = clamp(1.3 - dist / 90, 0.35, 1);
      c.globalAlpha = a; c.lineWidth = 3 * d; c.strokeStyle = 'rgba(7,26,53,.85)'; c.strokeText(o.name, x, y); c.fillStyle = h ? '#ff9aa3' : '#a8dcff'; c.fillText(o.name, x, y);
      if (o.hp < o.maxHp) { const w = 42 * d; c.fillStyle = 'rgba(7,26,53,.75)'; c.fillRect(x - w / 2, y + 4 * d, w, 4 * d); c.fillStyle = h ? '#ff4d5e' : '#33d17a'; c.fillRect(x - w / 2, y + 4 * d, w * clamp(o.hp / o.maxHp, 0, 1), 4 * d); }
    }
    c.globalAlpha = 1;
  }
}

# Antarctic Warfare

A whimsical 3D third-person shooter about warring factions of Antarctic animals, playable on desktop and mobile as an installable PWA.

No build step: it is a static site (vanilla ES modules + a vendored copy of three.js). All art is generated procedurally at load time.

**Play it:** https://arifialkov.github.io/antarctic-warfare/

## Run locally

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`. To install as an app, host it over HTTPS (any static host, e.g. GitHub Pages) and use "Add to Home Screen" / "Install".

## Layout

| File | What it does |
| --- | --- |
| `js/data.js` | Factions, classes, weapons, map locations, Armoury (codex) text, bot names |
| `js/world.js` | Antarctica terrain from the planning-map outline: ice shelves, mountains, glaciers, rifts, crevasse fields, lakes, craters, pack ice, roads, ocean, sky, collision |
| `js/towns.js` | Settlements: faction architecture, landmarks, street furniture, harbours, perimeter walls |
| `js/scatter.js` | Wilderness dressing (wrecks, camps, huts, icebergs, road furniture), baked per map sector |
| `js/destruct.js` | Impact effects: bullet holes, dents, debris, breakable props, vehicle hits, Ferris wheel set-piece |
| `js/kit.js` | Bakes many primitives into single vertex-coloured meshes |
| `js/animals.js` | Skinned animal models: lofted bodies on skeletons, blended procedural animation, weapon-grip IK |
| `js/models.js` | Weapons and drivable vehicles with moving parts |
| `js/hardware.js` | Hull and turret shapes for the remaining vehicles and boats |
| `weapons-catalog/` | Stand-alone catalog page: every archetype, weapon, vehicle and special with rendered images and stats |
| `js/game.js` | Renderer, characters, combat, bot AI, vehicles, camera |
| `js/modes.js` | Open World, Skirmish, Battle Royale and the outcome ("fate") system |
| `js/ui.js` | Menus, HUD, minimap, save slots (localStorage) |
| `js/input.js`, `js/audio.js` | Keyboard/mouse/touch input, synthesised sound |
| `sw.js`, `manifest.json` | PWA shell. Bump `VERSION` in `sw.js` on each release |

## How outcomes work

Every staked round has its result drawn before play starts by `rollFate()` in `js/modes.js`. The mode "directors" then steer the simulated battle so the visible result lands on the drawn one:

- **Skirmish**: win/lose is drawn (47.5% win, pays 2x). Bot accuracy/damage, reinforcements and fire missions keep the ticket race on a scripted curve.
- **Battle Royale**: final placement is drawn from a pay table. Eliminations run on a schedule; when the lobby reaches the drawn placement, hunters finish the player.
- **Open World round**: play is a sequence of rounds. Each draws a hospital bill at random from the tiers the player can cover (the stake) and the total that can be earned before it lands (`LIFE_TABLE`, ~95% return). Rewards are fixed coin amounts, identical in every round, so they give no hint of the bill; earnings are paid as they happen and never exceed that total. Dying before it is reached is free and the round continues; the reward that reaches it summons an unsurvivable attack, and that death carries the bill. The round is saved in the slot, so closing the game mid-attack still settles the bill on return. Once a round has earned anything its bill is held back from the spendable balance, and deleting the slot settles it, so abandoning rounds early cannot beat the return rate.

Opponents and teammates are bots. Odds and pay tables are constants at the top of `js/modes.js` and are shown to players under "How it works" in the menu. Coins are play money stored in the browser.

## Fights on the water

Any battle with orcas in it is built round objectives that sit in the canals, so the shore factions have to swim for them:

- **Canal locks** (Skirmish): three locks at canal junctions, picked at random for each battle. Holding more of them drains enemy reinforcements.
- **Sonar buoys** (Skirmish and Open World): buoys anchored in the water bleed the shore side until someone swims alongside for four seconds to scuttle them. Scuttled buoys are replaced somewhere else.
- **Supply barge** (Skirmish): a barge drifts through the canals toward the dock of whichever side has more fighters alongside it.

Orca bots find their way through the canals (`WaterNav` in `js/world.js`) and each keeps its own bearing on a target, so a pod surrounds an island instead of bunching at one bank. Penguins and seals swim fast and take 30% less damage while swimming.

## Interface

The interface has its own look: stencilled display type (Big Shoulders Stencil), Barlow Semi Condensed for text, panels with cut corners, and a hand-drawn icon set in `js/icons.js` (no emoji anywhere). Fonts are vendored in `fonts/` under the SIL Open Font License. Class portraits and mode artwork in `img/` are rendered from the game's own models and scenes. The minimap and full map are drawn from a chart built once at start-up (`js/mapart.js`).

## Caches, crews and the Leviathan

- **Ice caches**: power-ups frozen into ice crystals (Overcharge, Frost plating, Krill ration, Jet flippers, Quick thaw and, in Open World, a Frozen stash). Break the ice with enough damage and walk over what was inside. See `ITEMS` in `js/game.js`.
- **Gun crews**: anyone manning the mortar, cannon or howitzer in person stands at the breech and works it; orcas still fire by remote link.
- **Leviathan**: the battleship at Blackfin Harbour can be boarded in Open World. It needs deep water, trains its turrets slowly, and carries a main battery, secondary guns and a siege gun that flattens buildings. See `shipGuns` in `js/game.js`.
- Particles are soft sprites (`initParticles` in `js/game.js`): snow puffs, spray, bubbles, smoke, and flat ripples on the water.

## Building

There is nothing to compile. `./build.sh` copies the files the game needs into `build/`, which can be uploaded to any static host as it is.

## Controllers

Any standard controller works (Bluetooth or wired); see `js/gamepad.js` and the in-game Controls screen for the layout. Menus can be driven entirely from the controller.

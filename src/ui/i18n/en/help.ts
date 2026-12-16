// п55.6а (Т.531, ADR-0301 п. 4, 8–9): «Як грати» (рамка, «Основи», «Бій», «Розвиток») і схеми англійською — за глосарієм
// `docs/design/glossary-en.md` (кнопки, протоколи й звання — у “…”, панелі й приміщення — без лапок, як в інших словниках;
// клавіші — як є). Розмітка й параметри — ті самі, що в `uk/help.ts`.

import type { Dict } from '../../i18n';
import type { HELP_UK } from '../uk/help';

export const HELP_EN: Dict<typeof HELP_UK> = {
  'help.q': '“{s}”',
  'help.and': ' and ',
  'help.title': 'How to Play',
  'help.tab.basics': 'Basics',
  'help.tab.battle': 'Battle',
  'help.tab.growth': 'Growth',
  'help.tab.city': 'City',
  'help.tab.story': 'Story',
  'help.tab.decisions': 'Decisions',
  'help.tab.foes': 'Foes & Gear',
  'help.version': 'Version {v}',
  'help.play': 'Play',
  // Basics
  'help.h.legend': 'Legend',
  'help.node': '<b>Rubizh node</b> — your HQ: the squad and the first interceptor are based here.',
  'help.grid': '<b>Sensor grid</b> (turquoise dashed frame around the node and hangars) — Rift probes are seen only inside it.',
  'help.probes':
    '<b>Probes</b> — “scout” and “harvester”. <b>Interception</b>: pick the distance each round, retreat is possible. <b>Mission</b>: a trophy per enemy killed in a won mission (protocols need them); defeat — wounds; experience gives ranks, from “Fighter” — a role with a once-per-battle action (R).',
  'help.evac':
    '<b>Evacuation</b> — “Evacuate” tile or V, {ap} AP, only from a blue landing cell. Evacuate everyone left on the field and there is no mission bonus; the game asks before the last fighter.',
  'help.h.goal': 'Campaign goal',
  'help.threat':
    '<b>Threat</b>: +{day} per day, +{left} for a detected probe that left without a fight (+{leftHidden} if undetected), −{won} for a won mission, ±{story} from a story card. An assault with nobody combat-ready is lost without a fight; bankruptcy (nobody combat-ready and no credits to recruit) is a defeat too.',
  'help.credits':
    'Credits: subsidy up to {allowance}/day · mission bonus {scout} (scout) / {harvester} (harvester) · recruiting an operative {hire} (★ {south} — {hireStar}) · interceptor repair {repair} · interceptor {interceptor} (★ {west} — {interceptorStar}).',
  'help.score': 'Score: {probe} per probe · {mission} per mission · {veteran} per survivor · {money} per credit.',
  'help.h.time': 'Time and start',
  'help.time':
    'Time: <b>T</b> — “+1 tick (30 min)”, <b>space</b> — “To Event”, <b>D</b> — “+1 Day”; probes are found only while time runs. “To Event” stops at the first event, “+1 Day” — at a probe, an assault or an incident.',
  'help.next': '<b>“Next step”</b> (N) suggests what to do next.',
  'help.geoTabs': 'On touch screens up to 1100 px (phone, iPad in portrait) the geoscape is split into tabs at the bottom.',
  'help.tutorial': '<b>Tutorial</b> — hints on the first events of a game; turn it off in Settings.',
  'help.scenarios':
    '<b>“Scenarios”</b> (the version line on the start screen) — {n} late-game milestones played by the bot; your saves stay unchanged.',
  'help.h.science': 'Science and gear',
  'help.technomancers':
    '<b>Technomancers</b> research protocols: from 1 flow point and {salary} cr. per day each; up to {slots} protocols at once.',
  'help.forge':
    '<b>The Forge</b>: a protocol unlocks an item or a weapon — order it made (“Breaching Charge” also takes a hound trophy); up to {max} interceptors are built there too.',
  'help.issue':
    '<b>Issuing</b>: weapons and items — in the window before the sortie, the gun module — on the interceptor card; gel, grenades and charges are used up in battle.',
  // Battle
  'help.h.controls': 'Controls',
  'help.mouse':
    '<b>Mouse</b>: click a fighter or their squad card — select (Q — next); click a cell — path and AP cost, again — move; click a demon — shot menu; “Auto” — auto-battle (with “Hold Position” — on overwatch), “Stop” — manual; wheel or trackpad pinch — zoom to ×{zoom}.',
  'help.keys': 'Keys',
  'help.key.snap': 'snap',
  'help.key.aimed': 'aimed',
  'help.key.auto': 'burst',
  'help.key.ow': 'overwatch',
  'help.key.medkit': 'gel',
  'help.key.grenade': 'grenade',
  'help.key.stim': 'stimulant',
  'help.key.shell': 'shell / jet',
  'help.key.smoke': 'smoke bomb',
  'help.key.jammer': 'jammer',
  'help.key.dash': 'role action',
  'help.key.position': '“Hold Position”',
  'help.key.evac': 'evacuation',
  'help.key.charge': 'charge',
  'help.key.end': 'end turn',
  'help.key.cancel': 'cancel',
  'help.touch':
    '<b>Touch</b>: the same with taps (tap — preview, tap again — action); spread two fingers or double-tap outside the move zone — zoom up to ×{zoom}, drag to pan, “Whole Field” — back; unzoomed, a finger on the field scrolls the page.',
  'help.h.turn': 'Turn and fire',
  'help.overwatch':
    '<b>Overwatch</b> (O): during the demons’ turn the fighter fires once (accuracy {acc}) at a demon that moves within range on the line of fire.',
  'help.weapons':
    '<b>Weapons</b> (damage / range): {list}; {shotgun} — snap only, {sniper} — aimed, {mg} — a burst of {shots} rounds; grenade — up to {grenade} cells; distance within range does not affect the chance.',
  'help.vision': '<b>Vision</b> — {n} cells; a visible living unit blocks sight and fire behind it.',
  'help.h.cover': 'Cover',
  'help.low': '<b>Low</b> (crates, barriers, debris): impassable, blocks no sight or fire. Grenades and claws ignore cover.',
  'help.shield':
    '<b>Cover icon</b> instead of the move circle — the cell’s weakest cover from visible demons; the enemy menu shows the target’s cover.',
  'help.h.world': 'Enemy and map',
  'help.ai':
    '<b>AI</b> dodges your overwatch (waits ≤ {wait} turns), flanks (easy and normal — from cover or afar), retreats once at ≤ {hp}% HP; above an enemy — an <b>eye</b> (overwatch) or an <b>arrow</b> (retreat).',
  'help.reinforce':
    '<b>⚑ Reinforcements</b> in probe missions from threat {threat} ({threat2}+ — two): a rift at the edge after demon turn {after}. ≈ Every third probe landing — an <b>ambush</b>.',
  'help.h.foes': 'Enemies and outcome',
  'help.enemies':
    '<b>Enemies</b> — with a name (“{example}”) and a painted bust in the enemy menu: demon; from threat {hound} hound (claws at point-blank), from {golem} golem (armor {armor}), from {eye} eye (beam up to {beam}).',
  'help.victory':
    '<b>Victory</b> — all enemies destroyed (in the Rift Anchor — the anchor), in the Civilian Rescue — half of the civilians evacuated; trophies, plus a bonus for a probe or incident mission.',
  'help.wiped':
    '<b>Squad out</b> (no living fighters on the field and none evacuated) — a defeat, even if the civilians are already rescued.',
  'help.h.maps': 'District maps',
  'help.maps':
    '<b>Industrial Zone</b>: a barrel (shot 1–3 or grenade) explodes like a grenade. <b>Slums</b>: vision {dark}, a lantern — 3 × 3. <b>Spires</b>: balcony +{vision} vision, +{accuracy}% accuracy.',
  // Growth
  'help.h.squad': 'Squad',
  'help.path':
    '<b>Fighter’s path</b>: {ranks}. From “Fighter” — a role, from “Sergeant” — one of two role specializations, from “Veteran” — one of two skills; you choose in the window after a mission, the path bar is on the roster card.',
  'help.squadSize':
    '<b>Squad size</b>: {base} fighters, protocols {projects} — up to {max}; with the {extra} fighter — one more enemy in battle.',
  'help.h.rift': 'The Rift',
  'help.broods':
    '<b>Broods</b>: {ash} +{damage} damage, {rust} +{armor} armor, {shadow} — hit chance on it {evade} (demons — aura only); brood by landing district, one in an assault, all three at the Gate and the Heart.',
  'help.champions':
    '<b>Champions</b>: from threat {threat}, {pct} of probe, incident, seal and Heart missions (not assaults or the Gate) have a named enemy crowned ♛: HP {hp}, brood trait {brood} (“Shadow” hit chance on it {shadow}); killing it gives a “{trophy}” trophy for “{elixir}”.',
  'help.h.lab': 'Lab',
  'help.specs':
    '<b>Technomancers</b>: a researcher — flow points by level, an alchemist — brews in the Alchemy Room, a mechanic — Forge −{cut} time per level (the best mechanic counts). Levels {levels} — after {after} protocols on staff.',
  'help.brew':
    '<b>Brewing</b> (Alchemy Room): {stimIcon}“Stimulant” (+{ap} AP for 0 AP, key S; “Auto” uses it by itself), {shieldIcon}“Shield” (absorbs the first hit; alchemist {shieldLevel}), {elixirIcon}“{elixir}” (both; alchemist {elixirLevel}); credits and trophies, issued in the window before the sortie.',
  'help.h.base': 'Base',
  'help.plan':
    '<b>Plan</b>: {places} places on {floors} floors — “City · Base” on the map panel (on touch — the “Node” tab). Tap a free place to build: credits up front, ready in {time}, one at a time; “Demolish” — no refund.',
  'help.buildDay': 'a day',
  'help.room': '{s}',
  'help.rooms':
    '<b>Rooms</b> (I and II, duplicates stack; a second Alchemy Room — one more queue): {boiler} — Forge −{boilerCut} time per level; {alchemy} — alchemist brews, II — two doses; {infirmary} — recovery −{infirmaryCut}% per level; {barracks} — hiring −{hireCut}% per level (to −{hireCap}%) and a recruit per level; {sensor} — radar +1 per level (to {radarCap}); {post} — assault turret ({hp} HP); Lab II — 4th slot after “Lab Extension”.',
  'help.near':
    '<b>Adjacency</b> (amber line): the Boiler Room next to the Forge — another −{boiler}, the Alchemy Room next to the Lab — brewing −{alchemy}%, the Infirmary next to the Barracks — recovery another −{infirmary}%, the Radar Room on the first floor — another +1 (up to +{sensorCap} in total).',
  'help.nodeAssault':
    '<b>Node assault</b> — on the base map: demons descend the lift shaft, the squad is deep on the lower floor, unbuilt places are rock; post turrets stand in doorways (a post by the shaft also covers it), after “Gate Key” — two more by the squad (up to {max}).',

  // schemes (`help-schemes.ts`)
  'hs.probe.label':
    'Probe cycle: the sensor grid sees the probe; in the air — interception, landed — mission; victory — bonus and trophies.',
  'hs.probe.grid': 'Grid',
  'hs.probe.probe': 'Probe',
  'hs.probe.air': 'in the air',
  'hs.probe.intercept': 'Interception',
  'hs.probe.landed': 'landed',
  'hs.probe.mission': 'Mission',
  'hs.probe.reward': 'Bonus · trophies',
  'hs.gate.label': 'Protocols {chain} → the Rift Gate — final mission, victory. Threat 0–{max}: assaults at {marks}, at {max} — defeat.',
  'hs.gate.gate': 'Rift Gate',
  'hs.gate.threat': 'threat',
  'hs.gate.assault': '▲ node assault',
  'hs.gate.lose': '{max} — defeat',
  'hs.cover.label':
    'Hit chance on the target: a wall on the shooter’s side {full}, a low obstacle {half}, open from the flank or point-blank {none}.',
  'hs.cover.full': 'wall',
  'hs.cover.half': 'low',
  'hs.cover.none': 'flank',
  'hs.ap.label': 'Fighter AP — {ap} per turn. Cost (shots — ‘Temper’): {list}.',
  'hs.ap.turn': 'turn',
  'hs.ap.shots': 'shots — ‘Temper’',
  'hs.ap.rifle': ' (‘Temper’)',
  'hs.ap.move': 'cell',
  'hs.ap.evac': 'evacuation',
  'hs.ap.snap': 'snap',
  'hs.ap.overwatch': 'overwatch',
  'hs.ap.auto': 'burst ×{shots}',
  'hs.ap.autoSaid': 'burst{rifle} {ap} ({shots} rounds)',
  'hs.ap.grenade': 'grenade',
  'hs.ap.medkit': 'gel',
  'hs.ap.aimed': 'aimed',
  'hs.goals.label':
    'Three goals: the Rift Gate ({n} protocols) → the Rift Heart (district seals) → Beyond ({sorties} sorties and the Source of the Voice).',
  'hs.goals.three': 'three',
  'hs.goals.gate': 'Gate',
  'hs.goals.protocols': '{n} protocols',
  'hs.goals.heart': 'Heart',
  'hs.goals.seals': 'seals',
  'hs.goals.beyond': 'Beyond',
  'hs.goals.sorties': '{sorties} sorties',
  'hs.circles': { one: '{n} circle', other: '{n} circles' },
  'hs.turns': { one: '{n} turn', other: '{n} turns' },
  'hs.waves': { one: '{n} wave', other: '{n} waves' },
  'hs.betrayal.label':
    'Treachery in the City: every won Rite gives a trail and lifts suspicion from one district head. A correct accusation opens Stop the Ritual: {circles} in {turns} (on easy — {easy}).',
  'hs.betrayal.head': 'Treachery in the City:',
  'hs.betrayal.rite': 'Rite',
  'hs.betrayal.trail': 'Trail',
  'hs.betrayal.accuse': 'Accuse',
  'hs.betrayal.wait': '{s}',
  'hs.betrayal.ritual': 'Stop the Ritual',
  'hs.siege.label':
    'City Siege: for {days}, a District Assault in one of the districts every day, {every}{hard} +1 enemy. On the {assaultDays} days — base assault. On the {lastDay} — Last Stand: {waves}, hold out for {turns}. Win — The City Holds.',
  'hs.siege.daily': 'every day',
  'hs.siege.every': 'every {days}',
  'hs.siege.hard': ' (on hard — {n})',
  'hs.siege.head': 'City Siege:',
  'hs.siege.storm': 'District Assault every day',
  'hs.siege.assault': 'base assault: {days} day',
  'hs.siege.stand': 'Last Stand: {day} day',
  'hs.siege.held': 'The City Holds',
  'hs.firstDay.label':
    'Day one: hire a technomancer in the Lab; probe in the air — intercept it; probe landed — launch the mission; end of day — threat +{n}.',
  'hs.firstDay.head': 'Day one:',
  'hs.firstDay.lab': 'technomancer in the Lab',
  'hs.firstDay.probe': 'probe in the air — intercept',
  'hs.firstDay.landed': 'landed — mission',
  'hs.firstDay.end': 'end of day: threat +{n}',
};

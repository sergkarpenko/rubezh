// п55.6а (Т.531), п55.6б (Т.544), ADR-0301 п. 4, 8–9: «Як грати» (рамка, сім вкладок) і схеми англійською — за глосарієм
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
    'Time: <b>T</b> — {tickIcon}“+1 tick (30 min)”, <b>space</b> — {eventIcon}“To Event”, <b>D</b> — {dayIcon}“+1 Day”; probes are found only while time runs. “To Event” stops at the first event, “+1 Day” — at a probe, an assault or an incident.',
  'help.next': '<b>“Next step”</b> (N) suggests what to do next.',
  'help.geoTabs':
    'Touch up to 1100 px (phone, iPad in portrait): tabs at the bottom; swipe sideways for tabs and, before a sortie, fighters.',
  'help.tutorial': '<b>Tutorial</b> — hints on the first events of a game; turn it off in Settings.',
  'help.scenarios':
    '<b>“Scenarios”</b> (the version line on the start screen) — {n} late-game milestones played by the bot; your saves stay unchanged.',
  'help.h.science': 'Science and gear',
  'help.technomancers':
    '<b>Technomancers</b> research protocols: from 1 flow point and {salary} cr. per day each; up to {slots} protocols at once.',
  'help.forge':
    '<b>The Forge</b>: a protocol unlocks an item or a weapon — order it made (“Breaching Charge” also takes a hound trophy); up to {max} interceptors are built there too.',
  'help.issue':
    '<b>Issuing</b>: weapons and items — before the sortie or with Equip in the Roster, the gun module — on the interceptor card; gel, grenades and charges are used up in battle.',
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
    '<b>Touch</b>: the same with taps (tap — preview, tap again — action); spread two fingers or double-tap outside the move zone — zoom up to ×{zoom}, drag to pan, {fitIcon}“Whole Field” — back; unzoomed, a finger on the field scrolls the page.',
  'help.full': '{fullIcon}“Full Screen” — the field fills the window, a finger drags it.',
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
    '<b>Industrial Zone</b>: a barrel (shot 1–3 or grenade) explodes like a grenade. <b>Slums</b>: vision {dark}, a lantern — 3 × 3. <b>Spires</b>: balcony +{vision} vision, +{accuracy}% accuracy. <b>Rift Traps</b> guard demon objectives: seen within {traps} cells.',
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
    '<b>Rooms</b> (I–III; Radar Room, Firing Range and Generator — up to II; duplicates stack, except the Range; a second Alchemy Room — one more queue): {boiler} — Forge −{boilerCut} time per level; {alchemy} — alchemist brews, II — two doses, III — three; {infirmary} — recovery −{infirmaryCut}% per level; {barracks} — hiring −{hireCut}% per level (to −{hireCap}%) and a recruit per level; {sensor} — radar +1 per level (to {radarCap}); {post} — assault turret ({hp} HP); {range} — {xp} XP per mission to each survivor; {generator} — {income} cr. per day (next to the Boiler Room +{incomeNear}); Lab II — 4th slot after “Lab Extension”.',
  'help.near':
    '<b>Adjacency</b> (amber line): the Boiler Room next to the Forge — another −{boiler}, the Alchemy Room next to the Lab — brewing −{alchemy}%, the Infirmary next to the Barracks — recovery another −{infirmary}%, the Radar Room on the first floor — another +1 (up to +{sensorCap} in total).',
  'help.nodeAssault':
    '<b>Node assault</b> — on the base map: demons descend the lift shaft, the squad is deep on the lower floor, unbuilt places are rock; post turrets stand in doorways (a post by the shaft also covers it), after “Gate Key” — two more by the squad (up to {max}).',
  // City
  'help.h.incidents': 'Incidents',
  'help.incident':
    '<b>Incident</b> — a district event seen without radar (a diamond on the map, a row in Operations): appears at the turn of the day, a {hours} h window. Resolved — district trust +{won} and a {bonus} cr. bonus (other rewards and pairs — the Decisions tab); failed, skipped or abandoned by evacuation — −{lost}.',
  'help.rescue':
    '<b>Civilian Rescue</b>: {n} unarmed civilians in the far corner — lead them like fighters to a blue landing cell and evacuate (V); save at least {need}.',
  'help.anchor':
    '<b>Rift Anchor</b>: immobile, doesn’t shoot, HP {hp}, armor {armor}; every {every} demon turns it summons a demon (up to {max} per battle). Anchor destroyed — victory, even if demons remain.',
  'help.gear':
    'The Equip button fills empty slots from storage and swaps gear marked ▲ for better. Diamonds by the mission name show the danger: it is higher when someone in the squad has no armor.',
  'help.h.districts': 'Districts',
  'help.trust':
    '<b>Trust</b>: −{left} / −{leftHidden} for a probe that left without a fight (detected / not), +{won} for a won mission, ±{story} from a story card; the subsidy follows trust, at 0 the district leaves.',
  'help.trustBonus':
    '<b>Trust bonus</b> (★ on the district card) — from {min}: {west} — {westBonus}, {north} — {northBonus}, {east} — {eastBonus}, {south} — {southBonus}.',
  'help.hangarSensor':
    '<b>Hangar sensor</b>: a hangar with an interceptor sees probes {n} cells around (dashed frame); the Spires hangar is the node itself.',
  'help.missionMaps':
    '<b>Mission maps</b> — by district: Port — containers and water, Spires — columns and benches, Industrial Zone — workshops and pipes, Slums — alleys. Water is impassable, but you can shoot over it.',
  'help.h.geo': 'Geoscape and look',
  'help.operations':
    '<b>Operations</b> below the map — all launches: the Gate, seals and the Heart, incidents, probe missions, interceptions (with two or more interceptors — “✦ 1”, “✦ 2”…); “✦ Intercept” is also on the Hangar card.',
  'help.journal':
    '<b>Log</b> — a window from the icon {logIcon} in the top bar before {menuIcon}“Menu” or the <b>L</b> key; the number on the icon means new entries.',
  'help.daylight':
    '<b>Day and night</b>: in game daytime ({from}–{to}) the map and battlefield are brighter, in the Slums — dimmer; a battle takes its launch hour, assaults, the Gate and the Heart are at night. Looks only — the rules are the same.',
  'help.colorTheme':
    '<b>Color theme</b> — in Settings: panels, frames and buttons, lines, highlights, fog and battlefield backdrop, map labels and borders; floor art, fighters, portraits and the start screen stay the same.',
  // Story
  'help.h.story': 'Story',
  'help.cards':
    '<b>Story cards</b>: Curator {curator}, technomancer {technomancer}, district heads, squad fighters and the Voice of the Rift speak — at campaign milestones, at threat {threats}, at district and squad events; each once per game. While a card is open, time stops; “Next” or a choice closes it.',
  'help.choice':
    '<b>Choice</b> — on four cards: first victory — {money} cr. or {minusThreat} threat; “{project}” and threat {threat} — {minusMoney} cr. and {minusThreat} threat or {money} and {plusThreat}; first incident — {minusMoney} cr. and {plusTrust} trust of its district or {money} and {minusTrust}. Not enough credits — the option is disabled.',
  'help.h.second': 'Second goal',
  'help.playOn':
    '<b>“Play On”</b> after victory: threat goes on from the same number (+{day} per day), the city lives on, victory tallies stay.',
  'help.retryDay': 'in a day',
  'help.retryHours': 'in {h}',
  'help.seals':
    '<b>Rift Seals</b> — one in each of the four districts, including one that left: a battle with an anchor on the district map, no time window, launched from Operations. Victory closes the seal (a district that left returns with trust {trust}); defeat or evacuation — +{threat} threat and a retry {retry}.',
  'help.heart':
    '<b>Rift Heart</b> — after all seals: a battle by the Gate rules, {enemies} enemies (on “Easy” — {easy}, on “Hard” — {hard}; +1 with the {extra} fighter), a champion as in a mission, and the boss “Warden” (the Foes & Gear tab). Victory — the second score line; defeat or evacuation — +{threat} threat and a retry {retry}.',
  'help.h.sound': 'Sound and weather',
  'help.music':
    '<b>Music</b>, “dark synthwave”: at the start — {start}; on the geoscape by day — “{day}”, by night — “{night}” and “{night2}” in turn; in battle — {battle} by mission. Plays after the first click or key; the “Music” toggle is in Settings.',
  'help.or': ' or ',
  'help.track.neonBay': 'Neon Bay',
  'help.track.rainCity': 'City in the Rain',
  'help.track.bayMorning': 'Morning over the Bay',
  'help.track.steam': 'Steam over the Industrial Zone',
  'help.track.rift': 'The Rift',
  'help.track.roofs': 'Fire on the Rooftops',
  'help.sounds':
    '<b>Sounds</b> — every weapon, enemy type and role action has its own, as do protocols, rooms, incidents and story cards; in battle on a district map — a quiet district ambience. All of it is under the “Sound” toggle.',
  'help.weather':
    '<b>Weather</b> in battle — by mission: clear, fog, rain or downpour (the Slums are rainier, the Spires clearer); Spires neon, Industrial Zone sparks and steam — on top; assaults, the Gate and the Heart — no weather. “Animation” off or the system “reduce motion” — no weather.',
  'help.h.third': 'Third goal',
  'help.sorties':
    '<b>Sorties Beyond</b> — three, one after another, from Operations: a {size} × {size} map with crystals and an abyss, {enemies} enemies (+1 with the {extra} fighter), no evacuation. Limit {limit} turns — +{per} threat for each turn over, at most +{cap} per battle; defeat — +{lost} and a retry {retry}.',
  'help.sourceThree': 'three',
  'help.sourceHard': ', on “Hard” — {n}',
  'help.source':
    '<b>Source of the Voice</b> — after {sorties} sorties: the Avatar of the Voice (HP {hp}, armor {armor}, beam) and {escort} enemies (on “Easy” — {easy}{hard}; +1 with the {extra} fighter), the same limit. ‘Wave of the Voice’ — every {every} enemy turn −{damage} HP to everyone the Avatar sees (cover doesn’t help), from half HP — every turn. Victory — the third score line and the end of the campaign; defeat — +{threat} threat and a retry {retry}.',
  // Decisions
  'help.h.forks': 'Forks',
  'help.fork':
    '<b>Fork</b> — a story card with two allies: the chosen one stays until the end of the game, the other disappears. Allies — a line and a two-rings icon on the district card, the squad oath — in the Roster.',
  'help.science':
    '<b>Science</b> (after “{project}”): {curator} — subsidy +{allowance}% or {technomancer} — technomancer upkeep −{salary}%.',
  'help.voice':
    '<b>Voice of the Rift</b> (threat {at}): a pact — from threat {floor}, +{perDay} threat a day instead of +{day}, or the squad oath — trophies ×{mult}.',
  'help.heads':
    '<b>District heads</b> (a district loses its bonus for the first time): an alliance with one — their district’s bonus at any trust.',
  'help.h.doctrine': 'Squad doctrine',
  'help.doctrine': '<b>Doctrine</b> — after the {wins} won mission, one of three for good: {list}.',
  'help.tier2': '<b>Second tier</b> — on entering the second goal: {list}.',
  'help.doctrineLine': 'The “Doctrine: … I” or “II” line — in the Squad Roster.',
  'help.h.patron': 'Patron, deals, incidents',
  'help.patron':
    '<b>Patron</b> — on day {day}, for good: the chosen district’s bonus is doubled (★★), other districts’ trust losses {loss}.',
  'help.dealDays': ' and ',
  'help.deals':
    '<b>Deals</b> — on days {days}: the head of the lowest-trust district asks +{trust} for it at the cost of −{trust} (with a patron elsewhere — −{loss}) to the highest-trust district; you can refuse.',
  'help.reward':
    '<b>Incident reward</b> — by launch button: “Bonus {bonus}” (and trust +{won}), “Trust +{trust}” or “Trophies ×{mult}” — both without a bonus; a district that left — no “Trust”.',
  'help.pair':
    '<b>Pair</b> — sometimes (1 in {n} spawns) two incidents at once (dotted line on the map): launching one closes the other as skipped (−{lost} trust, with a patron elsewhere — −{loss}).',
  'help.h.after': 'After the campaign',
  'help.ngThree': 'three',
  'help.ngPlus':
    '<b>“New Game+”</b> after the third victory: a new game with {veterans} veterans and the protocols, tiers up to NG+{max}: threat ×{mult} per tier, from NG+{from} — +{enemies} enemy in battle. <b>“Hold the City”</b>: the campaign goes on, every {days} days +{step} enemy (up to +{cap}), score — “Held out for N days”.',
  // Foes & Gear
  'help.h.creatures': 'New creatures',
  'help.face.swarm': 'Drones',
  'help.face.bomber': 'Bomber',
  'help.face.shadow': 'Wraith',
  'help.face.caster': 'Caster',
  'help.face.blinker': 'Blinker',
  'help.face.weaver': 'Weaver',
  'help.swarm': '<b>Drones</b> — from threat {from}: a swarm of {n} small drones (HP {hp}) in one enemy slot, stinging from afar.',
  'help.bomber':
    '<b>Bomber</b> — from {from}: runs like a hound and blows up in a cross next to a fighter; it blows up when killed too — barrels and other bombers chain.',
  'help.wraith':
    '<b>Wraith</b> — from {from}: a sniper, invisible until it fires (then seen to the end of the battle); a fighter right next to it sees it while standing there.',
  'help.caster':
    '<b>Caster</b> — from {from}: doesn’t shoot — casts a ‘Ward’ of {ward} or heals an enemy +{mend} within radius {range}. Hit it first.',
  // ADR-0379 п. 18: з Поглядом Розриву — з п90.4 (DEMON_ANSWERS_IN_PLAY)
  'help.casterSight':
    '<b>Caster</b> — from {from}: a ‘Ward’ of {ward} or +{mend} HP to an enemy within radius {range}; once per battle a Rift Sight (a sign reveals your squad).',
  'help.blinker':
    '<b>Blinker</b> — from {from}: once a turn jumps up to {n} cells through walls; overwatch misses the jump. One per battle.',
  'help.weaver':
    '<b>Weaver</b> — from {from}: casts a 3 × 3 web for {n} of your turns; anyone starting a turn in it has −{ap} AP. One per battle.',
  'help.h.missions': 'New missions',
  'help.scene.defense': 'Defense',
  'help.scene.escort': 'Escort',
  'help.scene.nest': 'Nest',
  'help.scene.sabotage': 'Sabotage',
  'help.scene.courier': 'Rift Courier',
  'help.scene.shard': 'Rift Shard',
  'help.scene.relay': 'Relay',
  'help.scene.cordon': 'Cordon', // ADR-0371 п. 44
  'help.defenseAfter': ' and ',
  'help.defense':
    '<b>Defense</b>: a generator (HP {hp}, armor {armor}) in the landing zone; waves of {wave} enemies after enemy turns {after}. Victory — it stands after enemy turn {turns}, or no waves or enemies are left.',
  'help.escort': '<b>Escort</b>: an unarmed technomancer (HP {hp}) must reach the point in the far corner alive.',
  'help.nest':
    '<b>Nest</b> — from threat {threat}, at most once every {gap} days: a queen in her lair. Queen killed — victory, even if guards remain.',
  'help.sabotage':
    '<b>Sabotage</b> — from threat {threat}: three charges in the corners, each costs {ap} AP on its cell. After the third, {fuse} turns remain until the blast, and anyone outside the landing zone dies. Victory — evacuate after the third charge.',
  'help.courier':
    '<b>Rift Courier</b> — from threat {threat}: a hound with a rune (HP {hp}, armor {armor}) doesn’t shoot, runs to the rift ≈ {turns} turns. Killed — victory, escaped — defeat.',
  'help.shard':
    '<b>Rift Shard</b> — from threat {threat}: pick it up ({ap} AP) and carry it to the landing zone — victory. Carrier −{carry} AP each turn; if downed, the shard stays. With a Blinker.',
  'help.relay':
    '<b>Relay</b> — from threat {threat}: hold the 3 × 3 zone mid-map for {n} turns in a row — victory. An enemy in the zone, or nobody — the count starts over.',
  'help.cordon':
    '<b>Cordon</b> — from threat {threat}: a generator mid-map, three waves. One of two ⚑ is false — a Skylark shows the real one.',
  'help.h.bosses': 'Bosses',
  'help.face.stage': 'Second stage',
  'help.stage': '<b>Second stage</b>: at half HP a boss grows fiercer; healing doesn’t undo it.',
  'help.queen':
    '<b>{name}</b>: HP {hp}, armor {armor}, immobile; summons {n} drones every {every} turn, every turn in the second stage, up to {cap} alive.',
  'help.warden':
    '<b>{name}</b> — Rift Heart finale: HP {hp}, armor {armor}; a {damage} beam once a turn at all on the line (on overwatch — the target only) up to {range} cells; on spotting the squad, it holds and fires. Second stage — a shield while any node lives (HP {node}).',
  'help.avatar':
    '<b>{name}</b> — third goal finale: HP {hp}, armor {armor}, a beam like the Warden’s, and the ‘Wave of the Voice’ (Story tab).',
  'help.h.gear': 'Gear',
  'help.launcher':
    '<b>{name}</b> (the Lab’s Arsenal tab): the “Shell” tile or H — a shell over a cross-shaped area, {ammo} per battle, at a visible cell up to {range} cells away, {ap} AP; hits your own too.',
  'help.jet':
    '<b>{name}</b>: the “Jet” tile or H — steam {range} cells in one of eight directions, {damage} to everyone on the line, {ap} AP; shot and overwatch as the ‘Temper’.',
  'help.mods': '<b>Mods</b> from the Forge — scope, magazine, barrel: one per Forge weapon, fitted before the sortie or with Equip.',
  'help.armor':
    '<b>Armor</b> — one per fighter: light +{hp} HP and +{ap} AP, heavy −{heavy} per hit and −{penalty} AP. Squad card portraits show a shield with the armor value.',
  'help.tactics':
    '<b>Tactics</b>: the cauldron’s smoke bomb (D) — a cross-shaped cloud for {turns} turns, nobody sees through it; the Forge jammer (J) — golems and drones within radius {radius} skip a turn; the Forge’s Skylark (F) — hovers over a cell and lifts the fog within radius {r} for {t} turns (walls and smoke block it); the Forge’s Mole (X) — a mine: a cross-shaped blast under an enemy that steps on its cell.',
  // ADR-0379 п. 18: з відповідями демонів — з п90.4
  'help.tacticsAnswers':
    '<b>Tactics</b>: the cauldron’s smoke bomb (D) — a cross-shaped cloud for {turns} turns, nobody sees through it; the Forge jammer (J) — golems and drones within radius {radius} skip a turn; the Forge’s Skylark (F) — hovers over a cell and lifts the fog within radius {r} for {t} turns (walls and smoke block it; an Eye shoots it down); the Forge’s Mole (X) — a mine: a cross-shaped blast under an enemy; drones and Eyes fly over it.',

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
  'hs.pilot.label':
    'Interceptor pilot: downed probes earn stars — ★ at {one}, ★★ at {two}, ★★★ at {three}; the Forge builds modules: gun +{gun} damage, armor plates +{hp} HP',
  'hs.pilot.downed': 'probe downed',
  'hs.pilot.forge': 'Forge',
  'hs.pilot.gun': 'gun +{n} dmg',
  'hs.pilot.plates': 'armor plates +{n} HP',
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

// п56.5 (Т.554, ADR-0303 п. 2, 13): «Як грати» (рамка, сім вкладок) і схеми німецькою — за глосарієм
// `docs/design/glossary-de.md` (кнопки, протоколи й звання — у „…“, панелі й приміщення — без лапок, як в інших
// словниках; клавіші — як є; відсоток — з пробілом). Розмітка й параметри — ті самі, що в `uk/help.ts`. Рядки
// коротші за дослівний переклад: вкладки на 1366 × 768 не вищі за вікно (гейт висоти `scripts/measure-help.ts`).

import type { Dict } from '../../i18n';
import type { HELP_UK } from '../uk/help';

export const HELP_DE: Dict<typeof HELP_UK> = {
  'help.q': '„{s}“',
  'help.and': ' und ',
  'help.title': 'Spielanleitung',
  'help.tab.basics': 'Grundlagen',
  'help.tab.battle': 'Kampf',
  'help.tab.growth': 'Entwicklung',
  'help.tab.city': 'Stadt',
  'help.tab.story': 'Handlung',
  'help.tab.decisions': 'Entscheidungen',
  'help.tab.foes': 'Feinde & Ausrüstung',
  'help.version': 'Version {v}',
  'help.play': 'Spielen',
  // Grundlagen
  'help.h.legend': 'Legende',
  'help.node': '<b>Knoten Rubizh</b> — dein Stab: Hier sind der Trupp und der erste Abfangjäger stationiert.',
  'help.grid': '<b>Sensornetz</b> (türkiser gestrichelter Rahmen um Knoten und Hangars) — Sonden des Risses sieht man nur darin.',
  'help.probes':
    '<b>Sonden</b> — „Späher“ und „Sammler“. <b>Abfangen</b>: Distanz jede Runde wählen, Rückzug möglich. <b>Einsatz</b>: eine Trophäe pro getötetem Feind im gewonnenen Einsatz (Protokolle brauchen sie); Niederlage — Wunden; Erfahrung gibt Ränge, ab „Kämpfer“ — eine Rolle mit einer Aktion pro Kampf (R).',
  'help.evac':
    '<b>Evakuierung</b> — Kachel „Evakuieren“ oder V, {ap} AP, nur vom blauen Landefeld. Alle Übrigen evakuiert — keine Einsatzprämie; vor dem letzten Kämpfer fragt das Spiel nach.',
  'help.h.goal': 'Ziel der Kampagne',
  'help.threat':
    '<b>Bedrohung</b>: +{day} pro Tag, +{left} für eine entdeckte Sonde, die kampflos abflog (+{leftHidden} unentdeckt), −{won} für einen gewonnenen Einsatz, ±{story} durch eine Handlungskarte. Ein Sturm ohne Einsatzfähige ist kampflos verloren; Bankrott (niemand einsatzfähig, keine Credits zum Anwerben) ist auch eine Niederlage.',
  'help.credits':
    'Credits: Zuschuss bis {allowance}/Tag · Einsatzprämie {scout} (Späher) / {harvester} (Sammler) · Agent anwerben {hire} (★ {south} — {hireStar}) · Reparatur {repair} · Abfangjäger {interceptor} (★ {west} — {interceptorStar}).',
  'help.score': 'Punkte: {probe} pro Sonde · {mission} pro Einsatz · {veteran} pro Überlebendem · {money} pro Credit.',
  'help.h.time': 'Zeit und Start',
  'help.time':
    'Zeit: <b>T</b> — {tickIcon}„+1 Takt (30 Min.)“, <b>Leertaste</b> — {eventIcon}„Zum Ereignis“, <b>D</b> — {dayIcon}„+1 Tag“; Sonden findet man nur, während die Zeit läuft. „Zum Ereignis“ hält beim ersten Ereignis, „+1 Tag“ — bei Sonde, Sturm oder Zwischenfall.',
  'help.next': '<b>„Nächster Schritt“</b> (N) schlägt vor, was als Nächstes zu tun ist.',
  'help.geoTabs':
    'Touch bis 1100 px (Telefon, iPad hochkant): Reiter unten; seitlich wischen wechselt sie und vor dem Einsatz die Kämpfer.',
  'help.tutorial': '<b>Tutorial</b> — Hinweise zu den ersten Ereignissen einer Partie; abschaltbar in den Einstellungen.',
  'help.scenarios':
    '<b>„Szenarien“</b> (Versionszeile im Startbild) — {n} späte Meilensteine vom Bot; deine Spielstände bleiben unverändert.',
  'help.h.science': 'Forschung und Ausrüstung',
  'help.technomancers':
    '<b>Technomanten</b> erforschen Protokolle: ab 1 Flusspunkt und {salary} Cr. pro Tag je Person; bis zu {slots} Protokolle gleichzeitig.',
  'help.forge':
    '<b>Die Schmiede</b>: Ein Protokoll schaltet Gegenstand oder Waffe frei — gib sie in Auftrag („Sprengladung“ braucht dazu eine Hetzhund-Trophäe); auch bis zu {max} Abfangjäger entstehen hier.',
  'help.issue':
    '<b>Ausgabe</b>: Waffen und Gegenstände — vor dem Einsatz oder mit „Ausrüsten“ in der Truppliste, das Geschützmodul — auf der Karte des Abfangjägers; Gel, Granaten und Ladungen werden im Kampf verbraucht.',
  // Kampf
  'help.h.controls': 'Steuerung',
  'help.mouse':
    '<b>Maus</b>: Klick auf Kämpfer oder Truppkarte — wählen (Q — nächster); Klick auf ein Feld — Weg und AP-Kosten, noch einmal — gehen; Klick auf einen Dämon — Schussmenü; „Auto“ — Autokampf (mit „Position“ — in Lauerstellung), „Stopp“ — von Hand; Rad oder Trackpad-Geste — Zoom bis ×{zoom}.',
  'help.keys': 'Tasten',
  'help.key.snap': 'schnell',
  'help.key.aimed': 'gezielt',
  'help.key.auto': 'Salve',
  'help.key.ow': 'Lauerstellung',
  'help.key.medkit': 'Gel',
  'help.key.grenade': 'Granate',
  'help.key.stim': 'Stimulans',
  'help.key.shell': 'Geschoss / Strahl',
  'help.key.smoke': 'Rauchbombe',
  'help.key.jammer': 'Störsender',
  'help.key.dash': 'Rollenaktion',
  'help.key.position': '„Position“',
  'help.key.evac': 'Evakuierung',
  'help.key.charge': 'Ladung',
  'help.key.end': 'Zug beenden',
  'help.key.cancel': 'abbrechen',
  'help.touch':
    '<b>Touch</b>: dasselbe mit Tippen (Tippen — Vorschau, noch einmal — Aktion); zwei Finger spreizen oder doppelt tippen außerhalb der Zugzone — Zoom bis ×{zoom}, Ziehen verschiebt, {fitIcon}„Ganzes Feld“ — zurück; ungezoomt scrollt ein Finger die Seite.',
  'help.full': '{fullIcon}„Vollbild“ — das Feld füllt das Fenster, der Finger zieht es.',
  'help.h.turn': 'Zug und Feuer',
  'help.overwatch':
    '<b>Lauerstellung</b> (O): Im Zug der Dämonen schießt der Kämpfer einmal (Treffsicherheit {acc}) auf einen Dämon, der sich in Reichweite auf der Schusslinie bewegt.',
  'help.weapons':
    '<b>Waffen</b> (Schaden / Reichweite): {list}; {shotgun} — nur schnell, {sniper} — gezielt, {mg} — Salve aus {shots} Schuss; Granate — bis {grenade} Felder; die Distanz in Reichweite ändert die Chance nicht.',
  'help.vision': '<b>Sicht</b>: {n} Felder; Lebende verdecken Sicht und Feuer dahinter.',
  'help.h.cover': 'Deckung',
  'help.low': '<b>Niedrig</b> (Kisten, Barrieren, Trümmer): unpassierbar, verdeckt nichts. Granaten und Klauen ignorieren Deckung.',
  'help.shield': '<b>Deckungssymbol</b> statt Zugkreis — schwächste Deckung vor sichtbaren Dämonen; Deckung des Ziels — im Feindmenü.',
  'help.h.world': 'Feind und Karte',
  'help.ai':
    '<b>KI</b> weicht deiner Lauerstellung aus (wartet ≤ {wait} Züge), flankiert („Leicht“ und „Normal“ — aus Deckung oder von weitem), zieht sich bei ≤ {hp}\u00A0% HP einmal zurück; über dem Feind — ein <b>Auge</b> (Lauerstellung) oder ein <b>Pfeil</b> (Rückzug).',
  'help.reinforce':
    '<b>⚑ Verstärkung</b> in Sondeneinsätzen ab Bedrohung {threat} ({threat2}+ — zwei): ein Riss am Rand nach Dämonenzug {after}. ≈ Jede dritte Sondenlandung — ein <b>Hinterhalt</b>.',
  'help.h.foes': 'Feinde und Ausgang',
  'help.enemies':
    '<b>Feinde</b> — mit Namen („{example}“) und Büste im Feindmenü: Dämon; ab Bedrohung {hound} Hetzhund (Klauen auf Nahdistanz), ab {golem} Golem (Panzerung {armor}), ab {eye} Auge (Strahl bis {beam}).',
  'help.victory':
    '<b>Sieg</b> — alle Feinde vernichtet (beim Anker des Risses — der Anker), bei der Zivilistenrettung — die Hälfte evakuiert; Trophäen, dazu eine Prämie für Sonden- oder Zwischenfall-Einsatz.',
  'help.wiped':
    '<b>Trupp ausgefallen</b> (kein lebender Kämpfer auf dem Feld, keiner evakuiert) — Niederlage, auch wenn Zivilisten gerettet sind.',
  'help.h.maps': 'Karten der Bezirke',
  'help.maps':
    '<b>Industriegebiet</b>: Ein Fass (Schuss 1–3 oder Granate) explodiert wie eine Granate. <b>Elendsviertel</b>: Sicht {dark}, Laterne — 3 × 3. <b>Türme</b>: Balkon +{vision} Sicht, +{accuracy}\u00A0% Treffsicherheit. <b>Rissfallen</b> vor Dämonenzielen: sichtbar auf {traps} Felder.',
  // Entwicklung
  'help.h.squad': 'Trupp',
  'help.path':
    '<b>Weg des Kämpfers</b>: {ranks}. Ab „Kämpfer“ — eine Rolle, ab „Feldwebel“ — eine von zwei Spezialisierungen, ab „Veteran“ — eine von zwei Fähigkeiten; gewählt im Fenster nach dem Einsatz, die Wegleiste steht auf der Karte in der Truppliste.',
  'help.squadSize':
    '<b>Truppgröße</b>: {base} Kämpfer, Protokolle {projects} — bis {max}; mit dem {extra} Kämpfer — ein Feind mehr im Kampf.',
  'help.h.rift': 'Der Riss',
  'help.broods':
    '<b>Bruten</b>: {ash} +{damage} Schaden, {rust} +{armor} Panzerung, {shadow} — Trefferchance auf sie {evade} (Dämonen — nur Aura); Brut nach Landebezirk, eine im Sturm, alle drei an Tor und Herz.',
  'help.champions':
    '<b>Champions</b>: Ab Bedrohung {threat} hat in {pct} der Sonden-, Zwischenfall-, Siegel- und Herz-Einsätze (nicht Stürme und Tor) ein Feind mit Namen eine Krone ♛: HP {hp}, Brut-Eigenschaft {brood} („Schatten“ Trefferchance {shadow}); er gibt eine Trophäe „{trophy}“ für „{elixir}“.',
  'help.h.lab': 'Labor',
  'help.specs':
    '<b>Technomanten</b>: Forscher — Flusspunkte nach Stufe, Alchemist — braut im Alchemieraum, Mechaniker — Schmiede −{cut} Zeit pro Stufe (der beste zählt). Stufen {levels} — nach {after} Protokollen im Dienst.',
  'help.brew':
    '<b>Brauen</b> (Alchemieraum): {stimIcon}„Stimulans“ (+{ap} AP für 0 AP, Taste S; „Auto“ nutzt es selbst), {shieldIcon}„Schild“ (fängt den ersten Treffer; Alchemist {shieldLevel}), {elixirIcon}„{elixir}“ (beides; Alchemist {elixirLevel}); Credits und Trophäen, Ausgabe vor dem Einsatz.',
  'help.h.base': 'Basis',
  'help.plan':
    '<b>Plan</b>: {places} Plätze auf {floors} Ebenen — „Stadt · Basis“ an der Kartenleiste (Touch — Reiter „Knoten“). Freien Platz antippen: Credits vorab, fertig in {time}, einer nach dem anderen; „Abreißen“ — ohne Erstattung.',
  'help.buildDay': 'einem Tag',
  'help.room': '{s}',
  'help.rooms':
    '<b>Räume</b> (I–III; Radarraum, Schießstand und Generator — bis II; Doppelte addieren sich, außer dem Schießstand; zweiter Alchemieraum — eine Warteschlange mehr): {boiler} — Schmiede −{boilerCut} Zeit pro Stufe; {alchemy} — Alchemist braut, II — zwei Dosen, III — drei; {infirmary} — Genesung −{infirmaryCut}\u00A0% pro Stufe; {barracks} — Anwerben −{hireCut}\u00A0% pro Stufe (bis −{hireCap}\u00A0%) und ein Rekrut pro Stufe; {sensor} — Radar +1 pro Stufe (bis {radarCap}); {post} — Sturm-Geschützturm ({hp} HP); {range} — {xp} Erfahrung pro Einsatz für jeden Überlebenden; {generator} — {income} Kr. pro Tag (neben dem Kesselraum +{incomeNear}); Labor II — 4. Platz nach „Laborerweiterung“.',
  'help.near':
    '<b>Nachbarschaft</b> (bernsteinfarbene Linie): Kesselraum neben der Schmiede — noch −{boiler}, Alchemieraum neben dem Labor — Brauen −{alchemy}\u00A0%, Lazarett neben der Kaserne — Genesung noch −{infirmary}\u00A0%, Radarraum auf der ersten Ebene — noch +1 (insgesamt bis +{sensorCap}).',
  'help.nodeAssault':
    '<b>Sturm auf den Knoten</b> — auf der Basiskarte: Dämonen kommen den Aufzugsschacht herab, der Trupp steht tief in der unteren Ebene, unbebaute Plätze sind Fels; Geschütztürme der Wachposten stehen in Türen (ein Posten am Schacht deckt auch ihn), nach „Schlüssel zum Tor“ — zwei mehr beim Trupp (bis {max}).',
  // Stadt
  'help.h.incidents': 'Zwischenfälle',
  'help.incident':
    '<b>Zwischenfall</b> — Ereignis im Bezirk, ohne Radar sichtbar (Raute auf der Karte, Zeile in Operationen): erscheint zum Tageswechsel, Fenster {hours} Std. Gelöst — Vertrauen des Bezirks +{won} und {bonus} Cr. Prämie (weitere Belohnungen und Paare — Reiter Entscheidungen); verloren, versäumt oder evakuiert — −{lost}.',
  'help.rescue':
    '<b>Zivilistenrettung</b>: {n} unbewaffnete Zivilisten in der fernen Ecke — führe sie wie Kämpfer zu einem blauen Landefeld und evakuiere (V); rette mindestens {need}.',
  'help.anchor':
    '<b>Anker des Risses</b>: unbeweglich, schießt nicht, HP {hp}, Panzerung {armor}; ruft alle {every} Dämonenzüge einen Dämon (bis {max} pro Kampf). Anker zerstört — Sieg, auch mit Dämonen übrig.',
  'help.gear':
    '„Ausrüsten“ füllt leere Plätze aus dem Lager und tauscht mit ▲ Markiertes gegen Besseres. Rauten am Missionsnamen zeigen die Gefahr: Sie ist höher, wenn jemand im Trupp keine Panzerung trägt.',
  'help.h.districts': 'Bezirke',
  'help.trust':
    '<b>Vertrauen</b>: −{left} / −{leftHidden} für eine kampflos abgeflogene Sonde (entdeckt / nicht), +{won} pro Sieg, ±{story} per Handlungskarte; Zuschuss folgt dem Vertrauen, bei 0 scheidet der Bezirk aus.',
  'help.trustBonus':
    '<b>Vertrauensbonus</b> (★ auf der Bezirkskarte) — ab {min}: {west} — {westBonus}, {north} — {northBonus}, {east} — {eastBonus}, {south} — {southBonus}.',
  'help.hangarSensor':
    '<b>Hangar-Sensor</b>: Ein Hangar mit Abfangjäger sieht Sonden {n} Felder weit (gestrichelt); der Hangar der Türme ist der Knoten.',
  'help.missionMaps':
    '<b>Einsatzkarten</b>: Hafen — Container, Wasser, Türme — Säulen, Bänke, Industriegebiet — Werkstätten, Rohre, Elendsviertel — Gassen. Über Wasser nur schießen, nicht gehen.',
  'help.h.geo': 'Geoszene und Aussehen',
  'help.operations':
    '<b>Operationen</b> unter der Karte — alle Starts: Tor, Siegel, Herz, Zwischenfälle, Sondeneinsätze, Abfangen (ab zwei Abfangjägern — „✦ 1“, „✦ 2“ …); „✦ Abfangen“ auch auf der Hangar-Karte.',
  'help.journal':
    '<b>Protokoll</b> — ein Fenster über {logIcon} in der Kopfleiste vor {menuIcon}„Menü“ oder die Taste <b>L</b>; die Zahl am Symbol heißt neue Einträge.',
  'help.daylight':
    '<b>Tag und Nacht</b>: Tagsüber ({from}–{to}) sind Karte und Kampffeld heller, im Elendsviertel dunkler; ein Kampf hat die Startstunde, Stürme, Tor und Herz sind nachts. Nur Aussehen.',
  'help.colorTheme':
    '<b>Farbthema</b> — in den Einstellungen: Leisten, Rahmen und Schaltflächen, Linien, Markierungen, Nebel und Kampffeld-Hintergrund, Kartenbeschriftungen und Grenzen; Bodenbilder, Kämpfer, Porträts und Startbild bleiben gleich.',
  // Handlung
  'help.h.story': 'Handlung',
  'help.cards':
    '<b>Handlungskarten</b>: Kurator {curator}, Technomantin {technomancer}, Bezirksvorsteher, Kämpfer des Trupps und die Stimme des Risses sprechen — an Meilensteinen, bei Bedrohung {threats}, bei Ereignissen in Bezirken und Trupp; jede einmal pro Partie. Bei offener Karte steht die Zeit; „Weiter“ oder eine Wahl schließt sie.',
  'help.choice':
    '<b>Wahl</b> — auf vier Karten: erster Sieg — {money} Cr. oder {minusThreat} Bedrohung; „{project}“ und Bedrohung {threat} — {minusMoney} Cr. und {minusThreat} Bedrohung oder {money} und {plusThreat}; erster Zwischenfall — {minusMoney} Cr. und {plusTrust} Vertrauen seines Bezirks oder {money} und {minusTrust}. Zu wenige Credits — die Option ist gesperrt.',
  'help.h.second': 'Zweites Ziel',
  'help.playOn':
    '<b>„Weiterspielen“</b> nach dem Sieg: Die Bedrohung läuft ab derselben Zahl weiter (+{day} pro Tag), die Stadt lebt, Siege bleiben.',
  'help.retryDay': 'in einem Tag',
  'help.retryHours': 'in {h}',
  'help.seals':
    '<b>Siegel des Risses</b> — je eins pro Bezirk, auch in ausgeschiedenen: Kampf mit Anker auf der Bezirkskarte, ohne Zeitfenster, aus Operationen. Sieg schließt es (ein ausgeschiedener Bezirk kehrt mit Vertrauen {trust} zurück); Niederlage oder Evakuierung — +{threat} Bedrohung, neuer Versuch {retry}.',
  'help.heart':
    '<b>Herz des Risses</b> — nach allen Siegeln: Kampf nach Tor-Regeln, {enemies} Feinde („Leicht“ — {easy}, „Schwer“ — {hard}; +1 mit dem {extra} Kämpfer), ein Champion wie im Einsatz und Boss „Wächter“ (Reiter Feinde & Ausrüstung). Sieg — zweite Punktezeile; Niederlage oder Evakuierung — +{threat} Bedrohung, neuer Versuch {retry}.',
  'help.h.sound': 'Ton und Wetter',
  'help.music':
    '<b>Musik</b>, „dark synthwave“: Start — {start}; Geoszene tags „{day}“, nachts „{night}“ und „{night2}“ im Wechsel; Kampf — {battle} nach Einsatz. Ab dem ersten Klick oder Tastendruck; Schalter „Musik“ in den Einstellungen.',
  'help.or': ' oder ',
  'help.track.neonBay': 'Neonbucht',
  'help.track.rainCity': 'Stadt im Regen',
  'help.track.bayMorning': 'Morgen über der Bucht',
  'help.track.steam': 'Dampf über dem Industriegebiet',
  'help.track.rift': 'Der Riss',
  'help.track.roofs': 'Feuer auf den Dächern',
  'help.sounds':
    '<b>Töne</b> — jede Waffe, jeder Feindtyp und jede Rollenaktion hat einen eigenen, ebenso Protokolle, Räume, Zwischenfälle und Handlungskarten; im Kampf auf einer Bezirkskarte — leise Bezirksgeräusche. Alles hängt am Schalter „Ton“.',
  'help.weather':
    '<b>Kampfwetter</b> — nach Einsatz: klar, Nebel, Regen, Wolkenbruch (Elendsviertel nasser, Türme klarer); obenauf Neon der Türme, Funken und Dampf des Industriegebiets. Ohne Wetter: Stürme, Tor, Herz, „Animation“ aus, System-„Bewegung reduzieren“.',
  'help.h.third': 'Drittes Ziel',
  'help.sorties':
    '<b>Vorstöße ins Jenseits</b> — drei nacheinander, aus Operationen: Karte {size} × {size} mit Kristallen und Abgrund, {enemies} Feinde (+1 mit dem {extra} Kämpfer), ohne Evakuierung. Limit {limit} Züge — +{per} Bedrohung für jeden Zug darüber, höchstens +{cap} pro Kampf; Niederlage — +{lost}, neuer Versuch {retry}.',
  'help.sourceThree': 'drei',
  'help.sourceHard': ', „Schwer“ — {n}',
  'help.source':
    '<b>Quelle der Stimme</b> — nach {sorties} Vorstößen: Avatar (HP {hp}, Panzerung {armor}, Strahl) und {escort} Feinde („Leicht“ — {easy}{hard}; +1 beim {extra} Kämpfer), gleiches Limit. „Welle der Stimme“ — jeden {every} Feindzug −{damage} HP für alle in seiner Sicht, trotz Deckung, ab halben HP jeden Zug. Sieg — dritte Punktezeile, Kampagnenende; Niederlage — +{threat} Bedrohung, neuer Versuch {retry}.',
  // Entscheidungen
  'help.h.forks': 'Weggabelungen',
  'help.fork':
    '<b>Weggabelung</b> — eine Handlungskarte mit zwei Verbündeten: Der gewählte bleibt bis zum Ende der Partie, der andere verschwindet. Verbündete — eine Zeile und ein Zwei-Ringe-Symbol auf der Bezirkskarte, der Eid des Trupps — in der Truppliste.',
  'help.science':
    '<b>Forschung</b> (nach „{project}“): {curator} — Zuschuss +{allowance}\u00A0% oder {technomancer} — Unterhalt der Technomanten −{salary}\u00A0%.',
  'help.voice':
    '<b>Stimme des Risses</b> (Bedrohung {at}): ein Pakt — ab Bedrohung {floor} +{perDay} Bedrohung pro Tag statt +{day}, oder der Eid des Trupps — Trophäen ×{mult}.',
  'help.heads':
    '<b>Vorsteher der Bezirke</b> (ein Bezirk verliert erstmals seinen Bonus): Bündnis mit einem — der Bonus seines Bezirks bei jedem Vertrauen.',
  'help.h.doctrine': 'Doktrin des Trupps',
  'help.doctrine': '<b>Doktrin</b> — nach dem {wins} gewonnenen Einsatz eine von drei für immer: {list}.',
  'help.tier2': '<b>Zweite Stufe</b> — beim Übergang zum zweiten Ziel: {list}.',
  'help.doctrineLine': 'Die Zeile „Doktrin: … I“ oder „II“ — in der Truppliste.',
  'help.h.patron': 'Schutzherr, Abmachungen, Zwischenfälle',
  'help.patron':
    '<b>Schutzherr</b> — am Tag {day}, für immer: Der Bonus des gewählten Bezirks verdoppelt sich (★★), Vertrauensverluste anderer Bezirke {loss}.',
  'help.dealDays': ' und ',
  'help.deals':
    '<b>Abmachungen</b> — an den Tagen {days}: Der Vorsteher des Bezirks mit dem geringsten Vertrauen bittet um +{trust} auf Kosten von −{trust} (mit Schutzherr woanders — −{loss}) beim Bezirk mit dem höchsten; du kannst ablehnen.',
  'help.reward':
    '<b>Belohnung für Zwischenfälle</b> — beim Start: „Prämie {bonus}“ (und Vertrauen +{won}), „Vertrauen +{trust}“ oder „Trophäen ×{mult}“ — beide ohne Prämie; ausgeschiedener Bezirk — kein „Vertrauen“.',
  'help.pair':
    '<b>Paar</b> — manchmal (1 von {n}) zwei Zwischenfälle zugleich (gepunktete Linie auf der Karte): Der Start des einen schließt den anderen als versäumt (−{lost} Vertrauen, mit Schutzherr woanders — −{loss}).',
  'help.h.after': 'Nach der Kampagne',
  'help.ngThree': 'drei',
  'help.ngPlus':
    '<b>„Neues Spiel+“</b> nach dem dritten Sieg: neue Partie mit {veterans} Veteranen und den Protokollen, Stufen bis NS+{max}: Bedrohung ×{mult} pro Stufe, ab NS+{from} — +{enemies} Feind im Kampf. <b>„Die Stadt halten“</b>: Kampagne läuft weiter, alle {days} Tage +{step} Feind (bis +{cap}), Punkte — „N Tage durchgehalten“.',
  // Feinde & Ausrüstung
  'help.h.creatures': 'Neue Kreaturen',
  'help.face.swarm': 'Drohnen',
  'help.face.bomber': 'Sprenger',
  'help.face.shadow': 'Gespenst',
  'help.face.caster': 'Beschwörer',
  'help.face.blinker': 'Flimmerer',
  'help.face.weaver': 'Weber',
  'help.swarm':
    '<b>Drohnen</b> — ab Bedrohung {from}: ein Schwarm aus {n} kleinen Drohnen (HP {hp}) auf einem Feindplatz, sticht aus der Ferne.',
  'help.bomber':
    '<b>Sprenger</b> — ab {from}: rennt wie ein Hetzhund und explodiert neben einem Kämpfer im Kreuz; explodiert auch beim Tod — Fässer und andere Sprenger gehen mit hoch.',
  'help.wraith':
    '<b>Gespenst</b> — ab {from}: ein Scharfschütze, unsichtbar bis zum Schuss (dann bis zum Kampfende sichtbar); ein Kämpfer direkt daneben sieht es, solange er dort steht.',
  'help.caster':
    '<b>Beschwörer</b> — ab {from}: schießt nicht — legt einen „Bann“ von {ward} auf oder heilt einen Feind +{mend} im Radius {range}. Ihn zuerst treffen.',
  // ADR-0379 п. 18: з Поглядом Розриву — з п90.4 (DEMON_ANSWERS_IN_PLAY)
  'help.casterSight':
    '<b>Beschwörer</b> — ab {from}: „Bann“ {ward} oder +{mend} HP im Radius {range}; einmal pro Kampf Risssicht (Zeichen verrät den Trupp).',
  'help.blinker':
    '<b>Flimmerer</b> — ab {from}: springt einmal pro Zug bis {n} Felder durch Wände; Lauerstellung verpasst den Sprung. Einer pro Kampf.',
  'help.weaver':
    '<b>Weber</b> — ab {from}: wirft ein Netz von 3 × 3 für {n} deiner Züge; wer seinen Zug darin beginnt, hat −{ap} AP. Einer pro Kampf.',
  'help.h.missions': 'Neue Einsätze',
  'help.scene.defense': 'Verteidigung',
  'help.scene.escort': 'Eskorte',
  'help.scene.nest': 'Nest',
  'help.scene.sabotage': 'Sabotage',
  'help.scene.courier': 'Kurier des Risses',
  'help.scene.shard': 'Splitter des Risses',
  'help.scene.relay': 'Relais',
  'help.scene.cordon': 'Riegel', // ADR-0371 п. 44
  'help.defenseAfter': ' und ',
  'help.defense':
    '<b>Verteidigung</b>: Generator (HP {hp}, Panzerung {armor}) in der Landezone; Wellen aus {wave} Feinden nach den Feindzügen {after}. Sieg — er steht nach Feindzug {turns}, oder alle Wellen sind besiegt.',
  'help.escort': '<b>Eskorte</b>: Ein unbewaffneter Technomant (HP {hp}) muss lebend den Punkt in der fernen Ecke erreichen.',
  'help.nest':
    '<b>Nest</b> — ab Bedrohung {threat}, höchstens alle {gap} Tage: eine Königin in ihrem Bau. Königin getötet — Sieg, auch wenn Wachen bleiben.',
  'help.sabotage':
    '<b>Sabotage</b> — ab Bedrohung {threat}: drei Ladungen in den Ecken, jede kostet {ap} AP auf ihrem Feld. Nach der dritten bleiben {fuse} Züge bis zur Explosion, wer außerhalb der Landezone ist, stirbt. Sieg — Evakuierung nach der dritten Ladung.',
  'help.courier':
    '<b>Kurier des Risses</b> — ab Bedrohung {threat}: Ein Hetzhund mit Rune (HP {hp}, Panzerung {armor}) schießt nicht, rennt ≈ {turns} Züge zum Riss. Getötet — Sieg, entkommen — Niederlage.',
  'help.shard':
    '<b>Splitter des Risses</b> — ab Bedrohung {threat}: aufheben ({ap} AP) und zur Landezone tragen — Sieg. Träger −{carry} AP pro Zug; fällt er, bleibt der Splitter liegen. Mit Flimmerer.',
  'help.relay':
    '<b>Relais</b> — ab Bedrohung {threat}: die 3 × 3-Zone in der Kartenmitte {n} Züge in Folge halten — Sieg. Feind in der Zone oder niemand — Zählung von vorn.',
  'help.cordon':
    '<b>Riegel</b> — ab Bedrohung {threat}: Generator in der Mitte, drei Wellen. Eines von zwei ⚑ ist falsch — die Lerche zeigt das echte.',
  'help.h.bosses': 'Bosse',
  'help.face.stage': 'Zweite Phase',
  'help.stage': '<b>Zweite Phase</b>: Bei halben HP wird ein Boss wilder; Heilung macht das nicht rückgängig.',
  'help.queen':
    '<b>{name}</b>: HP {hp}, Panzerung {armor}, unbeweglich; ruft jeden {every} Zug {n} Drohnen, in der zweiten Phase jeden Zug, bis {cap} lebend.',
  'help.warden':
    '<b>{name}</b> — Finale am Herz des Risses: HP {hp}, Panzerung {armor}; Strahl {damage} einmal pro Zug auf alle in der Linie (in Lauerstellung — nur das Ziel) bis {range} Felder; sieht er den Trupp, hält er und schießt. Zweite Phase — ein Schild, solange ein Knoten lebt (HP {node}).',
  'help.avatar':
    '<b>{name}</b> — Finale des dritten Ziels: HP {hp}, Panzerung {armor}, Strahl wie der des Wächters und die „Welle der Stimme“ (Reiter Handlung).',
  'help.h.gear': 'Ausrüstung',
  'help.launcher':
    '<b>{name}</b> (Reiter Arsenal im Labor): Kachel „Geschoss“ oder H — kreuzförmige Fläche um ein sichtbares Feld bis {range} Felder weit, {ammo} pro Kampf, {ap} AP; trifft auch die Eigenen.',
  'help.jet':
    '<b>{name}</b>: Kachel „Strahl“ oder H — Dampf {range} Felder in eine von acht Richtungen, {damage} für alle auf der Linie, {ap} AP; Schuss und Lauerstellung wie „Härte“.',
  'help.mods':
    '<b>Module</b> aus der Schmiede — Zielfernrohr, Magazin, Lauf: eins pro Schmiede-Waffe, angebracht vor dem Einsatz oder mit „Ausrüsten“.',
  'help.armor':
    '<b>Panzerung</b> — eine pro Kämpfer: leicht +{hp} HP und +{ap} AP, schwer −{heavy} pro Treffer und −{penalty} AP. Porträt: Schild mit Wert.',
  'help.tactics':
    '<b>Taktik</b>: Rauchbombe (D) — Kreuzwolke für {turns} Züge, blickdicht; Störsender (J) — Golems und Drohnen im Radius {radius} setzen aus; Lerche (F) — {t} Züge Sicht im Radius {r}; Maulwurf (X) — Mine unter dem Feind.',
  // ADR-0379 п. 18: з відповідями демонів — з п90.4
  'help.tacticsAnswers':
    '<b>Taktik</b>: Rauchbombe (D) — Kreuzwolke, {turns} Züge, blickdicht; Störsender (J) — Golems, Drohnen im Radius {radius} setzen aus; Lerche (F) — {t} Züge Sicht im Radius {r}, Augen schießen sie ab; Maulwurf (X) — Mine, Drohnen und Augen überfliegen sie.',

  // Schemata (`help-schemes.ts`)
  'hs.probe.label':
    'Zyklus der Sonde: Das Sensornetz sieht die Sonde; in der Luft — Abfangen, gelandet — Einsatz; Sieg — Prämie und Trophäen.',
  'hs.probe.grid': 'Netz',
  'hs.probe.probe': 'Sonde',
  'hs.probe.air': 'in der Luft',
  'hs.probe.intercept': 'Abfangen',
  'hs.probe.landed': 'gelandet',
  'hs.probe.mission': 'Einsatz',
  'hs.probe.reward': 'Prämie · Trophäen',
  'hs.gate.label':
    'Protokolle {chain} → das Tor des Risses — letzter Einsatz, Sieg. Bedrohung 0–{max}: Stürme bei {marks}, bei {max} — Niederlage.',
  'hs.gate.gate': 'Tor des Risses',
  'hs.gate.threat': 'Bedrohung',
  'hs.gate.assault': '▲ Sturm auf den Knoten',
  'hs.gate.lose': '{max} — Niederlage',
  'hs.cover.label':
    'Trefferchance auf das Ziel: Wand auf der Seite des Schützen {full}, niedriges Hindernis {half}, offen von der Flanke oder aus nächster Nähe {none}.',
  'hs.cover.full': 'Wand',
  'hs.cover.half': 'niedrig',
  'hs.cover.none': 'Flanke',
  'hs.ap.label': 'AP des Kämpfers — {ap} pro Zug. Kosten (Schüsse — „Härte“): {list}.',
  'hs.ap.turn': 'Zug',
  'hs.ap.shots': 'Schüsse — „Härte“',
  'hs.ap.rifle': ' („Härte“)',
  'hs.ap.move': 'Feld',
  'hs.ap.evac': 'Evakuierung',
  'hs.ap.snap': 'schnell',
  'hs.ap.overwatch': 'Lauerstellung',
  'hs.ap.auto': 'Salve ×{shots}',
  'hs.ap.autoSaid': 'Salve{rifle} {ap} ({shots} Schuss)',
  'hs.ap.grenade': 'Granate',
  'hs.ap.medkit': 'Gel',
  'hs.ap.aimed': 'gezielt',
  'hs.goals.label':
    'Drei Ziele: das Tor des Risses ({n} Protokolle) → das Herz des Risses (Siegel der Bezirke) → das Jenseits ({sorties} Vorstöße und die Quelle der Stimme).',
  'hs.goals.three': 'drei',
  'hs.goals.gate': 'Tor',
  'hs.goals.protocols': '{n} Protokolle',
  'hs.goals.heart': 'Herz',
  'hs.goals.seals': 'Siegel',
  'hs.goals.beyond': 'Jenseits',
  'hs.goals.sorties': '{sorties} Vorstöße',
  'hs.circles': { one: '{n} Kreis', other: '{n} Kreise' },
  'hs.turns': { one: '{n} Zug', other: '{n} Züge' },
  'hs.waves': { one: '{n} Welle', other: '{n} Wellen' },
  'hs.betrayal.label':
    'Verrat in der Stadt: Jeder gewonnene Ritus gibt eine Spur und entlastet einen Vorsteher. Eine richtige Beschuldigung öffnet „Das Ritual vereiteln“: {circles} in {turns} („Leicht“ — {easy}).',
  'hs.betrayal.head': 'Verrat in der Stadt:',
  'hs.betrayal.rite': 'Ritus',
  'hs.betrayal.trail': 'Spur',
  'hs.betrayal.accuse': 'Beschuldigen',
  'hs.betrayal.wait': '{s}',
  'hs.betrayal.ritual': 'Das Ritual vereiteln',
  'hs.pilot.label':
    'Pilot des Abfangjägers: abgeschossene Sonden bringen Sterne — ★ ab {one}, ★★ ab {two}, ★★★ ab {three}; die Schmiede baut Module: Geschütz +{gun} Schaden, Panzerplatten +{hp} HP',
  'hs.pilot.downed': 'Sonde abgeschossen',
  'hs.pilot.forge': 'Schmiede',
  'hs.pilot.gun': 'Geschütz +{n} Schaden',
  'hs.pilot.plates': 'Panzerplatten +{n} HP',
  'hs.siege.label':
    'Belagerung der Stadt: {days} lang täglich ein Sturm auf einen der Bezirke, {every}{hard} +1 Feind. Am {assaultDays} Tag — Sturm auf die Basis. Am {lastDay} Tag — Letzte Verteidigung: {waves}, {turns} durchhalten. Sieg — Die Stadt hält.',
  'hs.siege.daily': 'täglich',
  'hs.siege.every': 'alle {days}',
  'hs.siege.hard': ' („Schwer“ — {n})',
  'hs.siege.head': 'Belagerung der Stadt:',
  'hs.siege.storm': 'Sturm auf den Bezirk täglich',
  'hs.siege.assault': 'Sturm auf die Basis: {days} Tag',
  'hs.siege.stand': 'Letzte Verteidigung: {day} Tag',
  'hs.siege.held': 'Die Stadt hält',
  'hs.firstDay.label':
    'Der erste Tag: Wirb im Labor einen Technomanten an; Sonde in der Luft — fang sie ab; Sonde gelandet — starte den Einsatz; Tagesende — Bedrohung +{n}.',
  'hs.firstDay.head': 'Der erste Tag:',
  'hs.firstDay.lab': 'Technomant im Labor',
  'hs.firstDay.probe': 'Sonde in der Luft — abfangen',
  'hs.firstDay.landed': 'gelandet — Einsatz',
  'hs.firstDay.end': 'Tagesende: Bedrohung +{n}',
};

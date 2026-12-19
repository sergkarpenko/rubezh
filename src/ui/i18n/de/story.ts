// п56.5 (Т.554, ADR-0303 п. 2, 13): словник `de` сюжету — ті самі ключі, що `uk/story.ts` (tsc); назви — за глосарієм
// `docs/design/glossary-de.md` (мовці — транслітом з посадою, «Рубіж» — Rubizh, режими й предмети — у „…“). Текст
// картки з пропозицією — до 200 символів, як українською (тест). `regionGen.*` — родовий з артиклем («des Hafens»),
// `{A}` — називний без артикля, тож шаблон ставить його в „…“ після «Bezirk»; `{from}` — знахідний (`headFrom.*`).

import type { Dict } from '../../i18n';
import type { STORY_UK } from '../uk/story';

export const STORY_DE: Dict<typeof STORY_UK> = {
  'speaker.curator.name': 'Jarema',
  'speaker.curator.role': 'Kurator von Rubizh',
  'speaker.technomancer.name': 'Sorjana',
  'speaker.technomancer.role': 'Oberste Technomantin',
  'speaker.west.name': 'Bootsmann Hnat',
  'speaker.west.role': 'Vorsteher des Hafens',
  'speaker.north.name': 'Ratsherrin Ilona',
  'speaker.north.role': 'Vorsteherin der Türme',
  'speaker.east.name': 'Vorarbeiter Ostap',
  'speaker.east.role': 'Vorsteher des Industriegebiets',
  'speaker.south.name': 'Die alte Hanna',
  'speaker.south.role': 'Vorsteherin des Elendsviertels',
  'speaker.rift.name': 'Stimme des Risses',
  'speaker.rift.role': 'Der Riss',
  'speaker.guide.name': 'Myroslawa',
  'speaker.guide.role': 'Führerin der ersten Expedition',
  'story.start':
    'Über der Bucht ist der Riss wieder aufgebrochen. Rubizh ist die letzte Linie der Stadt. Hör auf das Sensornetz, stell einen Trupp zusammen und finde den Weg zum Tor.',
  'story.first-probe':
    'Das Netz hat die erste Sonde des Risses erfasst. Schick einen Abfangjäger und schieß sie ab, bevor sie Dämonen absetzt — dann geht der Trupp zur Absturzstelle.',
  'story.first-win':
    'Der erste Sieg — die Stadt hat gesehen, dass der Riss zu schlagen ist. Die Bezirke schicken ihren Dank; entscheide, wofür.',
  'storyLabel.first-win.0': 'Credits: +100',
  'storyLabel.first-win.1': 'Siegel am Knoten: −3 Bedrohung',
  'story.rift-anatomy':
    'Der Riss ist kein Loch, sondern eine Naht, und Runen halten sie. Als Nächstes die Peilung: Finde, wo die Naht am dünnsten ist — dort ist das Tor.',
  'story.gate-bearing':
    'Wir haben die Peilung: Das Tor liegt unter der Bucht, das Netz sieht weiter. Die Türme wollen die Daten kaufen — oder wir stecken Credits in Schirme, und der Riss wird still.',
  'storyLabel.gate-bearing.0': 'Peilschirme: −100 Cr., −3 Bedrohung',
  'storyLabel.gate-bearing.1': 'Peilung an die Türme: +100 Cr., +3 Bedrohung',
  'story.gate-key':
    'Der Schlüssel zum Tor ist fertig — jetzt kommt der Trupp durch das Siegel. Hol deine Besten: Sobald sich das Tor öffnet, stürmt es.',
  'story.gate-open': 'Das Tor ist offen, Mensch. Komm herein — dahinter wartet alles, was du getötet hast. Ich habe keine Eile. Du schon.',
  'story.victory':
    'Das Tor ist gefallen, und der Himmel über der Bucht ist zum ersten Mal still. Die Stadt atmet. Doch der Riss ist eine Naht, keine Wunde: Behalte das Netz im Blick.',
  'story.second-goal':
    'Das Tor ist gefallen, aber die Nähte des Risses sind in jedem Bezirk. Schließ die Siegel im Hafen, in den Türmen, im Industriegebiet und im Elendsviertel — dann erreichen wir sein Herz.',
  'story.heart-open': 'Du hast meine Nähte vernäht, Mensch. Nur das Herz ist übrig — und es schlägt. Komm. Ich warte.',
  'story.victory-2':
    'Das Herz des Risses ist erloschen. Über der Bucht liegt eine Stille, die die Stadt seit Jahren nicht gehört hat. Rubizh hat gehalten — jetzt ist es einfach Zuhause.',
  'story.threat-20': 'Hörst du mich? Der Riss wächst. Ab jetzt kommt meinen Dienern im Kampf Hilfe.',
  'story.threat-40':
    'Meine Champions führen schon die Bruten. Die Händler im Elendsviertel zahlen für Splitter des Risses … wenn du keine Angst hast, dass ich es merke.',
  'storyLabel.threat-40.0': 'Siegel stärken: −100 Cr., −3 Bedrohung',
  'storyLabel.threat-40.1': 'Splitter verkaufen: +100 Cr., +3 Bedrohung',
  'story.threat-60': 'Ich sehe deinen Bau unter den Türmen. Meine Diener suchen schon den Eingang — halt deine Geschütztürme bereit.',
  'story.threat-75': 'Noch ein Sturm. Deine Mauern bekommen Risse, Mensch, und meine Diener werden nicht müde.',
  'story.threat-90': 'Nur noch ein wenig, und die Stadt gehört mir. Der letzte Sturm ist schon zu dir unterwegs.',
  'story.incident-west': 'Dämonen zwischen den Containern, Leute eingeschlossen. Der Hafen merkt sich, wer geholfen hat.',
  'storyOffer.incident-west': 'Wir können für den Knoten zahlen — oder der Knoten für uns.',
  'storyLabel.incident-west.0': 'Dem Hafen helfen: −100 Cr., +10 Vertrauen',
  'storyLabel.incident-west.1': 'Beitrag des Hafens nehmen: +100 Cr., −10 Vertrauen',
  'story.bonus-lost-west':
    'Der Hafen vertraut dir nicht mehr wie früher. Bis du das Vertrauen zurückgewinnst, kein Rabatt für die Schmiede.',
  'story.bonus-back-west': 'Der Hafen ist wieder bei dir — die Schmiede bekommt ihren Rabatt zurück.',
  'story.out-west': 'Der Hafen schließt seine Tore. Ab jetzt bist du allein, Rubizh. Kein Zuschuss, kein Rabatt.',
  'story.seal-west': 'Die Naht über den Docks ist vernäht. Der Hafen schläft wieder ruhig — danke, Rubizh.',
  'story.incident-north':
    'Die Türme dulden keine Unordnung, und zwischen den Türmen sind Dämonen. Räum sie leise ab — die Türme vergessen es nicht.',
  'storyOffer.incident-north': 'Der Rat kann den Knoten finanzieren — oder der Knoten den Rat.',
  'storyLabel.incident-north.0': 'Den Türmen helfen: −100 Cr., +10 Vertrauen',
  'storyLabel.incident-north.1': 'Beitrag der Türme nehmen: +100 Cr., −10 Vertrauen',
  'story.bonus-lost-north': 'Der Rat zweifelt an Rubizh. Unser Turm verstärkt dein Radar nicht mehr — ohne ihn reicht es weniger weit.',
  'story.bonus-back-north': 'Der Rat vertraut Rubizh wieder: Unser Turm verstärkt dein Radar.',
  'story.out-north': 'Die Türme verlassen die Vereinbarung. Kein Zuschuss, kein Turm — das Radar gehört jetzt dir allein.',
  'story.seal-north': 'Der Riss zwischen den Türmen ist geschlossen. Der Rat schreibt es auf — und merkt es sich.',
  'story.incident-east':
    'Dämonen in den Werkstätten, die Schicht sitzt fest. Hol die Leute raus — und meine Werkstätten arbeiten für dich.',
  'storyOffer.incident-east': 'Die Werkstätten können für den Knoten zahlen — oder der Knoten für sie.',
  'storyLabel.incident-east.0': 'Dem Industriegebiet helfen: −100 Cr., +10 Vertrauen',
  'storyLabel.incident-east.1': 'Beitrag des Industriegebiets: +100 Cr., −10 Vertrauen',
  'story.bonus-lost-east':
    'Die Werkstätten murren: Rubizh hat uns vergessen. Bis das Vertrauen zurück ist, dreht die Schmiede ihre Räder allein.',
  'story.bonus-back-east': 'Die Werkstätten sind wieder bei dir — die Schmiede arbeitet schneller.',
  'story.out-east': 'Das Industriegebiet löscht seine Öfen für Rubizh. Kein Zuschuss, keine Hände von uns in der Schmiede.',
  'story.seal-east': 'Die Naht über den Werkstätten ist vernäht. Die Öfen brennen für Menschen, nicht für Dämonen.',
  'story.incident-south':
    'Dämonen unter den Überführungen, und unsere Kinder sind dort. Das Elendsviertel vergisst weder Güte noch Verrat.',
  'storyOffer.incident-south': 'Das Viertel kann für den Knoten zahlen — oder der Knoten für das Viertel.',
  'storyLabel.incident-south.0': 'Dem Elendsviertel helfen: −100 Cr., +10 Vertrauen',
  'storyLabel.incident-south.1': 'Beitrag des Elendsviertels: +100 Cr., −10 Vertrauen',
  'story.bonus-lost-south': 'Das Elendsviertel schickt dir keine billigen Leute mehr. Vertrauen gewinnt man hier mit Taten zurück.',
  'story.bonus-back-south': 'Das Elendsviertel ist wieder bei dir — unsere Leute kommen für weniger Sold in den Trupp.',
  'story.out-south': 'Das Elendsviertel schließt seine Türen für Rubizh. Kein Zuschuss, keine Leute von uns.',
  'story.seal-south': 'Stille unter den Überführungen — die Naht ist geschlossen. Das Viertel vergisst nicht, wer gekommen ist.',
  'story.first-rank': '{callsign}: Ich bin jetzt Kämpfer, kein Rekrut mehr. Es wird besser, versprochen.',
  'story.first-death': 'Wir haben {callsign} ({name}) verloren. Der erste Verlust von Rubizh — der Rufname bleibt an der Wand des Knotens.',
  'story.first-veteran': '{callsign}: „Veteran“. Die Dämonen hinter mir zähle ich nicht. Ich zähle die neben mir.',
  'story.ally-science':
    'Die Sektion zeigt: Der Riss lässt sich erforschen. Die Stadt teilt die Mittel des Knotens auf — ich hole mehr Zuschuss, oder Sorjana nimmt das Labor und senkt die Kosten. Nicht beides.',
  'storyLabel.ally-science.0': 'Jarema: Zuschuss +{allowance}\u00A0%',
  'storyLabel.ally-science.1': 'Sorjana: Unterhalt der Technomanten −{salary}\u00A0%',
  'story.ally-pact':
    'Mensch, ein Handel: Ich halte meine Diener zurück — die Bedrohung wächst langsamer. Oder deine Kämpfer schwören, von meinen Dienern doppelte Trophäen zu nehmen. Wähle.',
  'storyLabel.ally-pact.0': 'Pakt mit der Stimme: ab Bedrohung {floor} +{pactDay} pro Tag statt +{threatDay}',
  'storyLabel.ally-pact.1': 'Eid des Trupps: Trophäen ×{trophy}',
  'story.ally-district':
    'Das Vertrauen {a} wankt. Werde unser Verbündeter — der Bonus bleibt bei jedem Vertrauen. Die Führung {b} bittet um dasselbe. Wähle einen.',
  'story.doctrine':
    'Drei Siege — der Trupp hat seinen Stil gefunden. Wähle eine Doktrin: Sie bleibt bis zum Ende, die anderen zwei verfallen.',
  'storyLabel.doctrine.0': 'Sturm: Stürmer +{ap} AP pro Zug',
  'storyLabel.doctrine.1': 'Lauerstellung: Scharfschützen und „Nadel“ +{accuracy}\u00A0% Treffsicherheit',
  'storyLabel.doctrine.2': 'Technomagie: „Feldhilfe“ +{aid} HP',
  'story.doctrine-2': 'Das Tor ist gefallen — die Doktrin „{d}“ wächst mit dem Trupp. Zweite Stufe: {bonus}.',
  'story.patron':
    'Die Vorsteher werben um die Gunst von Rubizh. Der Gewählte gibt doppelten Bonus, die anderen sind gekränkt: Vertrauensverluste ×1,5. Für immer.',
  'story.deal-1':
    'Das Vertrauen {a} ist gesunken. Steh uns bei — wir steigen auf, und die Führung {b} gibt ihren Anteil ab. So macht man hier Geschäfte.',
  'story.deal-2':
    'Wieder der Bezirk „{A}“: Die Leute warten auf ein Zeichen von Rubizh. Gib uns den Anteil {b} — wir danken es mit Vertrauen.',
  'story.third-goal':
    'Lebende von drüben! Ich bin Myroslawa, die Letzte der ersten Expedition von Rubizh. Hier lügt der Boden, der Abgrund ist hungrig — folge meiner Spur.',
  'story.beyond-day':
    'Hier gibt es keine Tage, nur die Stimme. Ein Vorstoß dauert bis zu {turns} Züge: länger — und die Stadt zahlt mit Bedrohung. Keine Evakuierung: nur vorwärts.',
  'story.sortie-1': 'Der erste Splitter der Stimme gehört uns. Damit hat sie nicht gerechnet. Der nächste Vorstoß geht tiefer.',
  'story.sortie-2':
    'Du gehst über mein Land, Mensch, und schneidest meine Stimme in Stücke. Noch einer — und ich komme dir selbst entgegen.',
  'story.sortie-3':
    'Der dritte Splitter gehört uns — die Quelle ist offen. Dort ist der Avatar der Stimme, seine Welle trifft jeden, den er sieht: Versteckt euch hinter Kristallen.',
  'story.sortie-lost':
    'Der Abgrund hat den Vorstoß genommen, die Stadt zahlte mit Bedrohung. Auch ich kam einst allein zurück. Ruhen wir — und wieder vorwärts.',
  'story.finale-lost':
    'Mein Avatar hat standgehalten, und deine Stadt zittert. Komm zurück, Mensch: Die Quelle läuft nicht weg. Ich auch nicht.',
  'story.victory-3':
    'Der Avatar ist gefallen, und die Stimme schweigt. Zum ersten Mal seit Jahren ist es drüben still. Gehen wir nach Hause, Rubizh.',
  'story.betrayal':
    'Der Riss sollte schweigen, doch jemand ruft ihn wieder. Ein Kult hält Riten in den Bezirken, geführt von einem Vorsteher. Stör die Riten: Jeder hinterlässt eine Spur.',
  'story.betrayal-clue':
    'Die Spur entlastet {from}. Verdächtig: {list}. Liegen wir falsch, ist der Bezirk gekränkt und die Bedrohung wächst.',
  'story.betrayal-exposed':
    'Ja, ich bin es. Die Stadt verrottet, und der Riss gibt ihr ein neues Herz. Drei Kreise brennen schon — versuch, rechtzeitig zu kommen.',
  'story.accuse-wrong': 'Ich? Ich halte meinen Bezirk, während du Feinde unter den Eigenen suchst. Das vergessen die Leute nicht.',
  'story.betrayal-finale-lost': 'Du kommst zu spät. Das Ritual nährt sich von der Angst der Stadt, und morgen fange ich von vorn an.',
  'story.victory-4':
    'Die Kreise sind zerstört; ohne Anführer zerfällt der Kult. Die Stadt hat ein zweites Mal gehalten — diesmal gegen die eigenen Leute.',
  'story.siege':
    'Du hast meinen Avatar getötet, aber nicht mich. Zehn Tage lang schlage ich auf deine Stadt ein — Bezirk für Bezirk, bis zu deinem Knoten.',
  'story.siege-assault': 'Der Riss kommt zum Knoten selbst. Haltet Geschütztürme und Gänge: Ohne die Basis hält die Stadt nicht stand.',
  'story.last-stand': 'Der zehnte Tag. Alles, was von mir übrig ist — gegen deinen Knoten.',
  'story.last-stand-lost': 'Dein Knoten bekommt Risse, und die Stadt hört mich. Morgen komme ich wieder.',
  'story.victory-5': 'Zehn Tage — und die Stadt steht. Der Riss hat sich an unseren Mauern erschöpft. Die Stadt hält, Rubizh.',
  'storyVar.third-goal.curator':
    'Lebende von drüben! Jarema erinnert sich noch an die erste Expedition — also auch an mich. Ich bin Myroslawa. Hier lügt der Boden, der Abgrund ist hungrig: Folge meiner Spur.',
  'storyVar.third-goal.technomancer':
    'Lebende von drüben! Deine Runen sind Sorjanas Werk, ich erkenne sie beim Berühren. Ich bin Myroslawa, von der ersten Expedition. Folge meiner Spur: Der Abgrund ist hungrig.',
  'storyVar.sortie-1.assault':
    'Du schlägst zu wie ein Rammbock — damit hat die Stimme nicht gerechnet. Der erste Splitter gehört uns. Tiefer: Lass die Stürmer nicht in den Abgrund rennen.',
  'storyVar.sortie-1.watch':
    'Deine Scharfschützen sehen durch das Dunkel von drüben — damit hat die Stimme nicht gerechnet. Der erste Splitter gehört uns. Tiefer — bleib in Lauerstellung.',
  'storyVar.sortie-1.techno':
    'Deine Technomagie singt hier anders: Wunden heilen, Runen leuchten heller. Der erste Splitter gehört uns. Als Nächstes — tiefer.',
  'storyVar.victory-3.rift':
    'Der Avatar ist gefallen, und die Stimme schweigt. Wer mit dir gehandelt hat, sagt nichts mehr: Es gibt keinen Handel. Gehen wir nach Hause, Rubizh.',
  'storyVar.victory-3.squad':
    'Der Avatar ist gefallen, und die Stimme schweigt. Dein Trupp hat seinen Eid bis zum letzten Kampf gehalten — ich führe keine Expedition heim, sondern eine Bruderschaft.',
  'sc.accuseWait': 'Auf Spuren warten',
  'sc.accuse': 'Beschuldigen: {name} (bei Irrtum −{trust} Vertrauen, +{threat} Bedrohung)',
  'sc.next': 'Weiter',
  'sc.callsign': '„{c}“',
  'sc.squad': 'Trupp von Rubizh',
  'sc.poor': 'Zu wenig Credits: {n} Cr. nötig.',
  'sc.threatUp': '+{n} Bedrohung',
  'sc.trustDown': '−{n} Vertrauen',
  'sc.pactDay': '+{a} pro Tag statt +{b}',
  'doctrine.name.assault': 'Sturm',
  'doctrine.name.watch': 'Lauerstellung',
  'doctrine.name.techno': 'Technomagie',
  'doctrine.tier1.assault': 'Stürmer +{ap} AP pro Zug',
  'doctrine.tier1.watch': 'Scharfschützen und „Nadel“ +{accuracy}\u00A0% Treffsicherheit',
  'doctrine.tier1.techno': '„Feldhilfe“ +{aid} HP',
  'doctrine.tier2.assault': '„Bö“ +{accuracy}\u00A0% Treffsicherheit',
  'doctrine.tier2.watch': 'Lauerstellung des Trupps mit Treffsicherheit ×{watch} statt ×{base}',
  'doctrine.tier2.techno': 'ein Sanitäter ohne Gel bekommt Gel für jeden Kampf',
  'sc.patron.west': 'Hafen: Waren der Schmiede −{pct}\u00A0%',
  'sc.patron.north': 'Türme: Radar +{n}',
  'sc.patron.east': 'Industriegebiet: Warteschlange der Schmiede −{pct}\u00A0%',
  'sc.patron.south': 'Elendsviertel: Anwerben −{pct}\u00A0%',
  'sc.patronLoss': '×{x}',
  'sc.deal': 'Abmachung: +{gain} Vertrauen {a}, −{loss} Vertrauen {b}',
  'sc.dealRefuse': 'Ablehnen',
  'regionGen.west': 'des Hafens',
  'regionGen.north': 'der Türme',
  'regionGen.east': 'des Industriegebiets',
  'regionGen.south': 'des Elendsviertels',
  'sc.ally.west': 'Bündnis mit dem Hafen: Rabatt der Schmiede bei jedem Vertrauen',
  'sc.ally.north': 'Bündnis mit den Türmen: Radar +1 bei jedem Vertrauen',
  'sc.ally.east': 'Bündnis mit dem Industriegebiet: schnellere Schmiede bei jedem Vertrauen',
  'sc.ally.south': 'Bündnis mit dem Elendsviertel: billigeres Anwerben bei jedem Vertrauen',
  'dec.doctrine': 'Doktrin: „{d}“ {tier}',
  'dec.doctrineTip': 'Doktrin „{d}“: {bonus}',
  'dec.doctrineTip2': '; zweite Stufe — {bonus}',
  'dec.oath': 'Eid des Trupps',
  'dec.oathTip': 'Eid des Trupps: Trophäen ×{n} pro Feind',
  'dec.curatorTip': 'Zuschuss +{pct}\u00A0%',
  'dec.technoTip': 'Unterhalt der Technomanten −{pct}\u00A0%',
  'dec.riftTip': 'ab Bedrohung {floor} +{a} pro Tag statt +{b}',
  'dec.head': 'Führung {region}',
  'dec.headTip': 'Bonus des Bezirks bei jedem Vertrauen',
  'dec.headOut': ' (Bezirk ausgeschieden — nicht aktiv)',
  'dec.allies': 'Verbündete: {list}',
};

// п55.5а (Т.530, ADR-0301 п. 4, 8–9): сюжетні картки, віхи, мовці, доктрини, покровитель, угоди й союзи районів,
// рішення партії англійською — за глосарієм `docs/design/glossary-en.md` (мовці — транслітом з посадою, «Рубіж» —
// Rubizh, назви режимів і предметів — у “…”). Текст картки — до 200 символів, як українською (тест).

import type { Dict } from '../../i18n';
import type { STORY_UK } from '../uk/story';

export const STORY_EN: Dict<typeof STORY_UK> = {
  'speaker.curator.name': 'Yarema',
  'speaker.curator.role': 'Curator of Rubizh',
  'speaker.technomancer.name': 'Zoriana',
  'speaker.technomancer.role': 'Chief Technomancer',
  'speaker.west.name': 'Boatswain Hnat',
  'speaker.west.role': 'Head of the Port',
  'speaker.north.name': 'Councillor Ilona',
  'speaker.north.role': 'Head of the Spires',
  'speaker.east.name': 'Foreman Ostap',
  'speaker.east.role': 'Head of the Industrial Zone',
  'speaker.south.name': 'Old Hanna',
  'speaker.south.role': 'Head of the Slums',
  'speaker.rift.name': 'Voice of the Rift',
  'speaker.rift.role': 'The Rift',
  'speaker.guide.name': 'Myroslava',
  'speaker.guide.role': 'Guide of the first expedition',
  'story.start':
    'The Rift has torn open over the bay again. Rubizh is the city’s last line. Listen to the sensor grid, gather a squad and find the way to the Gate.',
  'story.first-probe':
    'The grid has caught the first Rift probe. Scramble an interceptor and shoot it down before it drops demons — then the squad goes to the crash site.',
  'story.first-win':
    'First victory — the city has seen that the Rift can be beaten. The districts sent their thanks; decide how to spend it.',
  'storyLabel.first-win.0': 'Credits: +100',
  'storyLabel.first-win.1': 'Node seals: −3 threat',
  'story.rift-anatomy':
    'The Rift is not a hole but a seam, and runes hold it. Next, the bearing: find where the seam is thinnest — the Gate is there.',
  'story.gate-bearing':
    'We have the bearing: the Gate is under the bay, and the grid sees further. The Spires want to buy the data — or we put credits into screens and the Rift quiets.',
  'storyLabel.gate-bearing.0': 'Bearing screens: −100 cr, −3 threat',
  'storyLabel.gate-bearing.1': 'Sell the bearing to the Spires: +100 cr, +3 threat',
  'story.gate-key':
    'The Gate Key is ready — now the squad can pass through the seal. Gather your best: the moment the Gate opens, storm it.',
  'story.gate-open': 'The Gate is open, human. Come in — beyond it waits everything you have killed. I am in no hurry. You are.',
  'story.victory':
    'The Gate has fallen, and the sky over the bay is quiet for the first time. The city breathes. But the Rift is a seam, not a wound: watch the grid.',
  'story.second-goal':
    'The Gate has fallen, but the Rift’s seams remain in every district. Close the seals in the Port, the Spires, the Industrial Zone and the Slums — then we reach its Heart.',
  'story.heart-open': 'You stitched my seams, human. Only the Heart is left — and it beats. Come. I am waiting.',
  'story.victory-2':
    'The Rift Heart has gone dark. Over the bay is a silence the city has not heard in years. Rubizh has held — now it is simply home.',
  'story.threat-20': 'Do you hear me? The Rift is growing. From now on, help will come to my servants in battle.',
  'story.threat-40':
    'My champions already lead the broods. The Slums’ dealers will pay for Rift shards… if you are not afraid I will notice.',
  'storyLabel.threat-40.0': 'Strengthen the seals: −100 cr, −3 threat',
  'storyLabel.threat-40.1': 'Sell the shards: +100 cr, +3 threat',
  'story.threat-60': 'I see your burrow under the Spires. My servants are already looking for the way in — keep your turrets ready.',
  'story.threat-75': 'Another assault. Your walls are cracking, human, and my servants do not tire.',
  'story.threat-90': 'A little more and the city is mine. The last assault is already on its way to you.',
  'story.incident-west': 'Demons between the containers, people trapped. The Port remembers who came to help.',
  'storyOffer.incident-west': 'We can chip in for the node — or the node for us.',
  'storyLabel.incident-west.0': 'Help the Port: −100 cr, +10 trust',
  'storyLabel.incident-west.1': 'Take the Port’s contribution: +100 cr, −10 trust',
  'story.bonus-lost-west': 'The Port does not trust you as it did. Until you win the trust back, no discount for the Forge.',
  'story.bonus-back-west': 'The Port is with you again — the Forge gets its discount back.',
  'story.out-west': 'The Port shuts its gates. From here on you are alone, Rubizh. No subsidy, no discount.',
  'story.seal-west': 'The seam over the docks is stitched. The Port sleeps soundly again — thank you, Rubizh.',
  'story.incident-north':
    'The Spires do not tolerate disorder, and we have demons between the towers. Clear them quietly — and the Spires will remember.',
  'storyOffer.incident-north': 'The council can fund the node — or the node the council.',
  'storyLabel.incident-north.0': 'Help the Spires: −100 cr, +10 trust',
  'storyLabel.incident-north.1': 'Take the Spires’ contribution: +100 cr, −10 trust',
  'story.bonus-lost-north': 'The council doubts Rubizh. Our tower no longer boosts your radar — without it, it is shorter.',
  'story.bonus-back-north': 'The council trusts Rubizh again: our tower boosts your radar.',
  'story.out-north': 'The Spires leave the agreement. No subsidy, no tower — the radar is yours alone now.',
  'story.seal-north': 'The Rift between the towers is closed. The council will record it — and remember.',
  'story.incident-east': 'Demons in the workshops, the shift trapped. Get the people out — and my workshops will work for you.',
  'storyOffer.incident-east': 'The workshops can chip in for the node — or the node for the workshops.',
  'storyLabel.incident-east.0': 'Help the Industrial Zone: −100 cr, +10 trust',
  'storyLabel.incident-east.1': 'Take the Industrial Zone’s contribution: +100 cr, −10 trust',
  'story.bonus-lost-east': 'The workshops grumble: Rubizh has forgotten us. Until there is trust, the Forge turns its gears alone.',
  'story.bonus-back-east': 'The workshops are with you again — the Forge works faster.',
  'story.out-east': 'The Industrial Zone puts out its furnaces for Rubizh. No subsidy, no hands of ours in the Forge.',
  'story.seal-east': 'The seam over the workshops is stitched. The furnaces burn for people, not for demons.',
  'story.incident-south': 'Demons under the overpasses, and our children are there. The Slums forget neither kindness nor betrayal.',
  'storyOffer.incident-south': 'The Slums can chip in for the node — or the node for the Slums.',
  'storyLabel.incident-south.0': 'Help the Slums: −100 cr, +10 trust',
  'storyLabel.incident-south.1': 'Take the Slums’ contribution: +100 cr, −10 trust',
  'story.bonus-lost-south': 'The Slums no longer send you people cheap. Trust here is won back with deeds.',
  'story.bonus-back-south': 'The Slums are with you again — our people join the squad for less pay.',
  'story.out-south': 'The Slums close their doors to Rubizh. No subsidy, no people of ours.',
  'story.seal-south': 'Quiet under the overpasses — the seam is closed. The Slums will not forget who came.',
  'story.first-rank': '{callsign}: I am a fighter now, not a recruit. It will get better, I promise.',
  'story.first-death': 'We have lost {callsign} ({name}). Rubizh’s first loss — the callsign will stay on the node’s wall.',
  'story.first-veteran': '{callsign}: “Veteran”. I do not count the demons behind me. I count those beside me.',
  'story.ally-science':
    'The autopsy showed the Rift can be studied. The city funds the node — I will win a bigger subsidy, or Zoriana takes the lab and cuts costs. Not both.',
  'storyLabel.ally-science.0': 'Yarema: subsidy +{allowance} %',
  'storyLabel.ally-science.1': 'Zoriana: technomancer upkeep −{salary} %',
  'story.ally-pact':
    'Human, I offer a deal: I hold back my servants — the threat will grow slower. Or your fighters swear to take double trophies from my servants. Choose.',
  'storyLabel.ally-pact.0': 'Pact with the Voice: from threat {floor}, +{pactDay} a day instead of +{threatDay}',
  'storyLabel.ally-pact.1': 'Squad oath: trophies ×{trophy}',
  'story.ally-district':
    'Trust in {a} is wavering. Become our ally — the district bonus will hold at any trust. The head of {b} asks the same. Choose one.',
  'story.doctrine':
    'Three victories — the squad has found its style. Choose a doctrine: it stays with you to the end, the other two are gone.',
  'storyLabel.doctrine.0': 'Assault: assault fighters +{ap} AP per turn',
  'storyLabel.doctrine.1': 'Overwatch: snipers and the ‘Needle’ +{accuracy} % accuracy',
  'storyLabel.doctrine.2': 'Technomagic: ‘Field Aid’ +{aid} HP',
  'story.doctrine-2': 'The Gate has fallen — the “{d}” doctrine grows with the squad. Second tier: {bonus}.',
  'story.patron':
    'The district heads compete for Rubizh’s patronage. The chosen one gives a double bonus, the rest will take offence: their trust losses ×1.5. Forever.',
  'story.deal-1':
    'Trust in {a} has sagged. Back us — we will rise, and the head of {b} will give up their share. That is how business is done here.',
  'story.deal-2':
    'Once again, the {A}: people are waiting for a sign from Rubizh. Give us the share of {b} — we will repay you with trust.',
  'story.third-goal':
    'The living from the other side! I am Myroslava, the last of Rubizh’s first expedition. Here the ground lies and the abyss is hungry — follow my trail.',
  'story.beyond-day':
    'There are no days here, only the Voice. A sortie lasts up to {turns} turns: longer — and the city behind you pays in threat. No evacuation: only forward.',
  'story.sortie-1': 'The first shard of the Voice is ours. It did not expect that. The next sortie goes deeper.',
  'story.sortie-2': 'You walk my land, human, and cut my voice to pieces. One more — and I will come out to meet you myself.',
  'story.sortie-3':
    'The third shard is ours — the source has opened. The Avatar of the Voice is there, and its wave strikes everyone it sees: hide behind the crystals.',
  'story.sortie-lost':
    'The abyss took the sortie, and the city paid in threat. I too once came back alone. Let us rest — and forward again.',
  'story.finale-lost': 'My Avatar stood, and your city trembles. Come back, human: the source is going nowhere. Neither am I.',
  'story.victory-3':
    'The Avatar has fallen, and the Voice is silent. For the first time in years it is quiet beyond. Let us go home, Rubizh.',
  'story.betrayal':
    'The Rift was meant to be silent, but someone is calling it again. A cult holds rites in the districts, led by one of the heads. Disrupt the rites: each leaves a trail.',
  'story.betrayal-clue': 'The trail lifts suspicion {from}. Suspects: {list}. If we miss, the district takes offence and the threat grows.',
  'story.betrayal-exposed':
    'Yes, it is me. The city is rotting, and the Rift will give it a new heart. Three circles already burn — try to make it in time.',
  'story.accuse-wrong': 'Me? I hold my district while you hunt for enemies among your own. People will not forget this.',
  'story.betrayal-finale-lost': 'You are too late. The ritual feeds on the city’s fear, and tomorrow I will begin again.',
  'story.victory-4':
    'The circles are destroyed; without its leader the cult will scatter. The city has held a second time — and this time against its own.',
  'story.siege': 'You killed my Avatar, but not me. For ten days I will strike your city — district by district, all the way to your node.',
  'story.siege-assault':
    'The Rift is coming for the node itself. Hold the turrets and corridors: without the base the city will not stand.',
  'story.last-stand': 'The tenth day. All that is left of me — against your node.',
  'story.last-stand-lost': 'Your node is cracking, and the city hears me. Tomorrow I will come again.',
  'story.victory-5': 'Ten days — and the city stands. The Rift has spent itself against our walls. The City Holds, Rubizh.',
  'storyVar.third-goal.curator':
    'The living from the other side! Yarema still remembers the first expedition — so he remembers me too. I am Myroslava. Here the ground lies, the abyss is hungry: follow my trail.',
  'storyVar.third-goal.technomancer':
    'The living from the other side! Your runes are Zoriana’s work, I know them by touch. I am Myroslava, of the first expedition. Follow my trail: the abyss is hungry.',
  'storyVar.sortie-1.assault':
    'You hit like a battering ram — the Voice did not expect that. The first shard is ours. Deeper next: do not let the assault fighters charge into the abyss.',
  'storyVar.sortie-1.watch':
    'Your snipers see through the dark of the other side — the Voice did not expect that. The first shard is ours. Deeper next, keep the overwatch.',
  'storyVar.sortie-1.techno':
    'Your technomagic sings differently here: wounds heal, runes shine brighter. The first shard is ours. Next — deeper.',
  'storyVar.victory-3.rift':
    'The Avatar has fallen, and the Voice is silent. The one who bargained with you will say no more: there is no deal. Let us go home, Rubizh.',
  'storyVar.victory-3.squad':
    'The Avatar has fallen, and the Voice is silent. Your squad kept its oath to the last fight — I lead home not an expedition but a brotherhood.',
  'sc.accuseWait': 'Wait for trails',
  'sc.accuse': 'Accuse: {name} (−{trust} trust, +{threat} threat if wrong)',
  'sc.next': 'Next',
  'sc.callsign': '“{c}”',
  'sc.squad': 'Rubizh squad',
  'sc.poor': 'Not enough credits: {n} cr needed.',
  'sc.threatUp': '+{n} threat',
  'sc.trustDown': '−{n} trust',
  'sc.pactDay': '+{a} a day instead of +{b}',
  'doctrine.name.assault': 'Assault',
  'doctrine.name.watch': 'Overwatch',
  'doctrine.name.techno': 'Technomagic',
  'doctrine.tier1.assault': 'assault fighters +{ap} AP per turn',
  'doctrine.tier1.watch': 'snipers and the ‘Needle’ +{accuracy} % accuracy',
  'doctrine.tier1.techno': '‘Field Aid’ +{aid} HP',
  'doctrine.tier2.assault': '‘Squall’ +{accuracy} % accuracy',
  'doctrine.tier2.watch': 'squad overwatch at accuracy ×{watch} instead of ×{base}',
  'doctrine.tier2.techno': 'a medic without a medkit gets one for every battle',
  'sc.patron.west': 'Port: Forge goods −{pct} %',
  'sc.patron.north': 'Spires: radar +{n}',
  'sc.patron.east': 'Industrial Zone: Forge queue −{pct} %',
  'sc.patron.south': 'Slums: hiring −{pct} %',
  'sc.patronLoss': '×{x}',
  'sc.deal': 'Deal: +{gain} trust with {a}, −{loss} trust with {b}',
  'sc.dealRefuse': 'Refuse',
  'regionGen.west': 'the Port',
  'regionGen.north': 'the Spires',
  'regionGen.east': 'the Industrial Zone',
  'regionGen.south': 'the Slums',
  'sc.ally.west': 'Alliance with the Port: Forge discount at any trust',
  'sc.ally.north': 'Alliance with the Spires: radar +1 at any trust',
  'sc.ally.east': 'Alliance with the Industrial Zone: faster Forge at any trust',
  'sc.ally.south': 'Alliance with the Slums: cheaper hiring at any trust',
  'dec.doctrine': 'Doctrine: “{d}” {tier}',
  'dec.doctrineTip': '“{d}” doctrine: {bonus}',
  'dec.doctrineTip2': '; second tier — {bonus}',
  'dec.oath': 'Squad oath',
  'dec.oathTip': 'Squad oath: trophies ×{n} per enemy',
  'dec.curatorTip': 'subsidy +{pct} %',
  'dec.technoTip': 'technomancer upkeep −{pct} %',
  'dec.riftTip': 'from threat {floor}, +{a} a day instead of +{b}',
  'dec.head': 'head of {region}',
  'dec.headTip': 'district bonus at any trust',
  'dec.headOut': ' (district has left — not active)',
  'dec.allies': 'Allies: {list}',
};

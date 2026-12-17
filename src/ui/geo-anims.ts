// src/ui/geo-anims.ts — подія геосцени → кадри черги анімацій геосцени (П7.5, ADR-0032; П14.5; п59.4, ADR-0314 п. 6).
// Суто відображення: дії ядра вже застосовані, лог лише читається, geo.rng не витягується (ADR-0029).
// Трасер перехоплювача — холодний блакит (колір гравця), трасер зонда — розпечений оранж (колір прибульців); куля
// летить між поточними позиціями машини й зонда у клітинках геосцени. п59.4: і промахи (трасер без спалаху), спалах
// збиття, посадка виявленого зонда (кільця й пил), плавний політ машини з хвостом (intercept_move).
// П14.5: intercept_move → хвіст траєкторії з подій intercept_move у логу; дублікат хвоста в черзі (кроки одного
// прогону дають однакові точки) — coalesce.

import { geoTrailPoints, makeGeoFxAnim, makeGeoTrailAnim, makeTracerAnim, type Anim } from '../core/render-core';
import { WORLD_W, type GeoEvent } from '../core/geo';
import { fighterInBattle } from '../core/intercept';
import type { Party } from '../core/save';
import type { Vec2 } from '../core/combat';
import type { BriefTarget } from './loadout';

export function geoEventAnims(p: Party, e: GeoEvent, queued: readonly Anim[]): Anim[] {
  if (e.type === 'probe_shot_down') return [makeGeoFxAnim('downed', e.pos)];
  if (e.type === 'probe_landed') {
    // туман (ADR-0006): посадку невиявленого зонда не показуємо
    return p.geo.probes.some((u) => u.id === e.probeId && u.detected) ? [makeGeoFxAnim('landed', e.pos)] : [];
  }
  if (e.type === 'intercept_move') {
    // хвіст — машини, що рухалась останньою (geoTrailPoints); кроки інших машин у тому самому прогоні — без кадру
    let i = p.geo.log.length - 1;
    while (i >= 0 && p.geo.log[i].type !== 'intercept_move') i--;
    if (i >= 0 && (p.geo.log[i] as { fighter?: number }).fighter !== (e as { fighter?: number }).fighter) return [];
    const points = geoTrailPoints(p.geo.log);
    const last = queued.at(-1);
    const same =
      last !== undefined &&
      last.kind === 'gtrail' &&
      last.points.length === points.length &&
      last.points.every((q, i) => q.x === points[i]?.x && q.y === points[i]?.y);
    if (same) return [];
    // з одним перехоплювачем подія без поля `fighter` (п19.3) — це він
    const id = (e as { fighter?: number }).fighter ?? (p.intercept.fighters.length === 1 ? p.intercept.fighters[0].id : undefined);
    return [makeGeoTrailAnim(points, id === undefined ? undefined : { fighter: id, from: e.from })];
  }
  if (e.type === 'fighter_returned') {
    // #1015: повернення в ангар у ядрі миттєве (ADR-0032) — на мапі машина летить додому від останньої точки погоні
    const tagOf = (x: GeoEvent): number | undefined => (x as { fighter?: number }).fighter;
    let from: Vec2 | undefined;
    // від самої події назад — до попереднього повернення цієї машини (кроки давнішої погоні не беремо)
    const at = p.geo.log.lastIndexOf(e);
    for (let i = (at < 0 ? p.geo.log.length : at) - 1; i >= 0 && from === undefined; i--) {
      const x = p.geo.log[i];
      if (tagOf(x) !== tagOf(e)) continue;
      if (x.type === 'fighter_returned') break;
      if (x.type === 'intercept_move') from = x.to;
      else if (x.type === 'intercept_engage') from = x.pos;
    }
    const id = tagOf(e) ?? (p.intercept.fighters.length === 1 ? p.intercept.fighters[0].id : undefined);
    if (from === undefined || id === undefined || (from.x === e.pos.x && from.y === e.pos.y)) return [];
    // світ замкнений по X (погоня — найкоротшим шляхом через шов): додому — теж найкоротшим, за край мапи
    const dx = from.x - e.pos.x;
    const start = Math.abs(dx) > WORLD_W / 2 ? { x: from.x - Math.sign(dx) * WORLD_W, y: from.y } : from;
    return [makeGeoTrailAnim([start, e.pos], { fighter: id, from: start })];
  }
  if (e.type !== 'intercept_round' || e.choice === 'відступ') return [];
  const probe = p.geo.probes.find((u) => u.id === p.intercept.activeProbeId);
  if (!probe) return [];
  const fpos = (fighterInBattle(p.intercept) ?? p.intercept.fighters[0]).pos; // п19.3: той, хто в бою
  return [
    makeTracerAnim('player', { ...fpos }, { ...probe.pos }, e.fighterHit),
    makeTracerAnim('alien', { ...probe.pos }, { ...fpos }, e.probeHit),
  ];
}

// #1015 (відгук власника 17.12: «після перехоплення різко стрибає на базу і летить ще раз»): кадри черги, що вже не
// відповідають стану після події. Крок машини — скан-радар тіку (не чекати за ним 1200 мс, політ іде за станом);
// повернення в ангар (миттєве, ADR-0032) — політ цієї машини, що ще в черзі. null — нічого не прибирати.
export function staleGeoAnims(p: Party, e: GeoEvent): ((a: Anim) => boolean) | null {
  if (e.type === 'intercept_move') return (a) => a.kind === 'gscan';
  if (e.type !== 'fighter_returned') return null;
  const id = (e as { fighter?: number }).fighter ?? (p.intercept.fighters.length === 1 ? p.intercept.fighters[0].id : undefined);
  return (a) => a.kind === 'gtrail' && a.fly !== undefined && (id === undefined || a.fly.fighter === id);
}

// п59.4 (ADR-0314 п. 20): клітинка посадки місії з мапи — зонд, інцидент, «Обряд», «Штурм району»; інші місії (оборона
// бази, Брама, «Серце», фінали) — без вильоту (undefined)
export function missionCell(p: Party, target: BriefTarget): Vec2 | undefined {
  if (target.kind === 'probe') return p.geo.probes.find((u) => u.id === target.probeId)?.pos;
  if (target.kind === 'incident') return p.campaign.incidents.list.find((i) => i.id === target.incidentId)?.pos;
  if (target.kind === 'rite') return p.campaign.betrayal?.rite?.pos;
  if (target.kind === 'storm') return p.campaign.siege?.storm?.pos;
  return undefined;
}

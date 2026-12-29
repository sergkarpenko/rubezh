// Т.218: сценарії для перевірки — кожна віха досягається з фіксованого сіду, сейв розбирається,
// стан після завантаження — та сама віха; збірка детермінована (ADR-0003).
import { describe, expect, it } from 'vitest';
import { geoDay } from './geo';
import { canEnterBetrayal } from './betrayal';
import { canEnterSiege } from './siege';
import { serializeParty } from './save';
import { createAssault } from './assault';
import { readySoldiers } from './squad';
import { SORTIES, canEnterThirdGoal, enterThirdGoal, finaleOpen, sortieOpen } from './third-goal';
import { SCENARIOS, aceEngages, buildScenarioSave, landedKinds, scenarioParty, scenarioSave, type ScenarioId } from './scenarios';

describe('Т.218: сценарії для перевірки (SCENARIOS)', () => {
  it('одинадцять віх з унікальними id, назвою й описом (п30.7 — «Після «Серця»», п30.10 — «Перед джерелом», Т.623 — «Уламок», «Ас», «Зрада чи облога», Т.804 — «Заслін»)', () => {
    expect(SCENARIOS.map((s) => s.id)).toEqual([
      'kinds',
      'shard',
      'arsenal',
      'assault',
      'gate',
      'edge',
      'ace',
      'heart',
      'source',
      'avatar',
      'cordon', // останньою, як на макеті картки п84.1 (вибір 3)
    ]);
    for (const s of SCENARIOS) {
      expect(s.title.length).toBeGreaterThan(0);
      expect(s.desc.length).toBeGreaterThan(0);
    }
  });

  // доба в описі — з факту збірки (скан Т.218), щоб опис не розійшовся з правилами
  it.each(SCENARIOS.map((s) => [s.id, s] as const))(
    '%s: віха справджується в завантаженій партії, доба — як в описі',
    (_id, s) => {
      const p = scenarioParty(s.id);
      expect(s.until(p)).toBe(true);
      expect(p.campaign.status).toBe(s.id === 'heart' || s.id === 'avatar' ? 'перемога' : 'триває'); // п30.7: віха — сама перемога над «Серцем» (Т.623 — над Аватаром)
      expect(s.desc).toContain(`(${geoDay(p.geo)}-`);
    },
    30_000
  ); // п30.7: «Після «Серця»» — ≈ 1,2 с збірки локально, під покриттям ×3–4

  it('п30.7: «Після «Серця»» — «Грати далі» веде в третю мету, перша вилазка відкрита', () => {
    const p = scenarioParty('heart');
    expect(canEnterThirdGoal(p.campaign)).toBe(true);
    enterThirdGoal(p);
    expect(sortieOpen(p)).toBe(true);
  }, 30_000);

  it('п30.10: «Перед джерелом» — усі вилазки виграно, фінал відкритий, третьої перемоги ще немає', () => {
    const p = scenarioParty('source');
    expect(p.campaign.third?.sorties).toBe(SORTIES);
    expect(finaleOpen(p)).toBe(true);
    expect(p.campaign.third?.score).toBeUndefined();
    expect(p.campaign.second?.score).toBeDefined();
  }, 30_000);

  it('Т.623: «Зрада чи облога» — обидві кнопки входу доступні; «Уламок і Мерехтун» — інцидент «Уламок»; «Ас у повітрі» — ціль погоні є', () => {
    const a = scenarioParty('avatar');
    expect(canEnterBetrayal(a.campaign) && canEnterSiege(a.campaign)).toBe(true);
    expect(a.campaign.third?.victoryDay).toBe(geoDay(a.geo));
    const s = scenarioParty('shard');
    expect(s.campaign.incidents.list.filter((i) => i.type === 'уламок')).toHaveLength(1);
    const c = scenarioParty('cordon'); // Т.804: інцидент один — головна кнопка «Операцій» веде саме в нього
    expect(c.campaign.incidents.list.map((i) => i.type)).toEqual(['заслін']);
    expect(readySoldiers(c.roster).length).toBeGreaterThanOrEqual(5);
    // аудит PR #1079: головна «Перехопити» піднімає Аса, і погоня доходить до повітряного бою (не до посадки зонда)
    expect(aceEngages(scenarioParty('ace'))).toBe(true);
  }, 30_000);

  it('детерміновано: два виклики — той самий сейв; сейв — повна партія (серіалізація назад — той самий рядок)', () => {
    const a = scenarioSave('gate');
    expect(scenarioSave('gate')).toBe(a);
    expect(serializeParty(scenarioParty('gate'))).toBe(a);
  }, 30_000); // три збірки сценарію: локально ≈ 1,3 с, у preview / build — повільніше ×4 (268 (к))

  it('аудит PR #535: «Нові типи ворогів» — у місії справді три типи з големом і оком; «Штурм бази» — чотири типи на полі (п59.2; до п59.2 — три)', () => {
    const k = landedKinds(scenarioParty('kinds'));
    expect(k.some((s) => s.size === 3 && s.has('golem') && s.has('eye'))).toBe(true);
    const p = scenarioParty('assault');
    const storm = createAssault(p, { squad: readySoldiers(p.roster).slice(0, 3) });
    // п29.2 (ADR-0236): чотирьох типів Фази 17 разом у штурмі за 60 діб немає в жодного сіду — опис «три типи»;
    // п59.2 (ADR-0314): сід 62 — чотири типи на полі, опис «чотири типи»
    expect(new Set(storm.state.units.filter((u) => u.side === 'alien').map((u) => u.kind ?? 'demon')).size).toBe(4);
  });

  it('невідомий сценарій — помилка українською', () => {
    expect(() => scenarioSave('казус' as ScenarioId)).toThrow('Невідомий сценарій: казус');
  });

  it('віхи немає до горизонту (зміна правил чи бота) — помилка з назвою сценарію', () => {
    const never = { ...SCENARIOS[0], title: 'Ніколи', until: () => false };
    expect(() => buildScenarioSave(never)).toThrow('Сценарій «Ніколи»: віхи не досягнуто за 60 діб');
  }, 30_000); // 60 діб бота: локально ≈ 1,3 с, preview / build на `3e18928` — понад 5 с (268 (к))
});

// п53.9 (Т.511; звіт архітектури 14.12, п. 5): мета бою — одне розмічене об'єднання замість необов'язкових полів
// режимів у GameState (rescue, anchor, defense + waves, hold + waves, escort, nest, sabotage, courier, voice, shard). Бій має
// одну мету або жодної (`objective` немає — зачистка, як у місії зонда, «Обряді», штурмі бази, «Брамі» й «Серці»);
// стан «і ескорт, і гніздо водночас» тип не дозволяє. Правила режимів — ті самі інтерфейси з combat.ts; сейв бою не
// зберігається (ADR-0026), тож формат сейва не змінюється.
// Не плутати з `Unit.objective` — прапорцем юніта-генератора «Оборони».
import type { AnchorRule, GameState, NestRule, ReinforceRule, SabotageRule, Vec2, VoiceRule } from './combat';

export type BattleObjective =
  // п23.5 (ADR-0196): «Порятунок» — скільки цивільних треба евакуювати для перемоги (missionOutcome)
  | { kind: 'rescue'; need: number }
  // п23.5: «Якір Розриву» — перемога, коли якір знищено
  | ({ kind: 'anchor' } & AnchorRule)
  // п29.4 (ADR-0238): «Оборона» — генератор (`id`) треба втримати `turns` ходів ворогів; хвилі — `waves`
  // (той самий механізм ⚑ і появи, що й підкріплення зонда, кожна хвиля — своє правило)
  | { kind: 'defense'; id: string; turns: number; waves: ReinforceRule[] }
  // п40.3 (ADR-0277 п. 6): «Остання оборона» облоги — тримати `turns` ходів ворогів, поки живий хоч один боєць чи турель
  | { kind: 'hold'; turns: number; waves: ReinforceRule[] }
  // п29.4 (ADR-0238): «Ескорт» — техномант (`id`, цивільний без зброї) має дійти до клітинки `zone` живим
  | { kind: 'escort'; id: string; zone: Vec2[] }
  // п29.5 (ADR-0239): «Гніздо» — перемога, коли матку вбито; правило виклику зграї — `NestRule`
  | ({ kind: 'nest' } & NestRule)
  // п33.4 (ADR-0265 п. 5): «Диверсія» — заряди і вибух; п36.7: фінал «Зірвати ритуал» (`ritual`)
  | ({ kind: 'sabotage' } & SabotageRule)
  // п51.2 (ADR-0291): «Кур'єр Розриву» — кур'єр (`id`) біжить до клітинок розлому `zone`: убитий — перемога, дійшов — поразка
  | { kind: 'courier'; id: string; zone: Vec2[] }
  // п30.8 (ADR-0253): фінал третьої мети — «Хвиля Голосу» Аватара
  | ({ kind: 'voice' } & VoiceRule)
  // п63.2 (ADR-0323 п. 5, 14–15): «Уламок Розриву» — уламок на клітинці `pos` (або в носія `carrier`); носій на клітинці
  // зони висадки `zone` — перемога
  | { kind: 'shard'; pos: Vec2; zone: Vec2[]; carrier?: string }
  // п70.2 (ADR-0333 п. 5, 14–15, 17): «Ретранслятор» — зона `zone` (перша клітинка — центр): `held` ходів ворогів поспіль у
  // ній був боєць загону й не було ворога, `need` — перемога; хвиля підкріплення — `waves`, як в «Обороні»
  | { kind: 'relay'; zone: Vec2[]; held: number; need: number; waves: ReinforceRule[] };

export type ObjectiveKind = BattleObjective['kind'];
export type ObjectiveOf<K extends ObjectiveKind> = Extract<BattleObjective, { kind: K }>;

// Мета бою цього режиму або undefined (інша мета чи зачистка).
export function objectiveOf<K extends ObjectiveKind>(state: Pick<GameState, 'objective'>, kind: K): ObjectiveOf<K> | undefined {
  const o = state.objective;
  return o?.kind === kind ? (o as ObjectiveOf<K>) : undefined;
}

// Хвилі ворогів мети бою («Оборона», «Остання оборона», «Ретранслятор»); в інших боях — порожньо.
export function objectiveWaves(state: Pick<GameState, 'objective'>): ReinforceRule[] {
  const o = state.objective;
  return o?.kind === 'defense' || o?.kind === 'hold' || o?.kind === 'relay' ? o.waves : [];
}

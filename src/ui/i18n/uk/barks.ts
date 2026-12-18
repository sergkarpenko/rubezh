// п61.2 (Т.594, ADR-0318 п. 1–3, 8): словник `uk` реплік бою — бійці загону (по 3 варіанти на подію), три боси
// і «Культист» (поява · половина HP чи поранення · загибель). Рядки — дослівно перелік картки п61.1
// (файли проєкту `t593/replies.md`); вибір варіанта — `src/ui/barks.ts`. Тип ключів задає цей файл.

import type { Entry } from '../../i18n';

export const BARKS_UK = {
  // бійці: влучив і вбив
  'bark.kill.0': 'Є!',
  'bark.kill.1': 'Мінус один.',
  'bark.kill.2': 'Чисто.',
  // бійці: промах
  'bark.miss.0': 'Мимо!',
  'bark.miss.1': 'Вертляве…',
  'bark.miss.2': 'Ще раз.',
  // бійці: поранений
  'bark.hurt.0': 'Зачепило!',
  'bark.hurt.1': 'Тримаюсь.',
  'bark.hurt.2': 'Пече!',
  // бійці: упав товариш
  'bark.fallen.0': 'Втрата!',
  'bark.fallen.1': 'Тримати стрій!',
  'bark.fallen.2': 'Прикрийте!',
  // бійці: підкріплення ворога
  'bark.reinforce.0': 'Їх більшає!',
  'bark.reinforce.1': 'Ще йдуть!',
  'bark.reinforce.2': 'Нові з Розриву!',
  // бійці: перемога
  'bark.win.0': 'Сектор чистий.',
  'bark.win.1': 'Відходимо.',
  'bark.win.2': 'Цього разу — ми.',
  // бійці: евакуація чи поразка
  'bark.retreat.0': 'Відступаємо!',
  'bark.retreat.1': 'На борт, швидко!',
  'bark.retreat.2': 'Не вийшло…',
  // Матка гнізда
  'bark.queen.appear': 'Діти мої, жеріть.',
  'bark.queen.half': "Гніздо пам'ятає.",
  'bark.queen.death': '…рій… замовк…',
  // Вартовий Серця
  'bark.warden.appear': 'Серце не віддам.',
  'bark.warden.half': 'Ти не пройдеш.',
  'bark.warden.death': "Серце… б'ється…",
  // Аватар Голосу
  'bark.avatar.appear': 'Слухайте Голос.',
  'bark.avatar.half': 'Голос гучнішає!',
  'bark.avatar.death': 'Тиша…',
  // Культист: половина HP — поранення (ADR-0318 п. 3)
  'bark.cultist.appear': 'Обряд не зупинити!',
  'bark.cultist.half': 'Нас більше, ніж видно.',
  'bark.cultist.death': 'Ритуал… живе…',
  // п62.5 (Т.610, ADR-0322 п. 7): пілот перехоплювача на полі перехоплення — по 3 варіанти (файл проєкту t606/pilot-lines.md)
  'bark.air.hit.0': 'Є влучання!',
  'bark.air.hit.1': 'Тримаю на прицілі.',
  'bark.air.hit.2': 'Дістав його!',
  'bark.air.miss.0': 'Мимо, заходжу ще.',
  'bark.air.miss.1': 'Вертлявий, гад.',
  'bark.air.miss.2': 'Не спіймав…',
  'bark.air.hurt.0': 'Мене зачепило!',
  'bark.air.hurt.1': 'Обшивка тріщить!',
  'bark.air.hurt.2': 'Тримаюся, тягну далі.',
  'bark.air.down.0': 'Зонд падає!',
  'bark.air.down.1': 'Мінус один над містом.',
  'bark.air.down.2': 'Чисте небо.',
  'bark.air.retreat.0': 'Виходжу з бою.',
  'bark.air.retreat.1': 'Розриваю контакт.',
  'bark.air.retreat.2': 'Іду на базу.',
} as const satisfies Readonly<Record<string, Entry>>;

// пR.2 (ADR-0037): спільний масштаб сітки шару UI — винесено з main.ts без змін.
// Використовують панелі (геосцена), бойовище і ввід (клік-математика).

export const GCELL = 48; // px на клітинку світу (16×9 → 768×432; WORLD_H 8→9 за фідбеком П14.8 — зона радара вписується точно)
export const BCELL = 48; // px на клітинку бойовища (20×20 → 960×960; П14.3 ADR-0068)

// Буфер канви бою — під розмір мапи (мапа «Брами» 24×24 → 1152×1152): без цього клітинки за 20-ю
// малювались поза канвою, і демонів там гравець не бачив. CSS вписує канву в те саме місце — більша мапа
// виходить дрібнішими клітинками, поле видно все. Повертає true, коли розмір змінився (вид поля скинути).
export function fitBattleCanvas(cv: { width: number; height: number }, map: { width: number; height: number }): boolean {
  const w = map.width * BCELL;
  const h = map.height * BCELL;
  if (cv.width === w && cv.height === h) return false;
  cv.width = w;
  cv.height = h;
  return true;
}

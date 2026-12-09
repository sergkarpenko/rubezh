// п39.2 (ADR-0276 п. 1; варіант Б): «Мета кампанії» — смугою над мапою. Згорнута смуга показує ланцюжок і рядок
// «Бракує»; клік по смузі (чи Enter / пробіл на рядках мети з клавіатури) розгортає всі рядки панелі — тексти ті самі,
// що в renderGoalPanel (src/ui/campaign-panel.ts). Перемикач для клавіатури й зчитувача — блок рядків #campaign-goal
// (заголовок h2 лишається заголовком). Стан розгортання — лише вигляд, у сейв не йде.
export function initGoalStrip(panel: HTMLElement, lines: HTMLElement): void {
  lines.tabIndex = 0;
  lines.setAttribute('role', 'button');
  const set = (open: boolean): void => {
    panel.classList.toggle('open', open);
    lines.setAttribute('aria-expanded', String(open));
  };
  set(false);
  panel.addEventListener('click', () => set(!panel.classList.contains('open')));
  lines.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    // аудит PR #748: пробіл без stopPropagation доходив до клавіші «До події» на document і рушив час
    e.preventDefault();
    e.stopPropagation();
    set(!panel.classList.contains('open'));
  });
}

// п39.2 (ADR-0276 п. 1; варіант Б): «Мета кампанії» — смугою над мапою. Згорнута смуга показує ланцюжок і рядок
// «Бракує»; тап (чи Enter / пробіл з клавіатури) по смузі розгортає всі рядки панелі — тексти ті самі, що в
// renderGoalPanel (src/ui/campaign-panel.ts). Стан розгортання — лише вигляд, у сейв не йде.
export function initGoalStrip(panel: HTMLElement): void {
  panel.tabIndex = 0;
  panel.setAttribute('role', 'button');
  const set = (open: boolean): void => {
    panel.classList.toggle('open', open);
    panel.setAttribute('aria-expanded', String(open));
  };
  set(false);
  panel.addEventListener('click', () => set(!panel.classList.contains('open')));
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    set(!panel.classList.contains('open'));
  });
}

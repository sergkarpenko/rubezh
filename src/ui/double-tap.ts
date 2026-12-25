// Подвійний тап по кнопці, що міняє одне вікно на інше: другий клік ліг би вже на нове вікно — перегорнув би картку, якої
// гравець не бачив, чи обрав би роль назавжди. Клік того самого місця одразу після першого не проходить (ADR-0358 п. 15).
const TAP_MS = 400;
const TAP_PX = 24;

export function guardDoubleTap(first: MouseEvent): void {
  if (first.detail === 0) return; // клавіатура й виклик .click()
  const next = (ev: MouseEvent): void => {
    const again =
      ev.detail > 0 &&
      ev.timeStamp - first.timeStamp < TAP_MS &&
      Math.hypot(ev.clientX - first.clientX, ev.clientY - first.clientY) < TAP_PX;
    if (again) {
      ev.stopImmediatePropagation();
      ev.preventDefault();
    } else document.removeEventListener('click', next, true);
  };
  document.addEventListener('click', next, true);
}

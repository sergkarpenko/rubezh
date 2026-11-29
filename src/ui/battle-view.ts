// п24.2 (ADR-0201, ADR-0200 п. 10; кандидат 185 (в)): бій у полі зору. В одноколонковій компоновці
// (телефон, iPad у портреті) після «Висадити загін» сторінка лишалась прокрученою там, де була кнопка
// місії, і поля бою не було видно. Початок бою — прокрутка до панелі бою (під липкою шапкою, якщо вона
// липне), коли поле не все у вікні; кінець бою — до заголовка «Геосцени» з рядком «Наступний крок»,
// лише якщо його не видно. Вікна, де бій і так у полі зору (сітка бою на комп'ютері), не прокручуються.

// висота шапки, що накриває верх вікна: липка (`position: sticky`) — її висота, інакше 0
function stickyTop(win: Window): number {
  const bar = win.document.getElementById('topbar');
  if (bar === null) return 0;
  return win.getComputedStyle(bar).position === 'sticky' ? bar.getBoundingClientRect().height : 0;
}

/** Викликати після перемикання фокусної зони: `inBattle` — щойно почався бій, інакше — щойно скінчився. */
export function keepBattleInView(win: Window, inBattle: boolean): void {
  const doc = win.document;
  if (inBattle) {
    const field = doc.getElementById('battle');
    const panel = doc.getElementById('battle-panel');
    if (field === null || panel === null) return;
    const top = stickyTop(win);
    const r = field.getBoundingClientRect();
    if (r.top >= top && r.bottom <= win.innerHeight) return;
    win.scrollTo({ top: Math.max(0, win.scrollY + panel.getBoundingClientRect().top - top), behavior: 'instant' });
    return;
  }
  const head = doc.getElementById('geo-head');
  if (head === null) return;
  // п24.4 (ADR-0203; аудит PR #568): заголовок сховано (смуга вкладок в альбомі телефона) — геосцена з початку сторінки
  if (win.getComputedStyle(head).display === 'none') {
    win.scrollTo({ top: 0, behavior: 'instant' });
    return;
  }
  const top = stickyTop(win);
  const r = head.getBoundingClientRect();
  if (r.top >= top && r.bottom <= win.innerHeight) return;
  win.scrollTo({ top: Math.max(0, win.scrollY + r.top - top), behavior: 'instant' });
}

// п24.2 (ADR-0201, ADR-0200 п. 10; кандидат 185 (в)): бій у полі зору. В одноколонковій компоновці
// (телефон, iPad у портреті) після «Висадити загін» сторінка лишалась прокрученою там, де була кнопка
// місії, і поля бою не було видно. Початок бою — прокрутка до панелі бою (під липкою шапкою, якщо вона
// липне), коли поле, плитки дій чи картки загону не всі у вікні; кінець бою — до заголовка «Геосцени»
// з рядком «Наступний крок», лише якщо його не видно. Вікна, де бій і так у полі зору (сітка бою на комп'ютері), не прокручуються.

// скільки верху вікна накриває шапка: липка (`position: sticky`) — до її низу (#1056: над нею ще поле рядка стану
// --safe-top, layout.css), інакше — смуга під рядком стану (body::after; #1083: у встановленій грі вона є й в альбомі
// iPhone, де шапка в бою прокручується за край, і в портреті телефона, де її в бою немає), у браузері 0
function stickyTop(win: Window): number {
  const bar = win.document.getElementById('topbar');
  if (bar === null) return 0;
  const css = win.getComputedStyle(bar);
  // #1089: у бою на телефоні в портреті шапки немає (display: none) — лишається смуга під рядком стану
  if (css.display !== 'none' && css.position === 'sticky') return bar.getBoundingClientRect().bottom;
  return parseFloat(win.getComputedStyle(win.document.body, '::after').height) || 0;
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
    // п39.2: і тулбар дій — у вікні (в альбомі 568 × 320 він нижче за поле; без прокрутки бій лишався там, куди гравець
    // прокрутив сторінку до кнопки місії, і з «Мети» над мапою тулбар виходив за низ вікна на 8 px)
    // #1180: і картки загону — у низькому вікні (640 × 480, штурм: 5 бійців і 4 турелі) стовпчик карток довший за поле
    const low = ['btoolbar', 'bsquad'].flatMap((id) => {
      const b = doc.getElementById(id)?.getBoundingClientRect();
      return b !== undefined && b.height > 0 ? [b.bottom] : [];
    });
    const bottom = Math.max(r.bottom, ...low);
    if (r.top >= top && bottom <= win.innerHeight) return;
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
  // п39.2 (ADR-0276 п. 1): над мапою — смуга «Мети кампанії»; прокрутка — до її верху, щоб видно було і смугу, і заголовок
  // (вниз до цілого пікселя: дробова прокрутка лишала заголовок на 0,2 px під шапкою)
  const goal = doc.getElementById('goal-panel');
  const above = goal !== null && win.getComputedStyle(goal).display !== 'none' && goal.getBoundingClientRect().bottom <= r.top;
  const y = above ? goal.getBoundingClientRect().top : r.top;
  win.scrollTo({ top: Math.max(0, Math.floor(win.scrollY + y - top)), behavior: 'instant' });
}

# Глосарій німецької версії (п56.2, ADR-0303)

Власні назви й терміни сетингу для німецького словника. Правило (ADR-0303 п. 2, як англійська — ADR-0301 п. 4): назви світу, місць, ворогів, зброї, ролей і режимів — **перекладом змісту**; імена людей — **транслітом за німецькою транскрипцією української** (Duden: в → w, г → h, з → s, ж → sch, ч → tsch, ш → sch, щ → schtsch, х → ch, ц → z, й → j, и → y, і → i, ґ → g, я → ja, ю → ju, є → je, ї → ji; ь і апостроф не передаються); імена демонів — транслітом **англійської** форми (Vyrh, Zgharr); «звукові» імена гончаків, големів, очей, трутнів, підривників, привидів, заклиначів і культистів — **перекладом**; позивні — перекладом змісту. «Рубіж» — **Rubizh**, як англійською (одна назва-бренд для всіх мов). Нову назву крок перекладу (п56.3–п56.5) додає сюди тим самим PR. Українські назви — `docs/design/setting.md`, «Словник назв»; англійські — `docs/design/glossary-en.md`.

Звертання до гравця — **du** (як ігри й підказки), кнопки — інфінітивом або іменником («Speichern», «Neues Spiel»). Після двокрапки повне речення — з великої літери (Duden: „Autokampf: Die Strategie …“, „Der Einsatz endet: Der Ritus …“), уривок без дієслова — з малої („Kein laufender Luftkampf: keine Runde möglich“) (п64.2); наказове речення теж повне — „Strahl: Tippe …“, „Dein Zug: Wähle …“. Лапки — „…“ (не `"` — рядки йдуть в атрибути HTML), десятковий знак — кома (`newGame.decimal`: ×0,5), відсоток — з нерозривним пробілом (`\u00A0`: +10 %), у словниках і в коді (`shell.pct`).

## Світ і база

| Українською | Deutsch | Спосіб |
| --- | --- | --- |
| «Рубіж» (гра, вузол) | Rubizh | трансліт (як English) |
| Розрив | der Riss | переклад |
| Брама Розриву | das Tor des Risses | переклад |
| Серце Розриву | das Herz des Risses | переклад |
| печать Розриву | Siegel des Risses | переклад |
| Голос Розриву | die Stimme des Risses | переклад |
| по той бік | Jenseits | переклад |
| зонд Розриву | Sonde des Risses | переклад |
| якір Розриву | Anker des Risses | переклад |
| Пастка Розриву | Rissfalle | переклад |
| техноманти, техномантка | Technomanten, Technomantin | переклад |
| «Кузня» | die Schmiede | переклад |
| «Лабораторія» | Labor | переклад |
| «Ангар» | Hangar | переклад |
| перехоплювач (гравідирижабль) | Abfangjäger (Gravi-Luftschiff) | переклад |
| сенсорна сітка | Sensornetz | переклад |
| «Операції» · «Фінанси» · «Райони» | Operationen · Finanzen · Bezirke | переклад |
| район | Bezirk | переклад |
| інцидент | Zwischenfall | переклад |
| загроза | Bedrohung | переклад |
| довіра (району) | Vertrauen | переклад |
| доба (у шапці й слоті — літера) | Tag (T3 07:30) | переклад |
| тік | Takt | переклад |
| оперативник, загін | Agent, Trupp | переклад |
| очки дій (AP) | Aktionspunkte (AP) | переклад |
| «Як грати» | Spielanleitung | переклад |
| «Нова гра+» (НГ+) | Neues Spiel+ (NS+) | переклад |
| геосцена | Geoszene | переклад |
| журнал | Protokoll | переклад |
| збереження, слот | Spielstand, Slot | переклад |

## Райони

| Українською | Deutsch | Спосіб |
| --- | --- | --- |
| Порт | Hafen | переклад |
| Шпилі | Türme | переклад |
| Промзона | Industriegebiet | переклад (у плитці «Як грати» → «Місто» — перенос, ADR-0303 п. 11) |
| Нетрі | Elendsviertel | переклад |

## Режими й місії

| Українською | Deutsch |
| --- | --- |
| «Порятунок цивільних» | Zivilistenrettung |
| «Оборона» · «Ескорт» | Verteidigung · Eskorte |
| «Заслін» · хибний розрив | Riegel · falscher Riss |
| «Вилазка по той бік» · «Джерело Голосу» | Vorstoß ins Jenseits · Quelle der Stimme |
| штурм бази | Sturm auf die Basis |
| «Обряд» · «Зірвати ритуал» | der Ritus · Das Ritual vereiteln |
| «Зрада в місті» · «Слід» · «Звинуватити» | Verrat in der Stadt · Spur · Beschuldigen |
| «Облога міста» · «Штурм району» · «Остання оборона» | Belagerung der Stadt · Sturm auf den Bezirk · Letzte Verteidigung |
| «Місто втримано» | Die Stadt hält |
| «Тримати місто» · «Грати далі» | Die Stadt halten · Weiterspielen |

## Ролі, дії, режими вогню

| Українською | Deutsch |
| --- | --- |
| штурмовик · снайпер · медик · рунник | Stürmer · Scharfschütze · Sanitäter · Runenschmied |
| «Ривок» · «Точний постріл» · «Польова допомога» · «Оберіг» | Sprint · Präziser Schuss · Feldhilfe · Bann |
| «Швидкий» · «Прицільний» · «Черга» | Schnell · Gezielt · Salve |
| дозор | Lauerstellung |
| «Авто» · «Позиція» (плитки автобою) | Auto · Position |
| «Евакуація» | Evakuieren |
| укриття | Deckung |

## Зброя

| Українською | Deutsch |
| --- | --- |
| АР-14 «Гарт» | AR-14 „Härte“ |
| Дробовик «Шквал» | Schrotflinte „Bö“ |
| Гвинтівка «Голка» | Gewehr „Nadel“ |
| Кулемет «Град» | MG „Hagel“ |
| Гранатомет «Грім» | Granatwerfer „Donner“ |
| Паромет «Гейзер» | Dampfwerfer „Geysir“ |
| Фазовий різак | Phasenschneider |

## Вороги

| Українською | Deutsch |
| --- | --- |
| Демон · Гончак · Голем · Око | Dämon · Hetzhund · Golem · Auge |
| Трутень · Підривник · Привид · Заклинач | Drohne · Sprenger · Gespenst · Beschwörer |
| Матка гнізда · Вартовий Серця · Аватар Голосу | Brutkönigin · Wächter des Herzens · Avatar der Stimme |
| Культист | Kultist |
| Мерехтун | Flimmerer |

Пули імен ворогів, позивні, звання й біографії — `de/people.ts` (п56.3) за правилом вище; німецькі імена пулу не збігаються між собою й з типами ворогів (як ADR-0283, тест `i18n-de-base`). Позивні — перекладом (Rabe, Falke, Schemen …); «звукові» імена — Kreischer, Nieter, Blick, Sirr, Lunte, Raschel, Arkan; культисти — Asche, Rauch, Qualm …; імена демонів і чемпіонів — англійська форма (Vyrh, Skvern).

## База й геосцена (п56.3)

| Українською | Deutsch |
| --- | --- |
| хід (у бою) · тік · доба | Zug · Takt · Tag («noch 3 Takte» — без давального після «in») |
| місія · премія · субсидія | Einsatz · Prämie · Zuschuss |
| склад · черга · рецепт | Lager · Warteschlange · Rezept |
| вилазка (по той бік) | Vorstoß (ins Jenseits) |
| Пеленг брами · Ключ · Анатомія Розриву | Peilung des Tores · Schlüssel zum Tor · Anatomie des Risses |
| зонд-розвідник · зонд-збирач | Späher-Sonde · Sammler-Sonde |
| голова району · зрадник / зрадниця | Bezirksvorsteher · der Verräter / die Verräterin |
| боцман Гнат · радниця Ілона · бригадир Остап · стара Ганна | Bootsmann Hnat · Ratsherrin Ilona · Vorarbeiter Ostap · die alte Hanna |
| «Котельня» · «Алхімічна» · «Лазарет» · «Казарма» · «Радарна» · «Оборонний пост» | Kesselraum · Alchemieraum · Lazarett · Kaserne · Radarraum · Wachposten |
| дослідник · алхімік · механік | Forscher · Alchemist · Mechaniker |
| звання: рекрут · боєць · сержант · ветеран | Rekrut · Kämpfer · Feldwebel · Veteran |
| гілки: Прорив · Панцир · Мисливець · Вартовий · Хірург · Рятівник · Бастіон · Хранитель · Загартований · Тактик | Durchbruch · Panzer · Jäger · Posten · Chirurg · Retter · Bastion · Hüter · Abgehärtet · Taktiker |
| покровитель · союз (району) | Schutzherr · Bündnis |
| Бронеплити (модуль перехоплювача) | Panzerplatten |
| «Обряд» зірвано · ритуал зірвано (фінал «Зірвати ритуал») | Ritus gestört · Ritual vereitelt (п64.2: дієслова не змішувати) |

Відмінки районів: `regionIn.*` — з прийменником («im Hafen», «in den Türmen»), тож шаблон з `{region}` від `regionIn` пишеться без «in»; знахідний голови (`headAcc`, `headFrom`) — як називний. Назва в середині рядка англійською й українською — з малої літери, німецькою іменник лишається з великої (`lowerNoun`, `src/ui/text.ts`).

## Люди

Трансліт за німецькою транскрипцією: оперативники — Iwan, Olena, Taras, Marija, Bohdan, Sofija …; техноманти — Sinajida, Jaroslaw, Melanija …; мовці сюжетних карток — Jarema (Kurator von Rubizh), Sorjana (Oberste Technomantin), Bootsmann Hnat (Hafen), Ratsherrin Ilona (Türme), Vorarbeiter Ostap (Industriegebiet), die alte Hanna (Elendsviertel); Мирослава — Myroslawa. Імена іншомовного походження — у своєму написанні (Agata, Elsa, Tomasz, Helga, Milosz, Franz, Freya, Hugo).

## Оболонка й перші екрани (п56.2)

| Українською | Deutsch |
| --- | --- |
| шапка: Загроза · Баланс · Боєготові · Д3 07:30 · НГ+1 · Меню | Bedrohung · Kontostand · Bereit · T3 07:30 · NS+1 · Menü |
| кнопки часу: «+1 тік (30 хв)» · «До події» · «+1 доба» | „+1 Takt (30 Min.)“ · „Zum Ereignis“ · „+1 Tag“ |
| Геосцена · Місто · База · Тактичний бій · Ростер загону · «＋ Вербувати» | Geoszene · Stadt · Basis · Taktischer Kampf · Truppliste · „＋ Anwerben“ |
| журнал: Журнал · Розгорнути · Згорнути; фільтри Усе · Геосцена · Економіка · Бій · Вузол | Protokoll · Aufklappen · Zuklappen; Alle · Geoszene · Wirtschaft · Kampf · Knoten |
| екран перемоги й поразки: Перемога в кампанії! · Поразка · Рахунок · Грати знов | Sieg in der Kampagne! · Niederlage · Punkte · Noch einmal spielen |
| складність: легкий · норма · складний | Leicht · Normal · Schwer |
| старт: Нова партія · Продовжити · Налаштування · Як грати · Сценарії | Neues Spiel · Fortsetzen · Einstellungen · Spielanleitung · Szenarien |
| «Збереження»: Зберегти · Завантажити · Видалити · Авто | Speichern · Laden · Löschen · Auto |
| «Налаштування»: Звук · Музика · Анімація · Тема · Навчання; увімк / вимк | Ton · Musik · Animation · Thema · Tutorial; an / aus |
| теми: «Неон + латунь» · «Світанок» · «Латунь і пара» · «Полудень» · «Лагуна» · «Оранжерея» | Neon + Messing · Dämmerung (ADR-0303 п. 14; з м'яким переносом «Däm-merung» — на 320 px два рядки) · Messing und Dampf · Mittag · Lagune · Gewächshaus (ADR-0348; «Gewächs-haus» з м'яким переносом) |
| перемикач: «Мова · Language», «Українська» · «English» · «Deutsch» | однаково в усіх мовах — кожна мова своєю мовою |

Позивний поруч з ім'ям — у „…“ (`shell.quoted`): Olena „Rabe“.

## Бій (п56.4)

| Українською | Deutsch |
| --- | --- |
| хід демонів Розриву · загін · боєць · оперативник | Zug der Dämonen des Risses · Trupp · Kämpfer · Agent |
| вогонь з дозору · лінія вогню · лінія кидка · у полі зору | Reaktionsfeuer · Schusslinie · Wurflinie · in Sicht |
| граната · снаряд («Грім») · струмінь («Гейзер») · димова шашка · глушник · «Жайвір» · «Кріт» · стимулятор · щит · гель | Granate · Geschoss · (Dampf-)Strahl · Rauchbombe · Störsender · Lerche · Maulwurf · Stimulans · Schild · Gel |
| «Здобич» (вкладка й плитка, п75.4): Отрута рою · Вибухова суміш · Тенета · Плащ тіні · Руна оберегу · Стрибок | Beute: Schwarmgift · Sprengmischung · Netz · Schattenmantel · Bannrune · Sprung |
| зони фігури (читач екрана, п76.2): Зброя: {item} — змінити · Броня / Модуль / Здобич: {item} — змінити чи зняти · Броня / Модуль: обрати · на складі {n} · Здобич: обрати виріб · на складі {n} · Броня / Модуль / Здобич / Кібернетичне око: на складі нічого | Waffe: {item} — wechseln · Panzerung / Modul / Beute: {item} — wechseln oder abnehmen · Panzerung / Modul: wählen · im Lager {n} · Beute: Gegenstand wählen · im Lager {n} · Panzerung / Modul / Beute / Kybernetisches Auge: nichts im Lager |
| точка падіння · зона (хрест) · клітинка | Einschlagpunkt · Fläche (Kreuz) · Feld |
| синя клітинка висадки · зона висадки · точка евакуації | blaues Landefeld · Landezone · Evakuierungspunkt |
| бочка · заряд · коло (ритуалу) | Fass · Ladung · Kreis |
| оберіг (заклинача й рунника) · вузол щита · хвиля Голосу · лють (боса) | Bann · Schildknoten · Welle der Stimme · Raserei |
| виводок «…» · чемпіон | Brut „…“ · Champion |
| турель · цивільний · генератор | Geschützturm · Zivilist · Generator |
| загинув / загинула · евакуйовано · поранений · шпиталь | gefallen · evakuiert · verwundet · Lazarett |
| автобій · політика ядра | Autokampf · Strategie des Kerns |

Банер результату: заголовок великими до « — », наслідки після — словами `res.consequence` (Bedrohung, Vertrauen, Versuch, Credits). Повтор — «neuer Versuch in einem Tag»; тіки на картці бійця — «Tk.» (не «T.», бо «T3» — доба). Назва зброї в реченні — без артикля, на початку чи після двокрапки («Dampfwerfer „Geysir“ kann nicht …», «{weapon}: kein Modus „gezielt“»). Відсоток — з пробілом («~62 %»).

## Сюжет, навчання й «Як грати» (п56.5)

| Українською | Deutsch |
| --- | --- |
| сюжетна картка · вибір · розвилка · союзник | Handlungskarte · Wahl · Weggabelung · Verbündeter |
| доктрина: «Штурм» · «Дозор» · «Техномагія» | Doktrin: „Sturm“ · „Lauerstellung“ · „Technomagie“ |
| клятва загону · пакт з Голосом · покровитель · угода | Eid des Trupps · Pakt mit der Stimme · Schutzherr · Abmachung |
| голова району (у шаблоні з родовим району) | die Führung {b} («die Führung der Türme» — без роду особи) |
| «Наступний крок» · порада · навчання | „Nächster Schritt“ · Tipp · Tutorial |
| вкладки «Як грати»: Основи · Бій · Розвиток · Місто · Сюжет · Рішення · Вороги й спорядження | Grundlagen · Kampf · Entwicklung · Stadt · Handlung · Entscheidungen · Feinde & Ausrüstung |
| плитка (тулбара) · клітинка | Kachel · Feld |
| номер · відсоток з коду | „Nr. 7“ · „62 %“ (нерозривний пробіл, `shell.no`, `shell.pct`) |
| порядковий | „5.“ („mit dem 5. Kämpfer“, „am 4. und 8. Tag“) |
| район вийшов (заголовок картки району) | „ist raus“ (у реченнях — „ausgeschieden“) |

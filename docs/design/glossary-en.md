# Глосарій англійської версії (п55.1, ADR-0301)

Власні назви й терміни сетингу для англійського словника. Правило (ADR-0301 п. 4): назви світу, місць, ворогів, зброї, ролей і режимів — **перекладом змісту**; імена людей і демонів — **транслітом** (КМУ 2010, без апострофа); «звукові» імена гончаків, големів, очей, трутнів, підривників, привидів, заклиначів і культистів — **перекладом**. Нову назву крок перекладу додає сюди тим самим PR. Українські назви — `docs/design/setting.md`, «Словник назв».

## Світ і база

| Українською | English | Спосіб |
| --- | --- | --- |
| «Рубіж» (гра, вузол) | Rubizh | трансліт |
| Розрив | the Rift | переклад |
| Брама Розриву | the Rift Gate | переклад |
| Серце Розриву | the Rift Heart | переклад |
| печать Розриву | Rift Seal | переклад |
| Голос Розриву | the Voice of the Rift | переклад |
| по той бік | Beyond | переклад |
| зонд Розриву | Rift probe | переклад |
| якір Розриву | Rift anchor | переклад |
| Пастка Розриву | Rift Trap | переклад |
| техноманти, техномантка | technomancers, technomancer | переклад |
| «Кузня» | the Forge | переклад |
| «Лабораторія» | Lab | переклад |
| «Ангар» | Hangar | переклад |
| перехоплювач (гравідирижабль) | interceptor (gravi-airship) | переклад |
| сенсорна сітка | sensor grid | переклад |
| «Операції» · «Фінанси» · «Райони» | Operations · Finances · Districts | переклад |
| район | district | переклад |
| інцидент | incident | переклад |
| загроза | threat | переклад |
| довіра (району) | trust | переклад |
| доба | day | переклад |
| оперативник, загін | operative, squad | переклад |
| очки дій (AP) | action points (AP) | переклад |
| «Як грати» | How to Play | переклад |
| «Нова гра+» (НГ+) | New Game+ (NG+) | переклад |

## Райони

| Українською | English | Спосіб |
| --- | --- | --- |
| Порт | Port | переклад |
| Шпилі | Spires | переклад |
| Промзона | Industrial Zone | переклад |
| Нетрі | Slums | переклад |

## Режими й місії

| Українською | English |
| --- | --- |
| «Порятунок цивільних» | Civilian Rescue |
| «Оборона» · «Ескорт» | Defense · Escort |
| «Заслін» · хибний розрив | Cordon · false rift |
| «Вилазка по той бік» · «Джерело Голосу» | Sortie Beyond · Source of the Voice |
| штурм бази | base assault |
| «Обряд» · «Зірвати ритуал» | the Rite · Stop the Ritual |
| «Зрада в місті» · «Слід» · «Звинуватити» | Treachery in the City · Trail · Accuse |
| «Облога міста» · «Штурм району» · «Остання оборона» | City Siege · District Assault · Last Stand |
| «Місто втримано» | The City Holds |

## Ролі, дії, режими вогню

| Українською | English |
| --- | --- |
| штурмовик · снайпер · медик · рунник | assault · sniper · medic · runesmith |
| «Ривок» · «Точний постріл» · «Польова допомога» · «Оберіг» | Dash · Precise Shot · Field Aid · Ward |
| «Швидкий» · «Прицільний» · «Черга» | Snap · Aimed · Burst |
| дозор | overwatch |
| «Авто» · «Позиція» (плитки автобою) | Auto · Hold Position (на плитці — коротко Hold) |
| укриття | cover |

## Зброя

| Українською | English |
| --- | --- |
| АР-14 «Гарт» | AR-14 "Temper" |
| Дробовик «Шквал» | "Squall" shotgun |
| Гвинтівка «Голка» | "Needle" rifle |
| Кулемет «Град» | "Hail" machine gun |
| Гранатомет «Грім» | "Thunder" grenade launcher |
| Паромет «Гейзер» | "Geyser" steam gun |
| Фазовий різак | phase cutter |

## Вороги

| Українською | English |
| --- | --- |
| Демон · Гончак · Голем · Око | Demon · Hound · Golem · Eye |
| Трутень · Підривник · Привид · Заклинач | Drone · Bomber · Wraith · Caster |
| Матка гнізда · Вартовий Серця · Аватар Голосу | Brood Queen · Heart Warden · Avatar of the Voice |
| Культист | Cultist |

Зброя ворогів (`src/core/enemies.ts`): Кігті — Claws, Гармата — Cannon, Промінь — Beam, Жало — Sting, Заряд — Charge, Тихий ствол — Silent Barrel, Чари — Hex Bolt, Фазовий різак (демон) — Phase Cutter, Жало матки — Queen's Sting, Промінь Серця — Heart Beam, Промінь Голосу — Voice Beam, Жезл — Rod.

Імена (пули `ENEMY_NAMES`, `src/core/enemies.ts`). Правило (як ADR-0283): англійські імена пулів і позивні не збігаються між собою, з типами ворогів і назвами режимів:

- Демони — трансліт: Vyrh, Khrozz, Karkh, Hrumkh, Trakz, Mokhr, Zgharr, Khash.
- Гончаки — переклад: Screech, Snarl, Wheeze, Scrape, Bark, Clack, Shriek, Crunch.
- Големи — переклад: Riveter, Piston, Bolt, Crank, Valve, Boiler, Screw, Jangle.
- Очі — переклад: Gaze, Glint, Flash, Flicker, Gleam, Ember, Glow, Sheen.
- Трутні — переклад: Zizz, Zoom, Buzz, Whirr, Hum, Ding, Flutter, Whine.
- Підривники — переклад: Fuse, Primer, Rumble, Crackle, Sizzle, Puff, Cinder, Thud.
- Привиди — переклад: Rustle, Murk, Whisper, Hush, Dusk, Haze, Breath, Reverb.
- Заклиначі — переклад: Arcane, Mutter, Hex, Glyph, Seer, Sigil, Chant, Charm.
- Культисти — переклад: Ash, Smoke, Fume, Char, Rot, Gloom, Dust, Smog.
- Мерехтуни — переклад: Hop, Wink, Flick, Whisk, Skip, Twinkle, Streak, Leapfrog (п64.2: не Glint — є в пулі очей, не Dash — дія ролі).

## Люди

Трансліт: оперативники (`SOLDIER_NAMES`, `src/core/squad.ts`) — Ivan, Olena, Taras, Mariia, Bohdan, Sofiia …; техноманти (`SCIENTIST_NAMES`, `src/core/research.ts`) — Zinaida, Yaroslav, Melaniia …; мовці сюжетних карток — Yarema (Curator of Rubizh), Zoriana (Chief Technomancer), Boatswain Hnat (head of the Port), Councillor Ilona (head of the Spires), Foreman Ostap (head of the Industrial Zone), Old Hanna (head of the Slums). Цивільні — Civilian 1, Civilian 2.

## Позивні, звання, біографії

- Позивні (`CALLSIGNS`, `src/core/career.ts`; лежать у сейві рядками) — **перекладом змісту**, як інші змістові назви (п. 4 ADR-0301); слова-запозичення й власні — як є чи транслітом: Raven, Scar, Spark, Shade, Falcon, Byte, Thunder, Lynx, Flint, Mist, Volt, Wasp, Pulse, Glitch, Chrome, Rune, Wolf, Cipher, Cobra, Impulse, Owl, Chip, Fox, Quartz, Berkut, Binary, Magma, Eagle, Mercury, Phantom, Tesla, Storm, Sigma, Whirlwind, Plasma, Zero, Mantra, Comet, Hedgehog, Echo, Torch, Strix, Skif, Titan, Phoenix, Sonar, Steel, Zinc, Quantum, Talon, Typhoon, Bison, Diesel, Hornet, Oracle, Mongoose, Vector, Peregrine, Shaman, Graphite.
- Звання (`RANK_NAMES`): Рекрут · Боєць · Сержант · Ветеран — Recruit · Fighter · Sergeant · Veteran.
- Біографії (`BIOGRAPHIES`; у сейві рядком) — текст, перекладає п55.3 за індексом пулу.
- Спеціалізації техномантів (`SPEC_NAMES`): Дослідник · Алхімік · Механік — Researcher · Alchemist · Mechanic.
- Модулі зброї (`WEAPON_MOD_NAMES`): Приціл · Магазин · Ствол — Scope · Magazine · Long Barrel.
- Модулі перехоплювача: Гарматний модуль · Бронеплити — Interceptor Gun Module · Armor Plates (у реченні — armor plates; американський правопис, як Armor, Defense, Color).

## Інтерфейс геосцени (п55.3а)

| Українською | English |
| --- | --- |
| «Мета кампанії» · ланцюжок · трофеї | Campaign goal · Chain · Trophies |
| Анатомія · Пеленг · Ключ · Брама · Серце · Джерело (ланцюжок) | Anatomy · Bearing · Key · Gate · Heart · Source |
| друга мета · третя мета · вилазка | second goal · third goal · sortie |
| штурм вузла · штурм бази | node assault · base assault |
| «Грати далі» · «Тримати місто» | Play On · Hold the City |
| дотація · премія · вербування · найм | subsidy · bonus · recruiting · hiring |
| покровитель · союз (району) | patron · alliance |
| вікно (інциденту, зонда) | window |
| тік · доба · год | tick · day · h |
| «Мапа · Загін · Вузол» (вкладки) | Map · Squad · Node |
| зонд-розвідник · зонд-збирач | Probe-scout · Probe-harvester |
| «Перехопити» · «Запустити місію» | Intercept · Launch Mission |
| інциденти: «Порятунок цивільних», «Якір Розриву», «Оборона генератора», «Ескорт техноманта», «Гніздо Розриву», «Диверсія», «Кур'єр Розриву» | Civilian Rescue, Rift Anchor, Generator Defense, Technomancer Escort, Rift Nest, Sabotage, Rift Courier |

## Панелі бази (п55.3б)

| Українською | English |
| --- | --- |
| приміщення: «Лабораторія» · «Кузня» · «Котельня» · «Алхімічна» · «Лазарет» · «Казарма» · «Радарна» · «Оборонний пост» | Lab · Forge · Boiler Room · Alchemy Room · Infirmary · Barracks · Radar Room · Defense Post |
| протоколи · потік (очки) · штат · утримання | protocols · flow (points) · staff · upkeep |
| вкладки «Лабораторії»: Протоколи · Ключові · Зброя · Загін · Арсенал | Protocols · Key · Weapons · Squad · Arsenal |
| вкладки «Кузні»: Спорядження · Зброя · Модулі | Gear · Weapons · Mods |
| черга · склад · варіння · рецепти | queue · storage · brewing · recipes |
| «Замовити» · «Зварити» · «Дослідити» · «Вербувати» · «Звільнити» | Order · Brew · Research · Recruit · Dismiss |
| «Покращити» · «Знести» | Upgrade · Demolish |
| «Спорядження перед вильотом» · «Висадити загін» | Loadout before the sortie · Deploy squad |
| видати · зняти на склад | issue · remove to storage |
| зони фігури (читач екрана): Зброя: {item} — змінити · Броня / Модуль / Здобич: {item} — змінити чи зняти · Броня / Модуль: обрати · на складі {n} · Здобич: обрати виріб · на складі {n} · Броня / Модуль / Здобич / Кібернетичне око: на складі нічого | Weapon: {item} — change · Armor / Mod / Loot: {item} — change or remove · Armor / Mod: choose · in storage {n} · Loot: choose an item · in storage {n} · Armor / Mod / Loot / Cybernetic eye: nothing in storage |

## Назви з ядра (п55.3в)

| Українською | English |
| --- | --- |
| предмети: Регенеративний гель · Імпульсна граната · Кібернетичне око · Важка броня · Легка броня · Гарматний модуль перехоплювача · Пробивний заряд · Глушник · Жайвір · Кріт | Regenerative Gel · Pulse Grenade · Cybernetic Eye · Heavy Armor · Light Armor · Interceptor Gun Module · Breaching Charge · Jammer · Skylark · Mole |
| «Здобич» (вкладка й плитка, п75.4): Отрута рою · Вибухова суміш · Тенета · Плащ тіні · Руна оберегу · Стрибок | Loot: Swarm Venom · Blast Mix · Web · Shadow Cloak · Ward Rune · Blink |
| казан: Стимулятор · Щит · Еліксир чемпіона · Димова шашка | Stimulant · Shield · Champion’s Elixir · Smoke Bomb |
| протоколи: Композитна броня · Розширення лабораторії · Анатомія Розриву · Пеленг брами · Ключ брами · Збройові модулі · Тактична мережа I / II | Composite Armor · Lab Extension · Rift Anatomy · Gate Bearing · Gate Key · Weapon Mods · Tactical Net I / II |
| боси (коротко): Матка · Вартовий · Аватар | Queen · Warden · Avatar |
| розвилки кар'єри: Прорив · Панцир · Мисливець · Вартовий · Хірург · Рятівник · Бастіон · Хранитель · Загартований · Тактик | Breakthrough · Plating · Hunter · Sentinel · Surgeon · Rescuer · Bastion · Keeper · Hardened · Tactician |
| «Бракує трофеїв: демон 0 з 6» | Not enough trophies: demon 0 of 6 |

Назви зброї в англійській — в одинарних лапках ‘…’ (AR-14 ‘Temper’, ‘Squall’ shotgun): шаблони беруть назву в “…”, а `"` не можна — рядки йдуть в атрибути HTML. Імена оперативників іншомовного походження — у своєму написанні без діакритики (Agata, Elsa, Tomasz, Helga, Milosz, Franz, Freya, Hugo), решта — трансліт (Mariia, Yaryna, Khrystia).

## Бій (п55.4а)

| Українською | English |
| --- | --- |
| плитки тулбара: Швидкий · Прицільний · Черга · Дозор · Лікування · Граната · Стимул · Снаряд · Тактика · Роль · Евакуація · Кінець · Авто · Позиція · Шашка · Глушник · Жайвір · Кріт | Snap · Aimed · Burst · Overwatch · Heal · Grenade · Stim · Shell · Tactics · Role · Evacuate · End · Auto · Hold · Smoke · Jammer · Skylark · Mole |
| ролі на плитці: Ривок · Точний · Допомога · Оберіг | Dash · Precise · Aid · Ward |
| досвід · найвище звання · Підвищення · спеціалізація · навичка | experience · highest rank · Promotion · specialization · skill |
| виводки: Попіл · Іржа · Тінь; «Виводок «Попіл»» · Чемпіон | Ash · Rust · Shadow; Ash brood · Champion |
| «Оберіг» · «Хвиля Голосу» | Ward · Wave of the Voice |
| Турель · Цивільний · Вузол щита · Генератор · Техномант (юніти бою) | Turret · Civilian · Shield Node · Generator · Technomancer |
| укриття: повне · пів · фланг | cover: full · half · flank |
| клавіша · шанс · відстань · впритул · дальність | key · chance · distance · point-blank · range |

Чемпіони (`CHAMPION_NAMES`, `src/core/broods.ts`) — трансліт: Skvern, Grimkhar, Velzah, Targul, Shraks, Morokh, Kzart, Ulgar. Плитка «Шашка» (Smoke) і культист Smoke із пулу збігаються словом, але ім'я завжди йде з типом (Cultist Smoke) — не плутаються. Боси цілою назвою: «Матка гнізда» — Brood Queen, «Вартовий Серця» — Heart Warden, «Аватар Голосу» — Avatar of the Voice.

## Панель бою (п55.4б)

| Українською | English |
| --- | --- |
| хід демонів Розриву · ХІД ДЕМОНІВ · підсумок | Rift demons’ turn · DEMONS’ TURN · summary |
| загін · демони Розриву | squad · Rift demons |
| штурм бази · вилазка по той бік · джерело Голосу | base assault · Sortie Beyond · Source of the Voice |
| ЗАЧИЩЕНО · ВІДБИТО · ЗНИЩЕНО · ВСТОЯЛО · ЕВАКУЙОВАНО | CLEARED · REPELLED · DESTROYED · STANDS · EVACUATED |
| повтор через добу · загроза +N · довіра −N · кредити | retry in a day · threat +N · trust −N · credits |
| лікарня · поранений · загинув · уцілілі | hospital · wounded · was killed · survivors |
| Премія · Ходів · Демонів знищено · кр. | Bonus · Turns · Demons destroyed · cr. |
| Погода: ясно · туман · дощ · злива | Weather: clear · fog · rain · downpour |
| Підкріплення · Бочки · Темрява · Балкони · привид | Reinforcements · Barrels · Darkness · Balconies · wraith |
| Коло (плитка «Зірвати ритуал») · не на колі | Circle · not on a circle |
| промах · оберіг · щит · Вибух через N (канва) | miss · ward · shield · Blast in N |

Слова наслідків у банері результату (`res.consequence`: threat, trust, retry, credit) — ті самі, що в рядках банерів: за ними вікно результату показує наслідок окремим рядком.

## Відмови дій бою (п55.4в)

| Українською | English |
| --- | --- |
| очки дій · Недостатньо очок дій | action points · Not enough action points |
| лінія вогню · лінія кидка · епіцентр | line of fire · line to throw · impact point |
| дозор · зона висадки · точка евакуації | overwatch · landing zone · evacuation point |
| «дія ролі штурмовика» | ‘the Assault role’s action’ |

## Підказки вводу бою (п55.4д)

| Українською | English |
| --- | --- |
| режими в рядку: швидкий · прицільний · черга | snap · aimed · burst |
| повторний тап у цю саму ціль — постріл | tap the same target again to fire |
| Не вистачає AP: шлях N проти M | Not enough AP: path N vs M |
| ураженим · кожному на лінії | to each hit · to everyone on the line |
| вікно спорядження перед вильотом | the loadout window before the sortie |
| салатова рамка точки евакуації · синя клітинка висадки | light-green frame of the evacuation point · blue landing cell |

Дієслово за родом імені (`кинув` / `кинула`, `вистрілив` / `вистрілила`) — ключі `.m` / `.f`; англійською обидва однакові (threw, fired).

## Журнал бою (п55.4г)

| Українською | English |
| --- | --- |
| «▸ N пострілів покроково» · «Хід N · загін / демони» | ▸ N shots step by step · Turn N · squad / demons |
| ходи · демони ✝ · влучань · премія | turns · demons ✝ · hits · bonus |
| щит · оберіг · промах · кігті | shield · ward · miss · claws |
| загинув (рядок журналу) · ✚ N т (бюст) | died · ✚ N t |
| «✝ Втрата: рекрут «Ворон» — 2 місії, 1 вбивство» | ✝ Lost: recruit ‘Raven’ — 2 missions, 1 kill |
| ☠ Виводок «Попіл»: +1 шкоди · Чемпіон | ☠ Ash brood: +1 damage · Champion |

Рядки «Заряду» в журналі — ті самі речення, що під полем бою (`in.plant.*`), зі значком «✹».

## Журнал поза боєм (п55.4е)

| Українською | English |
| --- | --- |
| «— Доба N —» · дотація за добу · премія за місію | — Day N — · daily subsidy · mission bonus |
| Штурм району · Штурм бази · «Остання оборона» (рядки журналу) | District Assault · base assault · Last Stand |
| довіра «Порт» −2 → 3: причина | Trust ‘Port’ −2 → 3: reason |
| (довіра) Порту · Шпилів · Промзони · Нетрів | the Port · the Spires · the Industrial Zone · the Slums |
| Лабораторія II · Котельня · Алхімічна (модулі бази) | Lab II · Boiler Room · Alchemy Room |
| → склад · на складі | → storage · in storage |

Слово типу інциденту в журналі й підписі бою — `incidentWord.<тип>` (п55.3а), мовою інтерфейсу.

## Логотип

Логотип «РУБІЖ» на стартовому екрані — малюнок, лишається як є; `alt` і текстовий запасний `<h1>` (`src/ui/screens.ts`) англійською — «RUBIZH».

## Сюжет (п55.5а)

| Українською | English |
| --- | --- |
| Мирослава, провідниця першої експедиції · Голос Розриву | Myroslava, Guide of the first expedition · Voice of the Rift |
| Загін «Рубежу» (роль на картці бійця) · «Далі» | Rubizh squad · Next |
| доктрина: Штурм · Дозор · Техномагія; другий щабель | doctrine: Assault · Overwatch · Technomagic; second tier |
| Клятва загону · Угода з Голосом · Союзники · покровитель | Squad oath · Pact with the Voice · Allies · patron |
| «Чекати слідів» · «Звинуватити: … якщо хибно» | Wait for trails · Accuse: … if wrong |
| (довіри) Порту · Шпилів · Промзони · Нетрів | (trust of) the Port · the Spires · the Industrial Zone · the Slums |
| шов · печать · уламок Голосу · джерело · безодня | seam · seal · shard of the Voice · source · abyss |
| «доба +1 замість +2» (підпис угоди) | “+1 a day instead of +2” |

Наслідки вибору в підписі — «−100 cr, +3 threat, −10 trust»; фрагменти «+N threat», «−N trust», «+N a day instead of +M» мусять стояти в англійському підписі дослівно — їх переписує поправка НГ+ і покровителя (`sc.threatUp`, `sc.trustDown`, `sc.pactDay`; тест `i18n-story.test.ts`). Позивний на картці бійця — у “…” (`sc.callsign`).

## Навчання, поради, «Наступний крок» (п55.5б)

| Українською | English |
| --- | --- |
| «Порада» · «Пропустити навчання» · «Зрозуміло» · «Навчання · N з M» | Advice · Skip Tutorial · Got It · Tutorial · N of M |
| картки навчання: Вибір бійця · Масштаб · Хід · Укриття · Постріл · Дозор · Евакуація · Зонд · Кузня | Pick a Fighter · Zoom · Move · Cover · Shot · Overwatch · Evacuation · Probe · Forge |
| «Усе поле» (кнопка поля бою) | Whole Field (кнопка `#bfit` в `index.html` — п55.7, тим самим словом) |
| «Наступний крок: …» | Next step: … |
| боєготові · одужання · витратник | combat-ready · recovery · consumable |
| віхи сценаріїв: Нові типи ворогів · Уламок і Мерехтун · Повний арсенал · Штурм бази · Перед Брамою · На межі поразки · Ас у повітрі · Після «Серця» · Перед джерелом · Зрада чи облога | New Enemy Types · Rift Shard and Blinker · Full Arsenal · Base Assault · Before the Gate · On the Brink of Defeat · An Ace in the Air · After the “Heart” · Before the Source · Treachery or Siege |
| (13-та доба) | (day 13) |

Назви й описи віх у вікні сценаріїв — словником (`scenario.<віха>.*`); `SCENARIOS` ядра лишає українські `title` / `desc` для повідомлення про помилку й тестів (п55.7).

## «Як грати» (п55.6а)

| Українською | English |
| --- | --- |
| «Як грати» · «Грати» · Версія | How to Play · Play · Version |
| вкладки: Основи · Бій · Розвиток · Місто · Сюжет · Рішення · Вороги й спорядження | Basics · Battle · Growth · City · Story · Decisions · Foes & Gear |
| Легенда · Мета кампанії · Час і старт · Наука і спорядження | Legend · Campaign goal · Time and start · Science and gear |
| Керування · Хід і вогонь · Укриття · Ворог і мапа · Вороги й результат · Мапи районів | Controls · Turn and fire · Cover · Enemy and map · Enemies and outcome · District maps |
| Шлях бійця · Розмір загону · Виводки · Чемпіони · Варіння · План · Приміщення · Сусідство | Fighter’s path · Squad size · Broods · Champions · Brewing · Plan · Rooms · Adjacency |
| «+1 тік (30 хв)» · «До події» · «+1 доба» (кнопки часу) | “+1 tick (30 min)” · “To Event” · “+1 Day” (п55.7 — тими самими словами в `index.html`) |
| Загін вибув · засідка · Підкріплення | Squad out · ambush · Reinforcements |
| схеми: Сітка · Зонд · Перехоплення · Місія · Премія · трофеї; «Перша доба» | Grid · Probe · Interception · Mission · Bonus · trophies; Day one |
| доба облоги: 4-та, 8-ма | 4th, 8th (day) |

«Щиток» (значок укриття на місці кола цілі ходу) — Cover icon, щоб не плутати зі «Щитом» (Shield) з «Варіння». Виводки в «Як грати» — у “…” (“Ash”), як «Попіл» у «…» українською; місії — повною назвою (the Rift Anchor, Civilian Rescue).

Назва зброї без типу в рядку «Зброя» і схемі AP — ‘Temper’, ‘Squall’ … (як «Гарт», «Шквал»); звання, протоколи й кнопки — у “…”, приміщення й панелі — без лапок. Десятковий знак — `newGame.decimal` (×0.5 англійською, ×0,5 українською).

## «Як грати»: «Місто», «Сюжет», «Рішення», «Вороги й спорядження» (п55.6б)

| Українською | English |
| --- | --- |
| Інциденти · Райони · Геосцена і вигляд | Incidents · Districts · Geoscape and look |
| Друга мета · Третя мета · Звук і погода | Second goal · Third goal · Sound and weather |
| Розвилки · Доктрина загону · Покровитель, угоди, інциденти · Після кампанії | Forks · Squad doctrine · Patron, deals, incidents · After the campaign |
| Нові істоти · Нові місії · Боси · Спорядження | New creatures · New missions · Bosses · Gear |
| Бонус довіри · Сенсор ангара · Мапи місій · День і ніч · Тема кольору | Trust bonus · Hangar sensor · Mission maps · Day and night · Color theme |
| Друга стадія (боса) · Розвилка · Пара (інцидентів) · Угоди | Second stage · Fork · Pair · Deals |
| теми музики: Неонова затока · Місто під дощем · Ранок над затокою · Пара над Промзоною · Розрив · Вогонь на дахах | Neon Bay · City in the Rain · Morning over the Bay · Steam over the Industrial Zone · The Rift · Fire on the Rooftops |
| місії у вкладці «Вороги»: Оборона · Ескорт · Гніздо · Диверсія · Кур'єр Розриву | Defense · Escort · Nest · Sabotage · Rift Courier |

Порядковий у рядку («з 5-м бійцем», «кожен 3-й хід», «після 2-ї місії») — англійською 5th, 3rd, 2nd (`enOrd`, `help-schemes.ts`); «після 2-го і 4-го ходу ворогів» — «after enemy turns 2 and 4». Назви тем музики в `THEMES` (`music.ts`) лишаються українськими; англійською — ключі `help.track.*`.

## Оболонка й перемикач мови (п55.7а)

| Українською | English |
| --- | --- |
| шапка: Загроза · Баланс · Боєготові · Д3 07:30 · НГ+1 · Меню | Threat · Balance · Ready · D3 07:30 · NG+1 · Menu |
| Геосцена · Місто · База · Тактичний бій · Ростер загону · «＋ Вербувати» | Geoscape · City · Base · Tactical battle · Squad roster · “＋ Recruit” |
| журнал: Журнал · Розгорнути · Згорнути; фільтри Усе · Геосцена · Економіка · Бій · Вузол | Log · Expand · Collapse; All · Geoscape · Economy · Battle · Node |
| екран перемоги й поразки: Перемога в кампанії! · Поразка · Рахунок · Грати знов | Campaign victory! · Defeat · Score · Play Again |
| складність у журналі: «легкий» · «норма» · «складний» | “Easy” · “Normal” · “Hard” |
| перемикач: «Мова · Language», «Українська» / «English» | однаково в обох мовах — кожна мова своєю мовою |

Позивний поруч з ім'ям — у ‘…’ англійською (Olena ‘Raven’), як у журналі; українською — «…» (`shell.quoted`). Відсоток англійською — без пробілу (+10%).

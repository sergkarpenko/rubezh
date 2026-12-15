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
| «Ескорт» · «Позиція» | Escort · Hold Position |
| штурм бази | base assault |
| «Обряд» · «Зірвати ритуал» | the Rite · Stop the Ritual |
| «Зрада в місті» · «Слід» · «Звинуватити» | Treachery in the City · Trail · Accuse |
| «Облога міста» · «Штурм району» · «Остання оборона» | City Siege · District Assault · Last Stand |
| «Місто втримано» | The City Holds |

## Ролі, дії, режими вогню

| Українською | English |
| --- | --- |
| штурмовик · снайпер · медик | assault · sniper · medic |
| «Ривок» · «Точний постріл» · «Польова допомога» | Dash · Precise Shot · Field Aid |
| «Швидкий» · «Прицільний» · «Черга» | Snap · Aimed · Burst |
| дозор | overwatch |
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

Імена (пули `ENEMY_NAMES`, `src/core/enemies.ts`):

- Демони — трансліт: Virh, Khrozz, Karkh, Hrumkh, Trakz, Mokhr, Zharr, Khash.
- Гончаки — переклад: Screech, Snarl, Wheeze, Scrape, Bark, Snap, Shriek, Crunch.
- Големи — переклад: Riveter, Piston, Bolt, Crank, Valve, Boiler, Screw, Clank.
- Очі — переклад: Gaze, Glint, Flash, Flicker, Gleam, Ember, Glow, Sheen.
- Трутні — переклад: Bzz, Zoom, Buzz, Whirr, Hum, Ding, Rustle, Drone.
- Підривники — переклад: Fuse, Spark, Rumble, Crackle, Sizzle, Puff, Cinder, Thud.
- Привиди — переклад: Rustle, Murk, Whisper, Hush, Dusk, Haze, Breath, Echo.
- Заклиначі — переклад: Arcane, Mutter, Hex, Runer, Seer, Sigil, Rite, Charm.
- Культисти — переклад: Ash, Smoke, Fume, Char, Rot, Gloom, Dust, Smog.

## Люди

Трансліт: оперативники (`SOLDIER_NAMES`, `src/core/squad.ts`) — Ivan, Olena, Taras, Mariia, Bohdan, Sofiia …; техноманти (`SCIENTIST_NAMES`, `src/core/research.ts`) — Zinaida, Yaroslav, Melaniia …; мовці сюжетних карток — Yarema (Curator of Rubizh), Zoriana (Chief Technomancer), Boatswain Hnat (head of the Port), Councillor Ilona (head of the Spires), Foreman Ostap (head of the Industrial Zone), Old Hanna (head of the Slums). Цивільні — Civilian 1, Civilian 2.

Логотип «РУБІЖ» на стартовому екрані — малюнок, лишається як є; `alt` англійською — «Rubizh».

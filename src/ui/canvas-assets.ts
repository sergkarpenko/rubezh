// src/ui/canvas-assets.ts — ліниве завантаження ассетів канви (п53.12, поділ main.ts):
// фабрика offscreen-канвасів і завантажувачі картин, тайлів і аркушів шару відображення
// (src/render.ts). Код перенесено з main.ts без змін; main.ts викликає loadCanvasAssets()
// на тому самому місці, до першого рендера.

import {
  initPixelSprites,
  initGeoIcons,
  initGeoMap,
  initGeoTower,
  initGeoLights,
  initDistrictFloors,
  initDistrictTiles,
  initBeyondTiles,
  initBaseTiles,
  initLowCover,
  initMissionObjects,
  initIncidentIcons,
  initMetroMap,
  initMetroTiles,
  initSkylark,
  initTraps,
  initUnitAtlas,
} from '../render';
import { initUnitAim } from '../unit-aim';

export function loadCanvasAssets(): void {
  // П6.12 (ADR-0031): піксель-арт спрайти — фабрика offscreen-канвасів для
  // render.ts. Реєструється ДО першого рендера (main.ts викликає loadCanvasAssets
  // до першої партії — TDZ/порядок оголошень, урок у docs/workflow.md).
  initPixelSprites((w: number, h: number) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  });

  // П14.2 (ADR-0072): атлас спрайтів юнітів бою — ліниве завантаження (Image +
  // onload → прапорець завантаженості в render.ts). До завантаження і при
  // недоступності ассета (headless/офлайн) юніти малюються матрицями ADR-0031 —
  // обов'язковий фолбек, тести від ассета не залежать; без rAF-анімацій
  // (idle → 0 перерисовок, ADR-0029): наступний природний рендер підхопить атлас.
  initUnitAtlas((url, onLoad) => {
    const probe = new Image();
    probe.onload = () => {
      onLoad(probe);
    };
    probe.src = url;
  });

  // Т.704 (ADR-0347): пози, довернуті до цілі, і Т.709 (ADR-0349) — спина й обличчя: два аркуші, той самий патерн;
  // доти — кадри атласа
  initUnitAim((url, onLoad) => {
    const probe = new Image();
    probe.onload = () => {
      onLoad(probe);
    };
    probe.src = url;
  });

  // Позафазна лінія «візуальні порівняння» (кандидат «Мегаполіс», крок 2,
  // ADR-0072): терен бою — цілісна картина підлоги + згенеровані стіна і
  // декори — той самий патерн лінивого завантаження (два джерела: фон
  // metro-bg.webp і атлас metro-tiles.png); фолбек при !loaded — чинні
  // два тони terrainShade (тести від ассета не залежать, сейви не
  // зачіпаються — ADR-0026).
  initMetroMap((url, onLoad) => {
    const probe = new Image();
    probe.onload = () => {
      onLoad(probe);
    };
    probe.src = url;
  });
  initMetroTiles((url, onLoad) => {
    const probe = new Image();
    probe.onload = () => {
      onLoad(probe);
    };
    probe.src = url;
  });
  // п29.6 (ADR-0240): фігури місій (генератор, вузол щита, лігво, техномант) — той самий патерн; без них — кодом.
  initMissionObjects((url, onLoad) => {
    const probe = new Image();
    probe.onload = () => {
      onLoad(probe);
    };
    probe.src = url;
  });
  // ADR-0366 п. 20: фігура «Жайвора» — той самий патерн; без неї — кодом.
  initSkylark((url, onLoad) => {
    const probe = new Image();
    probe.onload = () => {
      onLoad(probe);
    };
    probe.src = url;
  });
  // ADR-0368 п. 44: «Кріт» і знак «Пастки Розриву» — той самий патерн; без них — кодом.
  initTraps((url, onLoad) => {
    const probe = new Image();
    probe.onload = () => {
      onLoad(probe);
    };
    probe.src = url;
  });
  // п20.5 (ADR-0169): тайли низьких перешкод — той самий патерн; без них — ящик кодом (п20.2).
  initLowCover((url, onLoad) => {
    const probe = new Image();
    probe.onload = () => {
      onLoad(probe);
    };
    probe.src = url;
  });
  // п23.7 (ADR-0198): тайли й підлоги районів — той самий патерн; без них — як до п23.7.
  const loadImage = (url: string, onLoad: (img: CanvasImageSource) => void): void => {
    const probe = new Image();
    probe.onload = () => {
      onLoad(probe);
    };
    probe.src = url;
  };
  initDistrictTiles(loadImage);
  initDistrictFloors(loadImage);
  initBeyondTiles(loadImage); // п30.9 (ADR-0254): тайли й підлога «того боку»
  initIncidentIcons(loadImage); // п31.5 (Т.330): значки інцидентів на мапі з аркуша Gemini; без них — кодом
  initBaseTiles(loadImage); // п27.7 (ADR-0226): тайли й підлога штурму бази

  // Позафазна лінія «візуальні порівняння» (з п19.5 — картина «Живі береги», ADR-0163; з п21.2 —
  // картина мегаполіса, ADR-0176): фон геосцени — цілісна картина geo-map.webp та спрайт бази-радара (фолбек значка вузла) —
  // той самий патерн лінивого завантаження; фолбек — розклад GEO_LAYOUT
  // двома тонами (тести від ассета не залежать, сейви не зачіпаються — ADR-0026).
  initGeoMap((url, onLoad) => {
    const probe = new Image();
    probe.onload = () => {
      onLoad(probe);
    };
    probe.src = url;
  });
  // п42.5 (Т.421, ADR-0281): кадри вогнів нічного міста — той самий патерн лінивого завантаження
  initGeoLights((url, onLoad) => {
    const probe = new Image();
    probe.onload = () => {
      onLoad(probe);
    };
    probe.src = url;
  });
  initGeoTower((url, onLoad) => {
    const probe = new Image();
    probe.onload = () => {
      onLoad(probe);
    };
    probe.src = url;
  });
  // п19.5 (ADR-0163): аркуш значків геосцени — той самий патерн; без нього — значки кодом.
  initGeoIcons((url, onLoad) => {
    const probe = new Image();
    probe.onload = () => {
      onLoad(probe);
    };
    probe.src = url;
  });
}

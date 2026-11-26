/**
 * Товары за Telegram Stars — копия цен из `src/store/catalog.ts` игры (тест сверяет 1-в-1).
 * Сервер — единственный, кто выставляет счёт, поэтому цена отсюда и есть настоящая.
 */
export interface StarsProduct {
  stars: number;
  /** Навсегда (наборы, внешний вид) или разово/consumable (билеты, пропуск, чаевые). */
  permanent: boolean;
  title: { ru: string; en: string };
  description: { ru: string; en: string };
}

// Без прототипа: id товара приходит от клиента, `constructor` не должен быть товаром (SEC.5)
export const STARS_PRODUCTS: Record<string, StarsProduct> = Object.assign(Object.create(null) as Record<string, StarsProduct>, {
  starter_pack: {
    stars: 150,
    permanent: true,
    title: { ru: 'Стартовый набор', en: 'Starter Pack' },
    description: {
      ru: 'Без межстраничной рекламы навсегда, 10 Билетов без рекламы и рубашка «Путник».',
      en: 'No interstitial ads forever, 10 Ad-Skip Tickets and the Wayfarer card back.',
    },
  },
  no_ads: {
    stars: 200,
    permanent: true,
    title: { ru: 'Убрать рекламу', en: 'Remove Ads' },
    description: {
      ru: 'Убирает межстраничную рекламу и предзаставку навсегда. Реклама за награду остаётся по желанию.',
      en: 'Removes interstitial ads forever. Rewarded ads remain optional.',
    },
  },
  atlas_content: {
    stars: 200,
    permanent: true,
    title: { ru: 'Звёздный атлас', en: 'Star Atlas' },
    description: {
      ru: 'Архив вызовов дня, колода «Астролябия», рубашка и небо атласа. Навсегда.',
      en: 'Daily challenge archive, the Astrolabe deck, Atlas card back and sky. Forever.',
    },
  },
  star_pass: {
    stars: 300,
    permanent: false,
    title: { ru: 'Звёздный пропуск (30 дн.)', en: 'Star Pass (30 days)' },
    description: {
      ru: 'Премиум-дорожка Звёздного пути на 30 дней: сезонное оформление, вспышки Креста, 20 Билетов и +25% Лучей.',
      en: '30-day premium Star Path track: seasonal cosmetics, Cross flares, 20 Ad-Skip Tickets and +25% Rays.',
    },
  },
  tickets_10: {
    stars: 75,
    permanent: false,
    title: { ru: '10 Билетов без рекламы', en: '10 Ad-Skip Tickets' },
    description: {
      ru: 'Мгновенное получение наград за ролики без ожидания. В честных режимах не действуют.',
      en: 'Claim rewarded bonuses instantly without waiting. Disabled in competitive modes.',
    },
  },
  tickets_30: {
    stars: 175,
    permanent: false,
    title: { ru: '30 Билетов без рекламы', en: '30 Ad-Skip Tickets' },
    description: {
      ru: '30 Билетов без рекламы со скидкой. В честных режимах не действуют.',
      en: '30 Ad-Skip Tickets at a bundle discount. Disabled in competitive modes.',
    },
  },
  tickets_100: {
    stars: 450,
    permanent: false,
    title: { ru: '100 Билетов без рекламы', en: '100 Ad-Skip Tickets' },
    description: {
      ru: 'Большой запас Билетов без рекламы с максимальной выгодой.',
      en: 'Large bundle of Ad-Skip Tickets with the best value.',
    },
  },
  set_aurora: {
    stars: 150,
    permanent: true,
    title: { ru: 'Набор «Северное сияние»', en: 'Northern Lights Set' },
    description: {
      ru: 'Небо, рубашка и эффект Вспышки Креста «Северное сияние». На игру не влияет.',
      en: 'Northern Lights sky, card back and Cross flare effect. Cosmetic only.',
    },
  },
  set_ember: {
    stars: 150,
    permanent: true,
    title: { ru: 'Набор «Тлеющая комета»', en: 'Ember Comet Set' },
    description: {
      ru: 'Небо «Тлеющий закат», рубашка «Комета» и Вспышка Креста «Тлеющая комета».',
      en: 'Ember Dusk sky, Comet card back and Ember Comet Cross flare effect.',
    },
  },
  set_eclipse: {
    stars: 150,
    permanent: true,
    title: { ru: 'Набор «Корона затмения»', en: 'Eclipse Crown Set' },
    description: {
      ru: 'Небо, рубашка и эффект Вспышки Креста «Корона затмения». На игру не влияет.',
      en: 'Eclipse Crown sky, card back and Cross flare effect. Cosmetic only.',
    },
  },
  atlas: {
    stars: 250,
    permanent: true,
    title: { ru: 'Звёздный атлас', en: 'Star Atlas' },
    description: {
      ru: 'Архив вызовов дня, колода «Астролябия», без межстраничной рекламы, рубашка и небо атласа. Навсегда.',
      en: 'Daily challenge archive, the Astrolabe sky, no interstitial ads, the Atlas card back and sky. Forever.',
    },
  },
  supporter: {
    stars: 500,
    permanent: true,
    title: { ru: 'Набор мецената', en: 'Patron Pack' },
    description: {
      ru: 'Всё из «Звёздного атласа», без рекламы, набор мецената и 15 Билетов без рекламы. Спасибо за поддержку!',
      en: 'Everything in Star Atlas, No Ads, Patron cosmetics and 15 Ad-Skip Tickets. Thank you for supporting!',
    },
  },
  back_comet: {
    stars: 75,
    permanent: true,
    title: { ru: 'Рубашка «Комета»', en: 'Comet card back' },
    description: { ru: 'Внешний вид карт. На игру не влияет.', en: 'Card back style. Does not affect play.' },
  },
  back_aurora: {
    stars: 75,
    permanent: true,
    title: { ru: 'Рубашка «Сияние»', en: 'Aurora card back' },
    description: { ru: 'Внешний вид карт. На игру не влияет.', en: 'Card back style. Does not affect play.' },
  },
  sky_aurora: {
    stars: 75,
    permanent: true,
    title: { ru: 'Небо «Северное сияние»', en: 'Northern Lights sky' },
    description: { ru: 'Фон игры. На игру не влияет.', en: 'Game background. Does not affect play.' },
  },
  sky_ember: {
    stars: 75,
    permanent: true,
    title: { ru: 'Небо «Тлеющий закат»', en: 'Ember Dusk sky' },
    description: { ru: 'Фон игры. На игру не влияет.', en: 'Game background. Does not affect play.' },
  },
  tip_small: {
    stars: 25,
    permanent: false,
    title: { ru: 'Звёздочка автору', en: 'A star for the author' },
    description: { ru: 'Спасибо! Чаевые ничего не открывают — просто поддержка.', en: 'Thank you! A tip unlocks nothing — just support.' },
  },
  tip_medium: {
    stars: 100,
    permanent: false,
    title: { ru: 'Созвездие автору', en: 'A constellation for the author' },
    description: { ru: 'Спасибо! Чаевые ничего не открывают — просто поддержка.', en: 'Thank you! A tip unlocks nothing — just support.' },
  },
  tip_large: {
    stars: 250,
    permanent: false,
    title: { ru: 'Галактика автору', en: 'A galaxy for the author' },
    description: { ru: 'Спасибо! Чаевые ничего не открывают — просто поддержка.', en: 'Thank you! A tip unlocks nothing — just support.' },
  },
});

/** Что ещё открывает покупка — чтобы не продать дважды уже открытое. */
export const IMPLIED: Record<string, string[]> = Object.assign(Object.create(null) as Record<string, string[]>, {
  supporter: ['atlas', 'atlas_content', 'no_ads'],
  atlas: ['atlas_content', 'no_ads'],
  starter_pack: ['no_ads'],
});

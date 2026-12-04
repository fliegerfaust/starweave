import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Бесшовный онбординг первых 3 минут (ONB.4):
 * чистый первый запуск (?ff=all) -> 1-я ночь-минипазл (без Сжечь, 0 px HUD) ->
 * упрощённая награда (+5) -> «Первое Знамение» (без Пропустить, переживает F5) ->
 * мгновенная 2-я ночь (Сжечь и 1 Знамение, Δx=Δy=Δw=Δh=0 px) -> упрощённая 1-я Обсерватория.
 */
test.use({ locale: 'ru-RU' });

const AUDIT = readFileSync(new URL('./fit-audit.js', import.meta.url), 'utf8');
const SUIT: Record<string, string> = { s: 'sun', m: 'moon', t: 'star', c: 'comet' };

type Rect = { x: number; y: number; w: number; h: number };
type HudBoxes = {
  frame: Rect;
  scoreWrap: Rect;
  movesStat: Rect;
  actions: Rect;
  deckBtn: Rect;
};

type W = {
  starweave: {
    run: {
      phase: string;
      ante: number;
      omens: { id: string }[];
      night: {
        hand: { rank: number; suit: string }[];
        onboarding?: boolean;
        burnsLeft: number;
        score: number;
        target: number;
      } | null;
      shop: unknown;
    };
  };
  __scene: { busy: boolean; place(h: number, c: number): Promise<void> };
};

async function measureHud(page: Page): Promise<HudBoxes> {
  return page.evaluate(() => {
    const r = (sel: string): Rect => {
      const b = document.querySelector(sel)!.getBoundingClientRect();
      return { x: b.left, y: b.top, w: b.width, h: b.height };
    };
    return {
      frame: r('.hud-frame'),
      scoreWrap: r('.hud-score-wrap'),
      movesStat: r('.hud-row.mid .stat:nth-child(2)'),
      actions: r('.actions'),
      deckBtn: r('.deck-btn'),
    };
  });
}

async function place(page: Page, code: string, cell: number): Promise<void> {
  await page.evaluate(async ({ rank, suit, cell }) => {
    const w = window as unknown as W;
    const i = w.starweave.run.night!.hand.findIndex((c) => c.rank === rank && c.suit === suit);
    await w.__scene.place(i, cell);
  }, { rank: Number(code.slice(0, -1)), suit: SUIT[code.slice(-1)]!, cell });
  await page.waitForFunction(() => !(window as unknown as W).__scene.busy, null, { timeout: 15_000 });
}

test('бесшовный старт, Первое Знамение, 0 px HUD и упрощённая Обсерватория (ONB.4)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/?ff=all');
  await page.waitForSelector('.hud-frame', { timeout: 15_000 });
  await page.waitForFunction(() => !!(window as unknown as Partial<W>).__scene && !(window as unknown as W).__scene.busy, null, { timeout: 15_000 });

  // 1-я ночь онбординга: 8 карт на поле, без «Сжечь», тихая подсказка Лебедя, чистая вёрстка
  const night1Info = await page.evaluate(() => {
    const w = window as unknown as W;
    const burn = document.querySelector('.burn-btn')!;
    const burnGhost = getComputedStyle(burn).visibility === 'hidden';
    const omensGhost = getComputedStyle(document.querySelector('.hud-omens')!).visibility === 'hidden';
    return {
      onboarding: w.starweave.run.night?.onboarding,
      burnGhost,
      omensGhost,
      hasTutorialDoneModal: !!document.querySelector('.tut-done'),
    };
  });
  expect(night1Info).toEqual({ onboarding: true, burnGhost: true, omensGhost: true, hasTutorialDoneModal: false });
  expect(await page.evaluate(AUDIT)).toEqual([]);

  const hud1 = await measureHud(page);
  await page.waitForTimeout(400);
  // Плашка Лебедя onbRow не перекрывает табло .hud-frame и цель .coach-ring
  const coach1Overlap = await page.evaluate(() => {
    const c = document.querySelector('.coach:not(.out)')?.getBoundingClientRect();
    const f = document.querySelector('.hud-frame')?.getBoundingClientRect();
    const r = document.querySelector('.coach-ring.on')?.getBoundingClientRect();
    if (!c || !f) return ['нет плашки или табло на 1-й ночи'];
    const hits = (a: DOMRect, b: DOMRect) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
    const out: string[] = [];
    if (hits(c, f)) out.push(`onbRow перекрыл .hud-frame (c=${Math.round(c.top)}..${Math.round(c.bottom)}, f=${Math.round(f.top)}..${Math.round(f.bottom)})`);
    if (r && hits(c, r)) out.push('onbRow перекрыл целевую клетку');
    return out;
  });
  expect(coach1Overlap).toEqual([]);
  await page.screenshot({ path: `e2e-results/${test.info().project.name}/42-onb-night1.png` });

  // Непрерывный контроль на всём онбординге: плашки .coach, .discovery и .toast никогда не видны одновременно (ONB.6)
  // и счётчик вызовов audio.win() на каждом ходе (чтобы не звучал дважды на победном Кресте).
  await page.evaluate(() => {
    const w = window as unknown as {
      __bannerOverlaps?: string[];
      __bannerTimer?: number;
      __winCalls?: number[];
      starweave: { svc: { audio: { win: () => void } } };
    };
    w.__winCalls = [];
    const origWin = w.starweave.svc.audio.win.bind(w.starweave.svc.audio);
    w.starweave.svc.audio.win = () => {
      w.__winCalls!.push(performance.now());
      return origWin();
    };
    w.__bannerOverlaps = [];
    w.__bannerTimer = window.setInterval(() => {
      const vis = (sel: string) =>
        [...document.querySelectorAll(sel)].filter((el) => parseFloat(getComputedStyle(el).opacity) > 0.15).length;
      const coach = vis('#ui .coach:not(.out)');
      const disc = vis('#ui .discovery:not(.out)');
      const toast = vis('#ui .toast:not(.out)');
      if ((coach > 0 ? 1 : 0) + (disc > 0 ? 1 : 0) + (toast > 0 ? 1 : 0) > 1) {
        w.__bannerOverlaps!.push(`coach=${coach},disc=${disc},toast=${toast}`);
      }
    }, 50);
  });

  // 3 собственных хода до победы через Крест ×2
  await place(page, '3c', 15);
  await page.waitForSelector('#ui .discovery:not(.cross)', { timeout: 5_000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('#ui .discovery:not(.cross)');
    return !!el && parseFloat(getComputedStyle(el).opacity) > 0.9;
  }, null, { timeout: 5_000 });
  const turn1Check = await page.evaluate(() => {
    const w = window as unknown as { __winCalls?: number[] };
    const el = document.querySelector('#ui .discovery:not(.cross)');
    return { text: el?.textContent ?? '', winCount: w.__winCalls?.length ?? 0 };
  });
  expect(turn1Check.text).toContain('Тройка');
  expect(turn1Check.winCount).toBe(1);

  await place(page, '2c', 15);
  const winCountBeforeTurn3 = await page.evaluate(() => (window as unknown as { __winCalls?: number[] }).__winCalls?.length ?? 0);
  await place(page, '4c', 3);
  await page.waitForSelector('#ui .discovery.cross', { timeout: 5_000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('#ui .discovery.cross');
    return !!el && parseFloat(getComputedStyle(el).opacity) > 0.9;
  }, null, { timeout: 5_000 });
  const turn3Check = await page.evaluate((before) => {
    const w = window as unknown as { __winCalls?: number[] };
    const el = document.querySelector('#ui .discovery.cross');
    return { text: el?.textContent ?? '', deltaWins: (w.__winCalls?.length ?? 0) - before };
  }, winCountBeforeTurn3);
  expect(turn3Check.text).toContain('Крест');
  expect(turn3Check.deltaWins).toBe(1);

  // Упрощённая награда (+5 золота, без разбивки 4 строк) появляется только после полного ухода .discovery
  await page.waitForSelector('.modal-panel.reward .btn', { timeout: 10_000 });
  expect(await page.locator('#ui .discovery').count()).toBe(0);
  expect(await page.locator('.modal-panel.reward .scene-rows').count()).toBe(0);
  await page.click('.modal-panel.reward .btn');

  // Экран «Первое Знамение»: без кнопки «Пропустить», 3 Знамения, чистый fit-audit
  await page.waitForSelector('.modal-panel.starter-scene .ware', { timeout: 10_000 });
  expect(await page.locator('.modal-panel.starter-scene .ware').count()).toBe(3);
  expect(await page.locator('.modal-panel.starter-scene .scene-light').count()).toBe(0);
  await page.keyboard.press('Escape');
  expect(await page.locator('.modal-panel.starter-scene').count()).toBe(1);
  await page.waitForFunction(() => !document.querySelector('.modal-backdrop.closing'), null, { timeout: 5_000 });
  expect(await page.evaluate(AUDIT)).toEqual([]);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e-results/${test.info().project.name}/43-onb-starter-omen.png` });

  const night1Overlaps = await page.evaluate(() => {
    const w = window as unknown as { __bannerOverlaps?: string[]; __bannerTimer?: number };
    window.clearInterval(w.__bannerTimer);
    return w.__bannerOverlaps ?? [];
  });
  expect(night1Overlaps, 'плашки 1-й ночи не должны перекрываться').toEqual([]);

  // Перезагрузка (F5) прямо на «Первом Знамении» восстанавливает окно выбора после «Продолжить»
  await page.reload();
  await page.waitForSelector('.menu-primary', { timeout: 15_000 });
  await page.click('.menu-primary');
  await page.waitForSelector('.modal-panel.starter-scene .ware', { timeout: 15_000 });

  await page.evaluate(() => {
    const w = window as unknown as { __bannerOverlaps?: string[]; __bannerTimer?: number };
    w.__bannerOverlaps = [];
    w.__bannerTimer = window.setInterval(() => {
      const vis = (sel: string) =>
        [...document.querySelectorAll(sel)].filter((el) => parseFloat(getComputedStyle(el).opacity) > 0.15).length;
      const coach = vis('#ui .coach:not(.out)');
      const disc = vis('#ui .discovery:not(.out)');
      const toast = vis('#ui .toast:not(.out)');
      if ((coach > 0 ? 1 : 0) + (disc > 0 ? 1 : 0) + (toast > 0 ? 1 : 0) > 1) {
        w.__bannerOverlaps!.push(`coach=${coach},disc=${disc},toast=${toast}`);
      }
    }, 50);
  });

  // Берём первое Знамение -> мгновенный переход во 2-ю ночь (без карты главы)
  await page.locator('.modal-panel.starter-scene .take').first().click();
  await page.waitForFunction(() => {
    const w = window as unknown as Partial<W>;
    return w.starweave?.run?.phase === 'night' && w.starweave.run.omens.length === 1 && !!w.__scene && !w.__scene.busy;
  }, null, { timeout: 15_000 });

  const night2Info = await page.evaluate(() => {
    const burn = document.querySelector('.burn-btn')!;
    const omens = document.querySelector('.hud-omens')!;
    return {
      burnVisible: getComputedStyle(burn).visibility === 'visible',
      omensVisible: getComputedStyle(omens).visibility === 'visible',
    };
  });
  expect(night2Info).toEqual({ burnVisible: true, omensVisible: true });
  expect(await page.evaluate(AUDIT)).toEqual([]);

  // Строгий замер 0 px скачка HUD между 1-й и 2-й ночью
  const hud2 = await measureHud(page);
  for (const key of ['frame', 'scoreWrap', 'movesStat', 'actions', 'deckBtn'] as const) {
    for (const axis of ['x', 'y', 'w', 'h'] as const) {
      expect(Math.abs(hud2[key][axis] - hud1[key][axis]), `HUD ${key}.${axis} сдвинулся`).toBeLessThanOrEqual(0.5);
    }
  }

  // После победы во 2-й ночи открывается упрощённая 1-я Обсерватория (без «Убрать карту» и реролла за рекламу)
  await page.evaluate(async () => {
    const w = window as unknown as W;
    w.starweave.run.night!.score = w.starweave.run.night!.target;
    const cell = (w.starweave.run.night as unknown as { grid: (unknown | null)[] }).grid.findIndex((c) => !c);
    await w.__scene.place(0, cell);
  });
  await page.waitForFunction(() => !(window as unknown as W).__scene.busy, null, { timeout: 15_000 });
  await page.waitForSelector('.modal-panel.reward .btn', { timeout: 10_000 });
  await page.click('.modal-panel.reward .btn');
  await page.waitForSelector('.shop', { timeout: 10_000 });
  const overlaps = await page.evaluate(() => {
    const w = window as unknown as { __bannerOverlaps?: string[]; __bannerTimer?: number };
    window.clearInterval(w.__bannerTimer);
    return w.__bannerOverlaps ?? [];
  });
  expect(overlaps, 'плашки тутора, открытий и тостов не должны перекрываться').toEqual([]);

  const shopInfo = await page.evaluate(() => ({
    hasBanish: [...document.querySelectorAll('.shop-deck .ware-light')].some((el) => el.textContent?.includes('Убрать карту')),
    hasFreeReroll: !!document.querySelector('.shop-rw-reroll'),
  }));
  expect(shopInfo).toEqual({ hasBanish: false, hasFreeReroll: false });
  await page.waitForFunction(() => !document.querySelector('.modal-backdrop.closing'), null, { timeout: 5_000 });
  const shopAudit = ((await page.evaluate(AUDIT)) as string[]).filter((p) => !p.includes('за экраном:'));
  expect(shopAudit).toEqual([]);
  await page.waitForTimeout(450);
  // В 2-колоночной Обсерватории плашка Лебедя не перекрывает ни Знамения, ни Звёздные карты, ни кнопки
  const shopCoachOverlap = await page.evaluate(() => {
    const c = document.querySelector('.coach:not(.out)')?.getBoundingClientRect();
    const omens = document.querySelector('[data-shop="omens"]')?.getBoundingClientRect();
    const items = document.querySelector('[data-shop="items"]')?.getBoundingClientRect();
    const btns = [...document.querySelectorAll('.shop-actions .btn')].map((el) => el.getBoundingClientRect());
    if (!c) return ['нет подсказки 1-й Обсерватории'];
    const hits = (a: DOMRect, b: DOMRect) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
    const out: string[] = [];
    if (c.top < -1 || c.left < -1 || c.right > innerWidth + 1 || c.bottom > innerHeight + 1) out.push('подсказка Обсерватории за экраном');
    if (omens && hits(c, omens)) out.push('подсказка перекрыла Знамения');
    if (btns.some((btn) => hits(c, btn))) out.push('подсказка перекрыла кнопки Обсерватории');
    const twoCol = !!(omens && items && items.left > omens.right - 20);
    if (twoCol && items && hits(c, items)) out.push('подсказка перекрыла Звёздные карты');
    return out;
  });
  expect(shopCoachOverlap).toEqual([]);
  await page.screenshot({ path: `e2e-results/${test.info().project.name}/44-onb-shop1.png` });

  expect(errors).toEqual([]);
});

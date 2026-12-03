import { expect, test, type Page } from '@playwright/test';

/**
 * Первый заход в Обсерваторию (ONB.3): одна тихая неблокирующая подсказка Лебедя («Нить»)
 * без затемнения экрана. При открытом окне поверх (дар ночи, лист) подсказка ждёт его
 * закрытия, а при покупке сразу закрывается.
 */
test.use({ locale: 'ru-RU' });

type A = {
  profile: Record<string, unknown> & { tutorial: string[] };
  run: Record<string, unknown> & { omens: unknown[] };
  runs: { startRun(s: string): void; beginNight(): void; collectReward(): void };
};

async function firstVisit(page: Page, gold: number): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!(window as unknown as { starweave?: unknown }).starweave && !!document.querySelector('.menu-buttons .btn'));
  await page.evaluate(async (gold) => {
    const a = (window as unknown as { starweave: A }).starweave;
    Object.assign(a.profile, { tutorial: [], runs: 0, tutorialDone: true, tutorialFinished: false });
    a.runs.startRun('classic');
    await new Promise((r) => setTimeout(r, 300));
    Object.assign(a.run, { gold, phase: 'reward', reward: { base: 0, moves: 0, burns: 0, interest: 0, total: 0 }, night: null });
    a.runs.collectReward();
  }, gold);
  await page.waitForSelector('.shop');
}

const coachHas = (page: Page, text: string) =>
  page.waitForFunction((text) => !!document.querySelector('.coach .coach-text')?.textContent?.includes(text), text, { timeout: 15_000 });

async function placed(page: Page): Promise<string[]> {
  await page.waitForTimeout(500);
  return page.evaluate(() => {
    const out: string[] = [];
    const b = document.querySelector('.coach')?.getBoundingClientRect();
    const r = document.querySelector('.coach-ring.on')?.getBoundingClientRect();
    if (!b) return ['нет подсказки'];
    if (b.top < -1 || b.left < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1) out.push('подсказка за экраном');
    if (!r) out.push('нет рамки');
    else if (!(b.right <= r.left + 2 || b.left >= r.right - 2 || b.bottom <= r.top + 2 || b.top >= r.bottom - 2)) {
      out.push(`подсказка на цели: b=${Math.round(b.top)}-${Math.round(b.bottom)} r=${Math.round(r.top)}-${Math.round(r.bottom)}`);
    }
    const omens = document.querySelector('[data-shop="omens"]')?.getBoundingClientRect();
    const items = document.querySelector('[data-shop="items"]')?.getBoundingClientRect();
    const btns = [...document.querySelectorAll('.shop-actions .btn')].map((el) => el.getBoundingClientRect());
    const hits = (a: DOMRect, x: DOMRect) => !(a.right <= x.left + 2 || a.left >= x.right - 2 || a.bottom <= x.top + 2 || a.top >= x.bottom - 2);
    if (btns.some((btn) => hits(b, btn))) out.push('подсказка на кнопках Обсерватории');
    if (omens && items && items.left > omens.right - 20) {
      if (hits(b, omens)) out.push('подсказка на Знамениях');
      if (hits(b, items)) out.push('подсказка на Звёздных картах');
    }
    return out;
  });
}

test('первый заход: тихая подсказка Лебедя не запирает экран и закрывается при покупке (ONB.3)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await firstVisit(page, 30);
  await coachHas(page, 'Купи Знамение');
  const failures = await placed(page);
  // Экран не заперт: «Обновить» доступно сразу
  const pe = await page.evaluate(() => getComputedStyle(document.querySelector('.shop-actions .reroll')!).pointerEvents);
  expect(pe).not.toBe('none');
  await page.screenshot({ path: `e2e-results/${test.info().project.name}/39-first-shop.png` });
  await page.locator('[data-shop="omens"] .btn.price').first().click();
  await page.waitForFunction(() => !document.querySelector('.coach'));
  const state = await page.evaluate(() => {
    const a = (window as unknown as { starweave: A }).starweave;
    return { omens: a.run.omens.length, marked: a.profile.tutorial.includes('shop') };
  });
  expect(state).toEqual({ omens: 1, marked: true });
  expect(failures).toEqual([]);
  expect(errors).toEqual([]);
});

test('первый заход без золота на Знамение: совет копить золото и закрытие по «Понятно» (ONB.3)', async ({ page }) => {
  await firstVisit(page, 0);
  await coachHas(page, 'Копи золото');
  await page.locator('.coach-ok').click();
  await page.waitForFunction(() => !document.querySelector('.coach'));
});

test('первый заход ждёт окна: под окном подсказки нет, после — есть (GL.6, ONB.3)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => !!(window as unknown as { starweave?: unknown }).starweave && !!document.querySelector('.menu-buttons .btn'));
  const log = await page.evaluate(async () => {
    const a = (window as unknown as { starweave: A }).starweave;
    Object.assign(a.profile, { tutorial: [], runs: 0, tutorialDone: true, tutorialFinished: false });
    const { modal } = await import('/src/ui/widgets.ts');
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const shown = () => !!document.querySelector('.coach:not(.out)');
    a.runs.startRun('classic');
    await wait(300);
    const reward = modal('итоги ночи', {});
    Object.assign(a.run, { gold: 30, phase: 'reward', reward: { base: 0, moves: 0, burns: 0, interest: 0, total: 0 }, night: null });
    reward.close();
    a.runs.collectReward();
    const gift = modal('дар ночи', {});
    await wait(900);
    const underGift = shown();
    gift.close();
    await wait(900);
    const afterGift = shown();
    const sheet = modal('лист', {});
    await wait(300);
    const underSheet = shown();
    sheet.close();
    await wait(500);
    return { underGift, afterGift, underSheet, afterSheet: shown() };
  });
  expect(log).toEqual({ underGift: false, afterGift: true, underSheet: false, afterSheet: true });
  expect(errors).toEqual([]);
});

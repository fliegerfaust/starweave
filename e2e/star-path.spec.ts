import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const FIT_AUDIT = readFileSync(new URL('./fit-audit.js', import.meta.url), 'utf8');

test.use({ locale: 'ru-RU' });

test('Звёздный путь и Задания: 2 вкладки, восстановление серии и fit-audit без вылезаний', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(m.text());
  });

  // Засеиваем профиль опытного игрока с уровнем Пути, билетом и сорванной серией (проверка S2 #1)
  await page.addInitScript(() => {
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const profile = {
      version: 2,
      runs: 4,
      wins: 1,
      bestAnte: 4,
      bestPlacement: 950,
      linesTotal: 40,
      eclipses: 2,
      maxStake: 1,
      tutorialDone: true,
      unlockedSkies: ['classic', 'twins'],
      omensSeen: ['stardust', 'tripod'],
      bossesSeen: ['veil'],
      combosFound: ['pair', 'three', 'flush'],
      adSkipTickets: 2,
      starPath: { xp: 620, claimedFree: [], claimedPremium: [] },
      streak: { count: 1, lastActiveDate: today, lastClaimDate: '2026-10-01', shieldUsed: true, brokenFrom: 4 },
    };
    localStorage.setItem('starweave.profile.v1', JSON.stringify(profile));
  });

  await page.goto('/?review=1');
  const entry = page.locator('.menu-path >> visible=true').first();
  await expect(entry).toBeVisible();
  await page.screenshot({ path: `e2e-results/${test.info().project.name}/30-home-battlepass.png` });

  // Открываем «Звёздный путь» из главной (Крыло купола на ПК/Пикабу или строка на телефоне)
  await entry.click();
  await page.waitForSelector('.sp-modal');
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity), null, { timeout: 6000 });

  // Проверяем наличие рисованных миниатюр, шпаргалки «Откуда Лучи?» и отсутствие средних точек ·
  await expect(page.locator('.sp-cell .sp-thumb').first()).toBeVisible();
  await expect(page.locator('.sp-milestone')).toBeVisible();
  // На мобилке «Крупная цель» не должна наезжать на список наград, а подписи дорожек не обрезаются сверху (SP.8)
  const overlapCheck = await page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('.sp-body')!.getBoundingClientRect();
    const labels = document.querySelector<HTMLElement>('.sp-lane-labels')!.getBoundingClientRect();
    const rail = document.querySelector<HTMLElement>('.sp-rail-wrap')!.getBoundingClientRect();
    const ms = document.querySelector<HTMLElement>('.sp-milestone')!.getBoundingClientRect();
    const mobile = window.innerWidth < 720;
    return {
      mobile,
      labelsClippedTop: labels.top < body.top - 1,
      milestoneOverlapsRail: mobile && ms.top < rail.bottom - 1,
      milestoneClippedBottom: mobile && ms.bottom > body.bottom + 2,
      railHeight: Math.round(rail.height),
      railScrollable: mobile ? getComputedStyle(document.querySelector('.sp-rail-wrap')!).overflowY : 'desktop',
    };
  });
  expect(overlapCheck.labelsClippedTop, 'подписи дорожек не должны обрезаться сверху').toBe(false);
  expect(overlapCheck.milestoneOverlapsRail, '«Крупная цель» не должна наезжать на список уровней').toBe(false);
  expect(overlapCheck.milestoneClippedBottom, '«Крупная цель» не должна обрезаться снизу').toBe(false);
  expect(overlapCheck.railHeight, 'лента наград должна иметь видимую высоту').toBeGreaterThanOrEqual(110);
  if (overlapCheck.mobile) expect(overlapCheck.railScrollable).toBe('auto');
  await page.screenshot({ path: `e2e-results/${test.info().project.name}/31-star-path-aaa.png` });
  await page.click('.sp-rays-help-btn');
  await expect(page.locator('.sp-rays-card')).toBeVisible();
  await page.screenshot({ path: `e2e-results/${test.info().project.name}/31b-star-path-help.png` });
  await page.click('.sp-rays-help-btn');

  const dots = await page.evaluate(() =>
    [...document.querySelectorAll('.sp-modal *')].filter((e) => !e.childElementCount && e.textContent?.includes('·')).map((e) => e.textContent?.trim()),
  );
  expect(dots, 'никаких средних точек · в окне Звёздного пути').toEqual([]);

  // Вкладка «Звёздный путь»: проверяем отсутствие горизонтального переполнения и обрезки в шапке/подвале
  const pathCheck = await page.evaluate(() => {
    const m = document.querySelector<HTMLElement>('.sp-modal')!;
    return { scrollW: m.scrollWidth, w: m.clientWidth };
  });
  expect(pathCheck.scrollW).toBeLessThanOrEqual(pathCheck.w + 1);
  const auditPath = ((await page.evaluate(FIT_AUDIT)) as string[]).filter(
    (p) => !p.includes('canvas') && !p.includes('за экраном') && !p.includes('sp-cell') && !p.includes('sp-node') && !p.includes('sp-tier') && !p.includes('sp-track-list') && !p.includes('sp-body') && !p.includes('sp-modal') && !p.includes('sp-thumb'),
  );
  expect(auditPath).toEqual([]);

  // Замеряем точную геометрию окна и шапки до переключения (глобальное правило: 0 px скачков!)
  const rectBefore = await page.evaluate(() => {
    const m = document.querySelector<HTMLElement>('.sp-modal')!.getBoundingClientRect();
    const h = document.querySelector<HTMLElement>('.sp-head')!.getBoundingClientRect();
    return { mx: Math.round(m.x), my: Math.round(m.y), mw: Math.round(m.width), mh: Math.round(m.height), hy: Math.round(h.y), hh: Math.round(h.height) };
  });

  // Переключаемся на вкладку «Задания» — обе кнопки («Вернуть серию» и «Забрать день 1») доступны, окно не скачет ни на пиксель
  await page.click('.sp-tab >> nth=1');
  await page.waitForSelector('.sp-streak-grid');
  await expect(page.locator('.sp-streak-acts button', { hasText: 'Вернуть серию' })).toBeVisible();
  await expect(page.locator('.sp-streak-acts button', { hasText: 'Забрать день' })).toBeVisible();

  const rectAfter = await page.evaluate(() => {
    const m = document.querySelector<HTMLElement>('.sp-modal')!.getBoundingClientRect();
    const h = document.querySelector<HTMLElement>('.sp-head')!.getBoundingClientRect();
    return { mx: Math.round(m.x), my: Math.round(m.y), mw: Math.round(m.width), mh: Math.round(m.height), hy: Math.round(h.y), hh: Math.round(h.height) };
  });
  expect(rectAfter, 'переключение вкладок Звёздного пути не должно менять положение и размеры окна/шапки (0 px)').toEqual(rectBefore);

  const questsCheck = await page.evaluate(() => {
    const m = document.querySelector<HTMLElement>('.sp-modal')!;
    return { scrollW: m.scrollWidth, w: m.clientWidth };
  });
  expect(questsCheck.scrollW).toBeLessThanOrEqual(questsCheck.w + 1);
  const auditQuests = ((await page.evaluate(FIT_AUDIT)) as string[]).filter(
    (p) => !p.includes('canvas') && !p.includes('за экраном') && !p.includes('sp-body') && !p.includes('sp-modal'),
  );
  expect(auditQuests).toEqual([]);
  expect(errors).toEqual([]);
});

test('EN locale + Review Tools + styled review checkout without Cyrillic or middle dots (0.7.25)', async ({ browser }) => {
  const ctx = await browser.newContext({ locale: 'en-US', viewport: { width: 375, height: 667 } });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('starweave.settings.v1', JSON.stringify({ lang: 'en', reduceMotion: true }));
    localStorage.setItem('starweave.profile.v1', JSON.stringify({ version: 2, runs: 1, wins: 0, tutorialDone: true }));
  });

  await page.goto('/?review=1');
  await page.waitForSelector('.menu-path');

  // 1. Открываем Библиотеку -> Настройки и проверяем Review Tools на английском (0 кириллицы!)
  await page.click('.menu-handle');
  await page.waitForSelector('.library');
  await page.locator('.library button', { hasText: 'Settings' }).click();
  await page.waitForSelector('.settings-modal');
  await expect(page.locator('.settings-modal', { hasText: 'Review tools' })).toBeVisible();
  await page.locator('.settings-modal button', { hasText: '+350 Star Rays' }).click();
  await page.locator('.settings-modal button', { hasText: 'Complete daily quests' }).click();
  const settingsText = (await page.locator('.settings-modal').innerText()).replace('Русский', '');
  expect(settingsText, 'в английских Настройках не должно быть кириллицы (кроме выбора языка «Русский»)').not.toMatch(/[А-Яа-яЁё]/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // 2. Открываем Star Path в EN — награды уже разблокированы Review Tools, 0 кириллицы, 0 px скачков
  await page.locator('.menu-path >> visible=true').first().click();
  await page.waitForSelector('.sp-modal');
  await expect(page.locator('.sp-cell.is-ready').first()).toBeVisible();
  const spText = await page.locator('.sp-modal').innerText();
  expect(spText, 'в английском Star Path не должно быть кириллицы').not.toMatch(/[А-Яа-яЁё]/);
  expect(spText, 'в английском Star Path не должно быть средних точек ·').not.toContain('·');
  await page.keyboard.press('Escape');

  // 3. Открываем Star Atlas -> нажимаем покупку Starter Pack -> проверяем фирменные кнопки и название (не starter_pack!)
  await page.locator('.menu-buttons button', { hasText: 'Star Atlas' }).click();
  await page.waitForSelector('.atl-buy');
  await page.click('.atl-buy');
  await page.waitForSelector('.rv-card');
  const rvText = await page.locator('.rv-card').innerText();
  expect(rvText).not.toMatch(/[А-Яа-яЁё]/);
  expect(rvText).not.toContain('starter_pack');
  expect(rvText).not.toContain('·');
  await expect(page.locator('.rv-card .btn-primary')).toBeVisible();
  await expect(page.locator('.rv-card .btn-secondary')).toBeVisible();
  await page.click('.rv-card .btn-secondary');
  expect(errors).toEqual([]);
  await ctx.close();
});

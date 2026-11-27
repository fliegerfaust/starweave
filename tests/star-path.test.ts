import { describe, expect, it, vi } from 'vitest';
import { allContent } from '../src/core/content/pools';
import { newRun } from '../src/core/run';
import { restoreFromCloud } from '../src/meta/cloud-restore';
import { emptyProfile, grantTickets, sanitizeProfile, spendTicket } from '../src/meta/profile';
import { recordEvent } from '../src/meta/progress';
import {
  ALL_QUESTS_BONUS_RAYS,
  advanceDailyQuests,
  claimDailyQuest,
  ensureDailyQuests,
  QUEST_LIST,
  rerollDailyQuest,
} from '../src/meta/quests';
import {
  claimAllStarPath,
  claimStarPathTier,
  computeRunRays,
  MAX_RUN_RAYS,
  PRESTIGE_STEP_RAYS,
  retroactiveRays,
  STAR_PATH_MAX_LEVEL,
  STAR_PATH_MAX_XP,
  STAR_PATH_TIERS,
  starPathProgress,
  TUTORIAL_COMPLETE_RAYS,
} from '../src/meta/star-path';
import { canClaimStreakToday, canRestoreStreak, claimStreakToday, recordStreakActivity, restoreStreak } from '../src/meta/streak';
import { KEYS, storage } from '../src/meta/storage';
import type { Platform } from '../src/platform';

describe('Звёздный путь (SP.2)', () => {
  it('30 ступеней на 14 400 Лучей и бесконечный престиж-хвост', () => {
    expect(STAR_PATH_TIERS).toHaveLength(30);
    expect(STAR_PATH_MAX_LEVEL).toBe(30);
    expect(STAR_PATH_MAX_XP).toBe(14_400);
    expect(starPathProgress(0)).toMatchObject({ level: 0, inLevel: 0, needed: 100 });
    expect(starPathProgress(100)).toMatchObject({ level: 1, inLevel: 0, needed: 120 });
    expect(starPathProgress(14_400)).toMatchObject({ level: 30, prestige: 0, inLevel: 0, needed: PRESTIGE_STEP_RAYS });
    expect(starPathProgress(14_400 + 2 * PRESTIGE_STEP_RAYS + 250)).toMatchObject({ level: 30, prestige: 2, inLevel: 250 });
  });

  it('анти-абьюз и потолок Лучей за забег', () => {
    const run = newRun({ seed: 7, unlocks: allContent() });
    expect(computeRunRays(run, false)).toBe(0);
    run.stats.linesIgnited = 9;
    run.stats.nightsWon = 4;
    run.stats.crosses = 2;
    expect(computeRunRays(run, false)).toBe(4 * 15 + 3 * 5 + 2 * 5);
    // Архив и вызов друга не дают Лучей
    expect(computeRunRays({ ...run, archive: true }, true)).toBe(0);
    expect(computeRunRays({ ...run, challenge: { ante: 3, best: 500 } }, true)).toBe(0);
    // Потолок 600 Лучей
    run.stats.nightsWon = 60;
    expect(computeRunRays(run, true)).toBe(MAX_RUN_RAYS);
  });

  it('правило ИЛИ для колоды: уже открытая колода выдаёт 2 Билета без рекламы', () => {
    const p = emptyProfile();
    p.starPath = { seasonId: 's1', xp: 500, claimedFree: [], claimedPremium: [] };
    p.unlockedSkies.push('twins');
    const r = claimStarPathTier(p, 3, 'free', false);
    expect(r.claimed).toBe(true);
    expect(r.ticketsAdded).toBe(2);
    expect(p.adSkipTickets).toBe(2);
    // Повторный сбор невозможен
    expect(claimStarPathTier(p, 3, 'free', false).claimed).toBe(false);
  });

  it('премиум-дорожка требует активного Пропуска и даёт только косметику/билеты', () => {
    const p = emptyProfile();
    p.starPath = { seasonId: 's1', xp: 1000, claimedFree: [], claimedPremium: [] };
    expect(claimStarPathTier(p, 1, 'premium', false).claimed).toBe(false);
    expect(claimStarPathTier(p, 1, 'premium', true).claimed).toBe(true);
    expect(p.earnedCosmetics).toContain('frame:meridian');
    const all = claimAllStarPath(p, true);
    expect(all.count).toBeGreaterThan(0);
  });

  it('ретроактивный расчёт ограничен потолком 4 250 Лучей', () => {
    expect(retroactiveRays({ runs: 0, wins: 0, eclipses: 0 })).toBe(0);
    expect(retroactiveRays({ runs: 100, wins: 50, eclipses: 100 })).toBe(4250);
  });
});

describe('Ежедневные задания (SP.2)', () => {
  it('детерминированно выбирает 3 слота на дату, 1 замена в день, ×2 награда и бонус за все 3', () => {
    const p = emptyProfile();
    const { state } = ensureDailyQuests(p, '2026-11-26');
    expect(state.quests).toHaveLength(3);
    expect(QUEST_LIST.length).toBeGreaterThanOrEqual(15);

    const beforeId = state.quests[0]!.id;
    expect(rerollDailyQuest(p, 0, '2026-11-26')).toBe(true);
    expect(p.quests!.quests[0]!.id).not.toBe(beforeId);
    expect(rerollDailyQuest(p, 1, '2026-11-26')).toBe(false);

    // Выполняем все 3 задания
    advanceDailyQuests(p, { lines: 20, pairs: 10, burns: 10, gold: 50, shopBuys: 5, crosses: 5, flushes: 5, straights: 5, bestMove: 2000, brightNights: 2, nightsWon: 5, eclipses: 3, dailyLines: 5, anteReached: 5, myths: 2 }, '2026-11-26');
    const c0 = claimDailyQuest(p, 0, { doubled: true, date: '2026-11-26' });
    expect(c0.ok).toBe(true);
    expect(c0.raysAdded).toBe(120); // 60 × 2
    // Повторное удвоение в тот же день не срабатывает
    const c1 = claimDailyQuest(p, 1, { doubled: true, date: '2026-11-26' });
    expect(c1.raysAdded).toBe(80);
    const c2 = claimDailyQuest(p, 2, { date: '2026-11-26' });
    expect(c2.allBonusAdded).toBe(ALL_QUESTS_BONUS_RAYS);
  });

  it('автозачисление выполненных вчера незабранных заданий при смене даты', () => {
    const p = emptyProfile();
    ensureDailyQuests(p, '2026-11-25');
    advanceDailyQuests(p, { lines: 20, pairs: 10, burns: 10, gold: 50, shopBuys: 5 }, '2026-11-25');
    const next = ensureDailyQuests(p, '2026-11-26');
    expect(next.autoRays).toBeGreaterThanOrEqual(60);
    expect(p.quests!.date).toBe('2026-11-26');
  });
});

describe('Серия 7 дней и Щит серии (SP.2)', () => {
  it('7 дней, бесплатный Щит на 1 пропуск, восстановление при пропуске 2 дней, защита от часов назад', () => {
    const p = emptyProfile();
    expect(recordStreakActivity(p, '2026-11-20')).toBe(true);
    expect(canClaimStreakToday(p, '2026-11-20')).toBe(true);
    expect(claimStreakToday(p, { date: '2026-11-20' })).toMatchObject({ ok: true, day: 1, raysAdded: 50 });

    // Пропускаем 21-е число -> 22-го Щит серии спасает серию (день 2)
    expect(recordStreakActivity(p, '2026-11-22')).toBe(true);
    expect(p.streak!.shieldUsed).toBe(true);
    expect(claimStreakToday(p, { date: '2026-11-22' })).toMatchObject({ ok: true, day: 2, ticketsAdded: 1 });

    // Перевод часов назад игнорируется
    expect(recordStreakActivity(p, '2026-11-21')).toBe(false);

    // Второй пропуск на той же неделе (22 -> 24, Щит уже потрачен) даёт шанс восстановить
    expect(recordStreakActivity(p, '2026-11-24')).toBe(true);
    expect(canRestoreStreak(p, '2026-11-24')).toBe(true);
    expect(restoreStreak(p, '2026-11-24')).toBe(true);
    expect(p.streak!.count).toBe(3);
  });
});

describe('Билеты, progress.ts и защита облака (SP.3)', () => {
  it('идемпотентное начисление и списание билетов', () => {
    const p = emptyProfile();
    expect(grantTickets(p, 10, 'tx-1')).toBe(true);
    expect(grantTickets(p, 10, 'tx-1')).toBe(false);
    expect(p.adSkipTickets).toBe(10);
    expect(spendTicket(p)).toBe(true);
    expect(p.adSkipTickets).toBe(9);
  });

  it('разовый подарок +50 Лучей за обучение и санитизация битых квестов', () => {
    const p = emptyProfile();
    const run = newRun({ seed: 1, unlocks: allContent() });
    run.tutorial = true;
    const r1 = recordEvent(p, run, { e: 'tutorialComplete' });
    expect(r1.raysAdded).toBe(TUTORIAL_COMPLETE_RAYS);
    const r2 = recordEvent(p, run, { e: 'tutorialComplete' });
    expect(r2.raysAdded).toBeUndefined();

    const clean = sanitizeProfile({ version: 2, quests: { date: '2026-11-26', quests: [{ id: '__proto__', progress: 5, claimed: false }] }, adSkipTickets: 5000 });
    expect(clean.quests).toBeUndefined();
    expect(clean.adSkipTickets).toBe(999);
  });

  it('restoreFromCloud не затирает рабочий профиль битым JSON из облака', async () => {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    });
    const valid = JSON.stringify(emptyProfile());
    storage.set(KEYS.profile, valid);
    const brokenPlatform = {
      cloudFirst: true,
      cloudLoad: async () => ({ [KEYS.profile]: '{not json' }),
    } as unknown as Platform;
    await restoreFromCloud(brokenPlatform);
    expect(storage.get(KEYS.profile)).toBe(valid);
  });
});

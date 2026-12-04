import { describe, expect, it } from 'vitest';
import { apply, newLoggedRun, replay } from '../src/core/commands';
import { EARLY_SHOP_OMENS, ONBOARDING_NIGHT, STARTER_OMEN_IDS, STARTER_SYNERGY, codeOfCard } from '../src/core/content/onboarding';
import { allContent, ladderAt } from '../src/core/content/pools';
import { canExtraBurn, placeCard } from '../src/core/night';
import { canDoubleReward, collectReward, leaveShop, newRun } from '../src/core/run';
import { deserializeRun, serializeRun } from '../src/core/save';
import { createOmen } from '../src/core/omen-instance';
import { banishServicePrice, canFreeReroll, isOnboardingShop } from '../src/core/shop';
import { emptyProfile } from '../src/meta/profile';
import { unlocksFor } from '../src/meta/progress';
import type { Card, GameEvent, RunState } from '../src/core/types';

function freshOnboardingRun(seed = 42) {
  return newLoggedRun({ seed, skyId: 'classic', onboarding: true, unlocks: unlocksFor(emptyProfile(), false) });
}

const handIndex = (run: RunState, code: string) => run.night!.hand.findIndex((c) => codeOfCard(c) === code);
const ignite = (ev: GameEvent[]) => ev.find((e) => e.t === 'ignite') as Extract<GameEvent, { t: 'ignite' }> | undefined;

describe('бесшовный онбординг первой главы (ONB.1)', () => {
  it('1-я ночь: 8 карт на небе, 4 в руке, 7 сверху добора, без сжигания и рекламы', () => {
    const run = freshOnboardingRun();
    apply(run, { c: 'startNight' });
    const n = run.night!;
    expect(n.onboarding).toBe(true);
    expect(n.gentle).toBeUndefined();
    expect(n.target).toBe(ONBOARDING_NIGHT.target);
    expect(n.movesLeft).toBe(ONBOARDING_NIGHT.moves);
    expect(n.burnsLeft).toBe(0);
    expect(canExtraBurn(run)).toBe(false);
    expect(n.grid.filter(Boolean)).toHaveLength(8);
    expect(n.hand.map(codeOfCard)).toEqual([...ONBOARDING_NIGHT.hand]);
    expect(n.drawPile.slice(-ONBOARDING_NIGHT.draws.length).reverse().map(codeOfCard)).toEqual([...ONBOARDING_NIGHT.draws]);
  });

  it('идеальная ветка: Тройка (132) → подготовка → Крест ×2 (698) → упрощённая награда +5', () => {
    const run = freshOnboardingRun();
    apply(run, { c: 'startNight' });
    const ev1 = apply(run, { c: 'place', hand: handIndex(run, '3c'), cell: 15 });
    expect(ignite(ev1)!.score.total).toBe(132);
    // После хода приходит 4c
    expect(run.night!.hand.map(codeOfCard)).toContain('4c');
    // Ход 2: кладёт 2c в клетку 15 (столбец 3)
    apply(run, { c: 'place', hand: handIndex(run, '2c'), cell: 15 });
    // Ход 3: взрыв Креста ×2 в клетке 3 картой 4c
    const ev3 = apply(run, { c: 'place', hand: handIndex(run, '4c'), cell: 3 });
    expect(ignite(ev3)!.score.total).toBe(698);
    expect(run.phase).toBe('reward');
    expect(run.reward).toEqual({ base: 5, moves: 0, burns: 0, interest: 0, total: 5 });
    expect(canDoubleReward(run)).toBe(false);
  });

  it('слабая и симметричная ветки тоже гарантированно побеждают за 3 хода', () => {
    // Худший выбор на 1-м ходе (2c → 46) + не-Комета на 2-м (7m в 15) + 4c в 3 → 46 + 318 = 364 >= 280
    const weak = freshOnboardingRun();
    apply(weak, { c: 'startNight' });
    apply(weak, { c: 'place', hand: handIndex(weak, '2c'), cell: 15 });
    apply(weak, { c: 'place', hand: handIndex(weak, '7m'), cell: 15 });
    apply(weak, { c: 'place', hand: handIndex(weak, '4c'), cell: 3 });
    expect(weak.phase).toBe('reward');

    // Симметричная ветка: ход 1 в клетку 3 (верхний ряд), ход 2 4c в 3, ход 3 3c в 15 → Крест 712
    const sym = freshOnboardingRun();
    apply(sym, { c: 'startNight' });
    apply(sym, { c: 'place', hand: handIndex(sym, '5s'), cell: 3 });
    apply(sym, { c: 'place', hand: handIndex(sym, '4c'), cell: 3 });
    apply(sym, { c: 'place', hand: handIndex(sym, '3c'), cell: 15 });
    expect(sym.phase).toBe('reward');
  });

  it('после 1-й ночи: выбор 1 из 3 Знамений на map (без Обсерватории) → 2-я ночь → простая Обсерватория', () => {
    const run = freshOnboardingRun();
    apply(run, { c: 'startNight' });
    apply(run, { c: 'place', hand: handIndex(run, '3c'), cell: 15 });
    apply(run, { c: 'place', hand: handIndex(run, '2c'), cell: 15 });
    apply(run, { c: 'place', hand: handIndex(run, '4c'), cell: 3 });
    apply(run, { c: 'collectReward' });

    expect(run.phase).toBe('map');
    expect(run.shop).toBeNull();
    expect(run.gold).toBe(9); // 4 стартовых + 5 за 1-ю ночь
    expect(run.pending).toEqual([{ kind: 'starterOmen', options: [...STARTER_OMEN_IDS] }]);

    // Выбираем Знамение — сразу двигаемся на шаг 1 (Полночь 1-й главы)
    apply(run, { c: 'choose', index: 1 });
    expect(run.omens.map((o) => o.id)).toEqual(['beacon']);
    expect(run.pending).toHaveLength(0);
    expect(run.chapter.at).toBe(1);

    // 2-я ночь: сжигание уже открыто, процентов в награде ещё нет
    apply(run, { c: 'startNight' });
    expect(run.night!.onboarding).toBeUndefined();
    expect(run.night!.burnsLeft).toBe(3);
    // Симулируем победу на 2-й ночи и выход в первую Обсерваторию
    run.night!.score = run.night!.target;
    run.phase = 'reward';
    run.reward = { base: 4, moves: 2, burns: 3, interest: 0, total: 9 };
    collectReward(run);
    expect(run.phase).toBe('shop');
    expect(isOnboardingShop(run)).toBe(true);
    expect(banishServicePrice(run)).toBeNull();
    expect(canFreeReroll(run)).toBe(false);
    expect(run.shop!.omens.some((o) => o.kind === 'omen' && o.omenId === 'miser')).toBe(false);
    const shopIds = run.shop!.omens.filter((o) => o.kind === 'omen').map((o) => o.omenId);
    expect(shopIds.every((id) => EARLY_SHOP_OMENS.includes(id))).toBe(true);
    expect(STARTER_SYNERGY.beacon).toContain(shopIds[0]);

    // После 3-й ночи (Затмение) — обычная Обсерватория
    leaveShop(run);
    run.stats.nightsWon = 3;
    expect(isOnboardingShop(run)).toBe(false);
  });

  it('Маяк (beacon): оставляет на поле только выложенную карту, а прошлый маяк гаснет', () => {
    const run = newRun({ seed: 11, skyId: 'classic' });
    run.omens.push(createOmen(run, 'beacon'));
    apply(run, { c: 'route', node: 0 });
    apply(run, { c: 'startNight' });
    const n = run.night!;
    n.grid = Array(16).fill(null);
    const card = (id: number, rank: number, suit: Card['suit']): Card => ({ id, rank, suit });
    n.grid[0] = card(901, 4, 'sun');
    n.grid[1] = card(902, 4, 'moon');
    n.grid[2] = card(903, 7, 'star');
    const closing1 = card(904, 2, 'comet');
    n.hand = [closing1, card(905, 5, 'sun'), card(906, 6, 'moon'), card(907, 8, 'star')];
    placeCard(run, 0, 3);
    expect(n.grid[0]).toBeNull();
    expect(n.grid[1]).toBeNull();
    expect(n.grid[2]).toBeNull();
    expect(n.grid[3]?.id).toBe(closing1.id);

    // Следующая линия через прошлый маяк в клетке 3: старый маяк гаснет, остаётся новая закрывающая карта
    n.grid[7] = card(908, 3, 'sun');
    n.grid[11] = card(909, 6, 'comet');
    const closing2 = card(910, 9, 'star');
    n.hand[0] = closing2;
    placeCard(run, 0, 15);
    expect(n.grid[3]).toBeNull();
    expect(n.grid[7]).toBeNull();
    expect(n.grid[11]).toBeNull();
    expect(n.grid[15]?.id).toBe(closing2.id);
  });

  it('Золотой дождь (goldRain): +1 золото за каждую собранную линию (и +2 за Крест)', () => {
    const run = newRun({ seed: 12, skyId: 'classic' });
    run.omens.push(createOmen(run, 'goldRain'));
    apply(run, { c: 'route', node: 0 });
    apply(run, { c: 'startNight' });
    const n = run.night!;
    const before = run.gold;
    n.grid = Array(16).fill(null);
    const card = (id: number, rank: number, suit: Card['suit']): Card => ({ id, rank, suit });
    n.grid[0] = card(911, 2, 'sun');
    n.grid[1] = card(912, 2, 'moon');
    n.grid[2] = card(913, 5, 'star');
    n.grid[7] = card(914, 6, 'comet');
    n.grid[11] = card(915, 6, 'sun');
    n.grid[15] = card(916, 9, 'moon');
    n.hand = [card(917, 4, 'star'), card(918, 3, 'moon'), card(919, 7, 'sun'), card(920, 8, 'comet')];
    placeCard(run, 0, 3);
    expect(run.gold - before).toBe(2);
  });

  it('replay(log) и сериализация сохраняют онбординг и выбор starterOmen', () => {
    const run = freshOnboardingRun(77);
    apply(run, { c: 'startNight' });
    apply(run, { c: 'place', hand: handIndex(run, '3c'), cell: 15 });
    apply(run, { c: 'place', hand: handIndex(run, '2c'), cell: 15 });
    apply(run, { c: 'place', hand: handIndex(run, '4c'), cell: 3 });
    apply(run, { c: 'collectReward' });

    const restoredPending = deserializeRun(serializeRun(run));
    expect(restoredPending).toEqual(run);

    apply(run, { c: 'choose', index: 0 });
    apply(run, { c: 'startNight' });

    const replayed = replay(run.log!);
    expect(replayed).toEqual(run);
  });

  it('вызов дня и вызов друга не получают onboarding', () => {
    const daily = newRun({ seed: 1, daily: true, dailyDate: '2026-12-03', onboarding: true });
    const challenge = newRun({ seed: 1, challenge: { ante: 2, best: 500 }, onboarding: true });
    expect(daily.onboarding).toBeUndefined();
    expect(challenge.onboarding).toBeUndefined();
    expect(ladderAt(allContent(), 1).trophies).toBe(true);
  });
});

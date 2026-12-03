import { describe, expect, it } from 'vitest';
import { apply, newLoggedRun, replay } from '../src/core/commands';
import { ONBOARDING_NIGHT, STARTER_OMEN_IDS, codeOfCard } from '../src/core/content/onboarding';
import { allContent, ladderAt } from '../src/core/content/pools';
import { canExtraBurn } from '../src/core/night';
import { canDoubleReward, collectReward, leaveShop, newRun } from '../src/core/run';
import { deserializeRun, serializeRun } from '../src/core/save';
import { banishServicePrice, canFreeReroll, isOnboardingShop } from '../src/core/shop';
import { emptyProfile } from '../src/meta/profile';
import { unlocksFor } from '../src/meta/progress';
import type { GameEvent, RunState } from '../src/core/types';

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
    expect(run.omens.map((o) => o.id)).toEqual(['crossroads']);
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

    // После 3-й ночи (Затмение) — обычная Обсерватория
    leaveShop(run);
    run.stats.nightsWon = 3;
    expect(isOnboardingShop(run)).toBe(false);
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

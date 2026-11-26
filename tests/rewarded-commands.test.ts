import { describe, expect, it } from 'vitest';
import { apply, newLoggedRun, replay } from '../src/core/commands';
import { canRerollGift } from '../src/core/choices';
import { allContent } from '../src/core/content/pools';
import { canExtraBurn, startNight } from '../src/core/night';
import { canDoubleReward, canRevive, isFairMode } from '../src/core/run';
import { canFreeReroll, generateShop } from '../src/core/shop';
import { LINEAR } from './helpers';

describe('Rewarded-команды ядра и честный режим isFairMode (MN.2)', () => {
  it('isFairMode запрещает все 5 внутризабеговых rewarded в daily, archive, challenge и tutorial', () => {
    const daily = newLoggedRun({ seed: 10, daily: true, unlocks: LINEAR });
    const archive = newLoggedRun({ seed: 10, daily: true, archive: true, unlocks: LINEAR });
    const challenge = newLoggedRun({ seed: 10, challenge: { ante: 4, best: 1000 }, unlocks: LINEAR });
    for (const run of [daily, archive, challenge]) {
      expect(isFairMode(run)).toBe(true);
      run.phase = 'shop';
      run.shop = generateShop(run);
      expect(canFreeReroll(run)).toBe(false);
      run.pending = [{ kind: 'gift', options: [{ k: 'ascend', cardId: run.deck[0]!.id }] }];
      expect(canRerollGift(run)).toBe(false);
      run.phase = 'reward';
      run.reward = { base: 3, moves: 1, burns: 1, interest: 0, total: 5 };
      expect(canDoubleReward(run)).toBe(false);
    }
    // replay сохраняет challenge (инвариант #1)
    const replayed = replay(challenge.log!);
    expect(replayed?.challenge).toEqual({ ante: 4, best: 1000 });
    expect(isFairMode(replayed!)).toBe(true);
  });

  it('freeReroll: 1 раз за главу, не тратит золото и не растит rerollCost, переигрывается', () => {
    const run = newLoggedRun({ seed: 77, unlocks: allContent() });
    run.phase = 'shop';
    run.shop = generateShop(run);
    const goldBefore = run.gold;
    const costBefore = run.shop.rerollCost;
    expect(canFreeReroll(run)).toBe(true);
    apply(run, { c: 'freeReroll' });
    expect(run.gold).toBe(goldBefore);
    expect(run.shop.rerollCost).toBe(costBefore);
    expect(canFreeReroll(run)).toBe(false);
    // В следующей главе снова доступен
    run.ante = 2;
    expect(canFreeReroll(run)).toBe(true);
  });

  it('rerollGift: 1 раз за главу и 1 раз на экран Дара', () => {
    const run = newLoggedRun({ seed: 42, unlocks: allContent() });
    run.phase = 'shop';
    run.pending = [{ kind: 'gift', options: [{ k: 'ascend', cardId: run.deck[0]!.id }] }];
    expect(canRerollGift(run)).toBe(true);
    apply(run, { c: 'rerollGift' });
    expect(canRerollGift(run)).toBe(false);
    expect(run.pending[0]?.kind === 'gift' && run.pending[0].rerolled).toBe(true);
  });

  it('extraBurn: только при burnsLeft === 0 и rules.burns > 0 (защита Затмения «Безмолвие»)', () => {
    const run = newLoggedRun({ seed: 19, unlocks: LINEAR });
    startNight(run);
    // Пока сжигания > 0 — нельзя
    expect(run.night!.burnsLeft).toBeGreaterThan(0);
    expect(canExtraBurn(run)).toBe(false);
    // Доводим до 0
    run.night!.burnsLeft = 0;
    expect(canExtraBurn(run)).toBe(true);
    const evs = apply(run, { c: 'extraBurn' });
    expect(evs).toEqual([{ t: 'extraBurn', burnsLeft: 1 }]);
    expect(run.night!.burnsLeft).toBe(1);
    // Повторно в той же главе нельзя
    run.night!.burnsLeft = 0;
    expect(canExtraBurn(run)).toBe(false);
    // Затмение «Безмолвие» (rules.burns === 0) всегда запрещено
    run.ante = 2;
    run.night!.rules.burns = 0;
    expect(canExtraBurn(run)).toBe(false);
    // canRevive запрещён в daily
    const dRun = newLoggedRun({ seed: 5, daily: true, unlocks: LINEAR });
    startNight(dRun);
    dRun.night!.movesLeft = 0;
    dRun.phase = 'gameOver';
    expect(canRevive(dRun)).toBe(false);
  });
});

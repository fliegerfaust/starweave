import { cloneCard } from '../deck';
import { shuffle } from '../rng';
import type { Card, RunState, Suit } from '../types';
import { OMENS } from './omens';

export type CardCode = `${number}${'s' | 'm' | 't' | 'c'}`;

const SUIT_BY_CODE: Record<string, Suit> = { s: 'sun', m: 'moon', t: 'star', c: 'comet' };
const CODE_BY_SUIT: Record<Suit, 's' | 'm' | 't' | 'c'> = { sun: 's', moon: 'm', star: 't', comet: 'c' };

/** Код карты для сценариев и тестов (`3s`, `9t`). */
export function codeOfCard(card: Pick<Card, 'rank' | 'suit'>): CardCode {
  return `${card.rank}${CODE_BY_SUIT[card.suit]}` as CardCode;
}

/** Извлекает копию карты из колоды по её коду. */
export function takeCardByCode(deck: readonly Card[], code: CardCode): Card {
  const rank = Number(code.slice(0, -1));
  const suit = SUIT_BY_CODE[code.slice(-1)]!;
  const card = deck.find((c) => c.rank === rank && c.suit === suit);
  if (!card) throw new Error(`В колоде нет карты ${code}`);
  return cloneCard(card);
}

/**
 * Бесшовная 1-я ночь онбординга (ONB.1): полузаполненное небо 4×4, собственное решение
 * на первом же ходу (закрыть ряд 3 в клетке 15 или ряд 0 в клетке 3) и авторский Крест ×2.
 */
export const ONBOARDING_NIGHT = {
  target: 280,
  moves: 12,
  burns: 0,
  rewardGold: 5,
  board: [
    { cell: 0, code: '4s' },
    { cell: 1, code: '4m' },
    { cell: 2, code: '1t' },
    { cell: 7, code: '6c' },
    { cell: 11, code: '8c' },
    { cell: 12, code: '3s' },
    { cell: 13, code: '5m' },
    { cell: 14, code: '3t' },
  ] as readonly { cell: number; code: CardCode }[],
  hand: ['3c', '5s', '2c', '7m'] as readonly CardCode[],
  draws: ['4c', '9c', '4t', '7c', '5t', '8s', '6m'] as readonly CardCode[],
} as const;

/** Три наглядных Знамения для бесплатного выбора после 1-й ночи онбординга (ONB.5). */
export const STARTER_OMEN_IDS = ['diagonalSight', 'beacon', 'goldRain'] as const;

/** Курируемый лёгкий пул Знамений 1-й главы онбординга: 0 жаргона, 0 закрытых механик (ONB.5). */
export const EARLY_SHOP_OMENS: readonly string[] = [
  'stardust',
  'horizon',
  'pillar',
  'pyre',
  'abacus',
  'sunWorship',
  'moonTide',
  'highNoon',
  'diagonalSight',
  'beacon',
  'goldRain',
  'crossroads',
  'wideSky',
  'hoarder',
  'rainbow',
];

/** Синергийные пары в 1-й слот 1-й Обсерватории для выбранного стартового Знамения (ONB.5). */
export const STARTER_SYNERGY: Readonly<Record<string, readonly string[]>> = {
  diagonalSight: ['crossroads', 'wideSky', 'rainbow'],
  beacon: ['wideSky', 'highNoon', 'sunWorship'],
  goldRain: ['hoarder', 'abacus', 'diagonalSight'],
};

/** Варианты стартового Знамения: из курируемого пула, без повторов уже имеющихся. */
export function starterOmenOptions(run: RunState): string[] {
  const owned = new Set(run.omens.map((o) => o.id));
  const picks = STARTER_OMEN_IDS.filter((id) => Object.hasOwn(OMENS, id) && !owned.has(id));
  return picks.length ? picks : run.unlocks.omens.filter((id) => Object.hasOwn(OMENS, id) && !owned.has(id)).slice(0, 3);
}

/** Раскладывает предзаполненную 1-ю ночь онбординга: 8 карт на поле, 4 в руке, 7 сверху добора. */
export function setupOnboardingNight(run: RunState): {
  gridCards: { cell: number; card: Card }[];
  hand: Card[];
  drawPile: Card[];
} {
  const used = new Set<CardCode>([
    ...ONBOARDING_NIGHT.board.map((x) => x.code),
    ...ONBOARDING_NIGHT.hand,
    ...ONBOARDING_NIGHT.draws,
  ]);
  const gridCards = ONBOARDING_NIGHT.board.map((x) => ({ cell: x.cell, card: takeCardByCode(run.deck, x.code) }));
  const hand = ONBOARDING_NIGHT.hand.map((c) => takeCardByCode(run.deck, c));
  const draws = ONBOARDING_NIGHT.draws.map((c) => takeCardByCode(run.deck, c));
  const rest = shuffle(
    run.rng,
    run.deck.filter((c) => !used.has(codeOfCard(c))).map(cloneCard),
  );
  // Добор снимает карты с конца стопки (`drawPile.pop()`).
  return { gridCards, hand, drawPile: [...rest, ...draws.reverse()] };
}

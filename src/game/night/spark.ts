import { cardSuits } from '@/core/deck';
import { activeCells } from '@/core/grid';
import type { Card, Line, NightState, Suit } from '@/core/types';

export type SparkKind = 'none' | 'rank' | 'suit' | 'straight';

export interface CellSpark {
  strength: number;
  kind: SparkKind;
  rank: number;
  suit: Suit | null;
  matchCells: number[];
}

const RANK_PRIORITY: Record<SparkKind, number> = { none: 0, straight: 1, suit: 2, rank: 3 };

function canStraight(cards: readonly Card[], candidate: Card, activeLen: number, gaps: number): boolean {
  const ranks: number[] = [candidate.rank];
  for (const c of cards) {
    if (ranks.includes(c.rank)) return false;
    ranks.push(c.rank);
  }
  let min = ranks[0]!;
  let max = ranks[0]!;
  for (let i = 1; i < ranks.length; i++) {
    const r = ranks[i]!;
    if (r < min) min = r;
    if (r > max) max = r;
  }
  // При 1 карте на линии требуем строго соседний ранг, чтобы не засветить полполя
  if (cards.length === 1) return max - min === 1;
  return max - min <= activeLen - 1 + gaps;
}

function commonSuit(cards: readonly Card[], candidate: Card): Suit | null {
  const candSuits = cardSuits(candidate);
  for (const suit of candSuits) {
    let ok = true;
    for (const c of cards) {
      if (!cardSuits(c).includes(suit)) {
        ok = false;
        break;
      }
    }
    if (ok) return suit;
  }
  return null;
}

/**
 * Анализатор «Умной искры» для первых забегов (ONB.2): находит пустые клетки, где
 * выбранная карта в руке складывается с 1–2 уже лежащими картами линии по рангу,
 * масти или порядку. Линии с 3+ картами пропускаются — их уже покрывает `Forecast`.
 * Пишет результат в переиспользуемый буфер `out` (0 аллокаций при повторных вызовах).
 */
export function analyzeSparks(
  night: NightState,
  lines: readonly Line[],
  handIndex: number | null,
  out: CellSpark[],
): void {
  const total = night.grid.length;
  while (out.length < total) out.push({ strength: 0, kind: 'none', rank: 0, suit: null, matchCells: [] });
  for (let i = 0; i < total; i++) {
    const cell = out[i]!;
    cell.strength = 0;
    cell.kind = 'none';
    cell.rank = 0;
    cell.suit = null;
    cell.matchCells.length = 0;
  }
  if (handIndex === null || handIndex < 0 || handIndex >= night.hand.length) return;
  if (night.rules.hideRanks || night.result !== 'playing') return;
  const card = night.hand[handIndex]!;
  const gaps = night.rules.straightGaps;

  const occCards: Card[] = [];
  const occCells: number[] = [];

  for (const line of lines) {
    const active = activeCells(line, night.sealed);
    if (active.length < 3) continue;
    occCards.length = 0;
    occCells.length = 0;
    for (const c of active) {
      const placed = night.grid[c];
      if (placed) {
        occCards.push(placed);
        occCells.push(c);
      }
    }
    const occCount = occCards.length;
    if (occCount === 0 || occCount >= active.length - 1 || occCount > 2) continue;

    let kind: SparkKind = 'none';
    let suit: Suit | null = null;
    const rankMatchCells: number[] = [];

    for (let i = 0; i < occCount; i++) {
      if (occCards[i]!.rank === card.rank) rankMatchCells.push(occCells[i]!);
    }
    if (rankMatchCells.length > 0) {
      kind = 'rank';
    } else {
      const s = commonSuit(occCards, card);
      if (s) {
        kind = 'suit';
        suit = s;
      } else if (canStraight(occCards, card, active.length, gaps)) {
        kind = 'straight';
      }
    }
    if (kind === 'none') continue;

    const lineStrength = occCount >= 2 ? 0.85 : 0.55;
    const matched = kind === 'rank' ? rankMatchCells : occCells;

    for (const cell of active) {
      if (night.grid[cell] || night.sealed[cell]) continue;
      const target = out[cell]!;
      const had = target.strength > 0;
      if (had) {
        // Пересечение двух совпадающих линий — максимальный сигнал
        target.strength = 1.0;
      } else {
        target.strength = lineStrength;
      }
      if (!had || RANK_PRIORITY[kind] > RANK_PRIORITY[target.kind]) {
        target.kind = kind;
        target.rank = kind === 'rank' ? card.rank : 0;
        target.suit = suit;
      }
      for (const mc of matched) {
        if (!target.matchCells.includes(mc)) target.matchCells.push(mc);
      }
    }
  }
}

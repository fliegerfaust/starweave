import { describe, expect, it } from 'vitest';
import { buildLines } from '../src/core/grid';
import { analyzeSparks, type CellSpark } from '../src/game/night/spark';
import { nightRun, setGrid, setHand } from './helpers';

describe('умная искра на поле (ONB.2)', () => {
  it('подсвечивает совпадение по рангу, масти и соседнему порядку для 1–2 карт в линии', () => {
    const run = nightRun();
    // Ряд 0: 4s на (0) — к 4c даст rank; Столбец 3: 6c, 8c на (7, 11) — к 4c даст suit
    // Ряд 3: 3s на (12) — к 4c даст straight (|4-3|=1)
    setGrid(run, { 0: '4s', 7: '6c', 11: '8c', 12: '3s' });
    setHand(run, '4c');
    const out: CellSpark[] = [];
    analyzeSparks(run.night!, buildLines(run.night!.rules), 0, out);

    // Клетка 3 стоит на пересечении ряда 0 (rank) и столбца 3 (suit) -> strength 1.0, приоритет rank
    expect(out[3]).toMatchObject({ strength: 1.0, kind: 'rank', rank: 4 });
    expect(out[3]!.matchCells).toEqual(expect.arrayContaining([0, 7, 11]));

    // Клетка 1 (только ряд 0: 1 карта 4s) -> rank 0.55
    expect(out[1]).toMatchObject({ strength: 0.55, kind: 'rank', rank: 4, matchCells: [0] });

    // Клетка 15 на пересечении столбца 3 (2 карты 6c, 8c -> suit) и ряда 3 (1 карта 3s -> straight)
    expect(out[15]).toMatchObject({ strength: 1.0, kind: 'suit', suit: 'comet' });

    // Клетка 13 (только ряд 3: 3s -> straight с 4c)
    expect(out[13]).toMatchObject({ strength: 0.55, kind: 'straight', matchCells: [12] });
  });

  it('игнорирует линии с 3 картами (уже закрыты Forecast) и отключается при Тумане (hideRanks)', () => {
    const run = nightRun();
    setGrid(run, { 0: '4s', 1: '4m', 2: '1t' });
    setHand(run, '4c');
    const out: CellSpark[] = [];
    analyzeSparks(run.night!, buildLines(run.night!.rules), 0, out);
    // В ряду 0 уже 3 карты -> клетка 3 не должна получать искру от ряда 0
    expect(out[3]!.strength).toBe(0);

    setGrid(run, { 0: '4s' });
    run.night!.rules.hideRanks = true;
    analyzeSparks(run.night!, buildLines(run.night!.rules), 0, out);
    expect(out.every((c) => c.strength === 0)).toBe(true);
  });

  it('поддерживает Призму по любой масти', () => {
    const run = nightRun();
    setGrid(run, { 4: '2m' });
    setHand(run, '9s');
    run.night!.hand[0]!.glyph = 'prism';
    const out: CellSpark[] = [];
    analyzeSparks(run.night!, buildLines(run.night!.rules), 0, out);
    expect(out[5]).toMatchObject({ kind: 'suit', suit: 'moon', strength: 0.55 });
  });
});

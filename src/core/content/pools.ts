import { BODY_IDS, type BodyId } from '../types';
import { OMEN_LIST } from './omens';
import { RITUAL_LIST } from './rituals';
import type { Unlock } from './skies';
import { MYTHS_UNLOCK } from './myths';
import { RESONANCE_UNLOCK } from './resonance';
import { TROPHY_UNLOCK } from './trophies';

/**
 * Снимок открытий забега (TD.8): какие Знамения и ритуалы могут выпасть в лавке и пакетах,
 * есть ли дар ночи и какие в нём тела. Берётся при старте и лежит в `RunState.unlocks`:
 * открытие посреди забега его не меняет, поэтому забег воспроизводим по журналу, а вызов
 * дня одинаков у всех.
 */
export interface Unlocks {
  omens: string[];
  rituals: string[];
  /** Дар ночи после победной ночи (ступень 1). */
  gift: boolean;
  /** Небесные тела, которые могут выпасть в даре (ступень 3). */
  bodies: BodyId[];
  /** Развилки главы: Ночь или Яркая ночь на каждом шаге (ступень 2). */
  routes: boolean;
  /** Комета и Телескоп на развилках — шаги без ночи (ступень 6). */
  wonders: boolean;
  /** Трофей или Знамение после Затмения (ступень 4). */
  trophies: boolean;
  /** Мифические созвездия на небе (ступень 5). */
  myths: boolean;
  /** Резонанс: пары Знамений сливаются в легендарное (ступень 8). */
  resonance: boolean;
  /** Личный забег: открытия догоняют по главам (`CHAPTER_LADDER`); у общих наборов — нет. */
  ladder?: boolean;
}

/** Первая волна Небесных тел (HK.1): открывается рано, чтобы показать позиционный декбилдинг. */
export const FIRST_WAVE_BODIES: readonly BodyId[] = ['polaris', 'meteor', 'pulsar'];

/**
 * Лестница по главам (LD.1 -> ONB.1): 1–2 новые идеи на главу, без обвала во 2-й главе.
 * Глава 1 — Трофей Затмения; глава 2 — Развилки; глава 3 — Дар ночи и первые 3 Небесных тела;
 * глава 4 — Мифы, Комета, Телескоп и два Затмения.
 */
export const CHAPTER_LADDER = { trophies: 1, routes: 2, gift: 3, bodies: 3, myths: 4, wonders: 4 } as const;

/** Открытия забега на главе `ante`: личный забег догоняет лестницу, общий — как есть. */
export function ladderAt(u: Unlocks, ante: number): Unlocks {
  if (!u.ladder) return u;
  const bodies = ante >= CHAPTER_LADDER.bodies
    ? BODY_IDS.filter((b) => u.bodies.includes(b) || FIRST_WAVE_BODIES.includes(b))
    : u.bodies;
  return {
    ...u,
    trophies: u.trophies || ante >= CHAPTER_LADDER.trophies,
    routes: u.routes || ante >= CHAPTER_LADDER.routes,
    gift: u.gift || ante >= CHAPTER_LADDER.gift,
    myths: u.myths || ante >= CHAPTER_LADDER.myths,
    bodies,
    wonders: u.wonders || ante >= CHAPTER_LADDER.wonders,
  };
}

/** Контент с правилом открытия. Без `unlock` — открыт с первого забега. */
interface Unlockable {
  id: string;
  unlock?: Unlock;
}

/** Ступень «Комета и Телескоп»: дойти до 3-й главы (HK.1). */
export const WONDERS_UNLOCK: Unlock = { kind: 'reachAnte', ante: CHAPTER_LADDER.wonders };

/** Ступень «Развилки»: дойти до 2-й главы (LD.1). */
export const ROUTES_UNLOCK: Unlock = { kind: 'reachAnte', ante: CHAPTER_LADDER.routes };

/** Ступень «Дар ночи»: дойти до 3-й главы (ONB.1). */
export const GIFT_UNLOCK: Unlock = { kind: 'reachAnte', ante: CHAPTER_LADDER.gift };

/**
 * Ступень «Небесные тела» (HK.1 -> ONB.1): первые три — за 2 побеждённых Затмения, остальные — за 3.
 */
export const BODY_UNLOCKS: Record<BodyId, Unlock> = {
  polaris: { kind: 'eclipses', count: 2 },
  meteor: { kind: 'eclipses', count: 2 },
  pulsar: { kind: 'eclipses', count: 2 },
  twin: { kind: 'eclipses', count: 3 },
  nebula: { kind: 'eclipses', count: 3 },
  blackhole: { kind: 'eclipses', count: 3 },
};

function pick(list: readonly Unlockable[], open: (unlock: Unlock) => boolean): string[] {
  return list.filter((item) => !item.unlock || open(item.unlock)).map((item) => item.id);
}

/**
 * Пулы по правилу `open`: порядок — как в списках контента (от него зависят броски ГПСЧ).
 * `shared` — набор, одинаковый у всех (вызов дня): дар, развилки, Мифы и 3 первых Небесных тела (HK.1).
 */
export function contentPools(open: (unlock: Unlock) => boolean, shared = false): Unlocks {
  return {
    omens: pick(OMEN_LIST, open),
    rituals: pick(RITUAL_LIST, open),
    gift: shared || open(GIFT_UNLOCK),
    routes: shared || open(ROUTES_UNLOCK),
    // Вызов дня — общий честный набор с Мифами и 3 первыми Небесными телами (HK.1)
    wonders: !shared && open(WONDERS_UNLOCK),
    trophies: !shared && open(TROPHY_UNLOCK),
    myths: shared || open(MYTHS_UNLOCK),
    resonance: !shared && open(RESONANCE_UNLOCK),
    bodies: shared ? [...FIRST_WAVE_BODIES] : BODY_IDS.filter((b) => open(BODY_UNLOCKS[b])),
    ladder: !shared,
  };
}

/** Весь контент: сим, бот и тесты играют без ограничений по открытиям. */
export function allContent(): Unlocks {
  return contentPools(() => true);
}

/**
 * Базовый набор без открытий — одинаков для всех (вызов дня, архив, вызов друга): ступени
 * 0–2 открыты всем, так что дар ночи и развилки в нём есть, а небесных тел нет.
 */
export function baseContent(): Unlocks {
  return contentPools(() => false, true);
}

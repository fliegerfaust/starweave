import { contentPools, type Unlocks } from '@/core/content/pools';
import { currentNode } from '@/core/route';
import type { GameEvent, RunState } from '@/core/types';
import { isUnlocked, markDailyStarted, markOmensSeen, markSeen, markTamed, recordDiscoveries, recordMyths, recordProgress, recordRunEnd, todayKey, unrecordRunEnd, type Discovery, type Profile } from './profile';
import { findKeys } from './collection';
import { advanceDailyQuests, type QuestDelta } from './quests';
import { addStarPathRays, computeRunRays, hasStarPass, TUTORIAL_COMPLETE_RAYS } from './star-path';
import { recordStreakActivity } from './streak';

/**
 * Что случилось в забеге и важно профилю (TD.8 / SP.3). Всё, что открывает небеса, Знамения в
 * Кодексе, созвездия коллекции, Лучи Звёздного пути, задания и серию, приходит сюда событием.
 */
export type ProgressEvent =
  | { e: 'runStart' }
  /** Ночь началась: её Затмение и Знамения забега — встречены. */
  | { e: 'nightStart' }
  /** Ход сыгран: вспыхнувшие созвездия — в коллекцию, квесты и Лучи. */
  | { e: 'turn'; events: readonly GameEvent[] }
  /** Карта сожжена в руке (SP.3: для ежедневных заданий). */
  | { e: 'burn' }
  /** Совершена покупка в Обсерватории (SP.3: для ежедневных заданий). */
  | { e: 'shopBuy' }
  /** Знамения показаны в Обсерватории или пакете — открыты для Кодекса. */
  | { e: 'omensShown'; ids: readonly string[] }
  /** Трофей Затмения взят вместо Знамения — в коллекцию трофеев (TR.4). */
  | { e: 'tamed'; bossId: string }
  /** Глава пройдена (вышли из Обсерватории дальше по забегу). */
  | { e: 'progress' }
  | { e: 'runEnd'; won: boolean }
  /** Второй шанс: записанное поражение отменяется. */
  | { e: 'revived' }
  /** Обучение завершено: разовый подарок +50 Лучей (SP.3). */
  | { e: 'tutorialComplete' };

/** Что из события вышло: впервые открытые небеса, находки коллекции, Лучи и выполненные квесты. */
export interface ProgressResult {
  skies: string[];
  discovery: Discovery | null;
  changed: boolean;
  raysAdded?: number;
  questsDone?: string[];
  levelUp?: number;
}

const nothing = (): ProgressResult => ({ skies: [], discovery: null, changed: false });

function syncRunRays(p: Profile, run: RunState, won: boolean, owned?: ReadonlySet<string>): { raysAdded: number; levelUp?: number } {
  const target = computeRunRays(run, won);
  const prev = run.recordedRays ?? 0;
  const delta = target - prev;
  if (delta <= 0) return { raysAdded: 0 };
  run.recordedRays = target;
  const passActive = hasStarPass(p, owned);
  const res = addStarPathRays(p, delta, passActive);
  return { raysAdded: res.added, ...(res.newLevel > res.prevLevel ? { levelUp: res.newLevel } : {}) };
}

/**
 * Единственная точка записи прогресса в профиль. Учебный забег прогресса не даёт — только
 * встречи (Знамения и Затмения в Кодексе) и разовый подарок +100 Лучей за завершение обучения
 * (сразу открывает 1-й уровень Звёздного пути).
 */
export function recordEvent(p: Profile, run: RunState, ev: ProgressEvent, opts: { owned?: ReadonlySet<string>; date?: string } = {}): ProgressResult {
  const date = opts.date ?? todayKey();
  if (ev.e === 'tutorialComplete') {
    if (p.tutorialRaysClaimed) return nothing();
    p.tutorialRaysClaimed = true;
    const res = addStarPathRays(p, TUTORIAL_COMPLETE_RAYS, hasStarPass(p, opts.owned));
    return { ...nothing(), changed: true, raysAdded: res.added, ...(res.newLevel > res.prevLevel ? { levelUp: res.newLevel } : {}) };
  }
  if (run.tutorial && ev.e !== 'nightStart' && ev.e !== 'omensShown') return nothing();
  const canQuest = !run.archive && !run.challenge;
  switch (ev.e) {
    case 'runStart':
      if (run.daily && !run.archive) markDailyStarted(p);
      run.foundBefore = findKeys(p);
      return { ...nothing(), changed: true };
    case 'nightStart':
      markSeen(p, run);
      return { ...nothing(), changed: true };
    case 'burn': {
      if (!canQuest) return nothing();
      const done = advanceDailyQuests(p, { burns: 1 }, date);
      if (done.length) recordStreakActivity(p, date);
      return { ...nothing(), changed: true, ...(done.length ? { questsDone: done } : {}) };
    }
    case 'shopBuy': {
      if (!canQuest) return nothing();
      const done = advanceDailyQuests(p, { shopBuys: 1 }, date);
      if (done.length) recordStreakActivity(p, date);
      return { ...nothing(), changed: true, ...(done.length ? { questsDone: done } : {}) };
    }
    case 'turn': {
      const found: Discovery = { combos: [], cross: false, myths: [] };
      const wonNight = ev.events.some((e) => e.t === 'nightWon');
      const eclipse = !!run.night?.bossId && wonNight;
      const bright = wonNight && currentNode(run).route === 'bright';
      if (eclipse) {
        p.eclipses = (p.eclipses ?? 0) + 1;
        run.stats.eclipsesWon = (run.stats.eclipsesWon ?? 0) + 1;
      }
      if (bright) run.stats.brightsWon = (run.stats.brightsWon ?? 0) + 1;

      const delta: QuestDelta = {};
      for (const e of ev.events) {
        if (e.t === 'gold' && e.amount > 0) delta.gold = (delta.gold ?? 0) + e.amount;
        if (e.t !== 'ignite') continue;
        const combos = e.score.lines.map((l) => l.combo);
        const d = recordDiscoveries(p, combos, e.score.lines.length);
        found.combos.push(...d.combos);
        found.cross ||= d.cross;
        const mythIds = e.score.myths.map((m) => m.myth);
        found.myths.push(...recordMyths(p, mythIds));
        if (mythIds.length) run.stats.mythsFound = (run.stats.mythsFound ?? 0) + mythIds.length;
        if (canQuest) {
          delta.lines = (delta.lines ?? 0) + e.score.lines.length;
          if (run.daily) delta.dailyLines = (delta.dailyLines ?? 0) + e.score.lines.length;
          if (e.score.lines.length >= 2) delta.crosses = (delta.crosses ?? 0) + 1;
          delta.bestMove = Math.max(delta.bestMove ?? 0, e.score.total);
          if (mythIds.length) delta.myths = (delta.myths ?? 0) + mythIds.length;
          for (const c of combos) {
            if (c === 'pair' || c === 'twoPair' || c === 'mirror') delta.pairs = (delta.pairs ?? 0) + 1;
            if (c === 'flush' || c === 'starFlush') delta.flushes = (delta.flushes ?? 0) + 1;
            if (c === 'straight' || c === 'cascade' || c === 'starFlush') delta.straights = (delta.straights ?? 0) + 1;
          }
        }
      }
      if (wonNight && canQuest) {
        delta.nightsWon = 1;
        if (eclipse) delta.eclipses = 1;
        if (bright) delta.brightNights = 1;
        if (run.reward && run.reward.total > 0) delta.gold = (delta.gold ?? 0) + run.reward.total;
      }

      const questsDone = canQuest && Object.keys(delta).length ? advanceDailyQuests(p, delta, date) : [];
      let streakTouched = false;
      if (wonNight && canQuest) streakTouched = recordStreakActivity(p, date) || streakTouched;
      if (questsDone.length) streakTouched = recordStreakActivity(p, date) || streakTouched;
      const rays = wonNight ? syncRunRays(p, run, false, opts.owned) : { raysAdded: 0 };
      // Если игрок пропустил обучение, первый приветственный бонус +100 Лучей выдаётся за первую победу в ночи
      if (wonNight && canQuest && !p.tutorialRaysClaimed) {
        p.tutorialRaysClaimed = true;
        const welcome = addStarPathRays(p, TUTORIAL_COMPLETE_RAYS, hasStarPass(p, opts.owned));
        rays.raysAdded += welcome.added;
        if (welcome.newLevel > welcome.prevLevel) rays.levelUp = Math.max(rays.levelUp ?? 0, welcome.newLevel);
      }

      const any = found.combos.length > 0 || found.cross || found.myths.length > 0;
      return {
        skies: [],
        discovery: any ? found : null,
        changed: any || eclipse || questsDone.length > 0 || streakTouched || rays.raysAdded > 0 || Object.keys(delta).length > 0,
        ...(rays.raysAdded > 0 ? { raysAdded: rays.raysAdded } : {}),
        ...(rays.levelUp ? { levelUp: rays.levelUp } : {}),
        ...(questsDone.length ? { questsDone } : {}),
      };
    }
    case 'omensShown':
      return { ...nothing(), changed: markOmensSeen(p, [...ev.ids]) };
    case 'tamed':
      markTamed(p, ev.bossId);
      return { ...nothing(), changed: true };
    case 'progress': {
      const skies = recordProgress(p, run);
      const questsDone = canQuest ? advanceDailyQuests(p, { anteReached: run.ante }, date) : [];
      if (questsDone.length) recordStreakActivity(p, date);
      return { ...nothing(), skies, changed: true, ...(questsDone.length ? { questsDone } : {}) };
    }
    case 'runEnd': {
      const skies = recordRunEnd(p, run, ev.won);
      const questsDone = canQuest ? advanceDailyQuests(p, { anteReached: run.ante }, date) : [];
      if (questsDone.length) recordStreakActivity(p, date);
      const rays = syncRunRays(p, run, ev.won, opts.owned);
      return {
        ...nothing(),
        skies,
        changed: true,
        ...(rays.raysAdded > 0 ? { raysAdded: rays.raysAdded } : {}),
        ...(rays.levelUp ? { levelUp: rays.levelUp } : {}),
        ...(questsDone.length ? { questsDone } : {}),
      };
    }
    case 'revived':
      unrecordRunEnd(p, run);
      return { ...nothing(), changed: true };
  }
}

/**
 * Снимок открытий для нового забега. `shared` — вызов дня, архив, вызов друга: базовый
 * набор, одинаковый у всех, иначе сравнивать итоги нечестно. `owned` — покупки площадки.
 */
export function unlocksFor(p: Profile, shared: boolean, owned: ReadonlySet<string> = new Set()): Unlocks {
  return contentPools((unlock) => !shared && isUnlocked(unlock, p, owned), shared);
}

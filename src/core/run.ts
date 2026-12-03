import { FINAL_ANTE } from './content/balance';
import { BOSS_LIST } from './content/bosses';
import { starterOmenOptions } from './content/onboarding';
import { skyDef } from './content/skies';
import { buildDeck } from './deck';
import { RuleError } from './errors';
import { createOmen } from './omen-instance';
import { createRng, pick, type RngState } from './rng';
import { allContent, ladderAt, type Unlocks } from './content/pools';
import { currentNode, isLastNight, planChapter, walk } from './route';
import { generateShop, omenOptions } from './shop';
import { offer } from './choices';
import { rollGift } from './gift';
import { rollTrophy } from './trophy';
import { COMBO_IDS, type ComboId, type RunState } from './types';

export const SAVE_VERSION = 7;

export interface NewRunOptions {
  seed: number;
  skyId?: string;
  daily?: boolean;
  dailyDate?: string;
  archive?: boolean;
  stake?: number;
  /** Первый забег новичка — щедрая первая ночь. */
  gentle?: boolean;
  /** Бесшовный старт первого забега (ONB.1): 1-я ночь-минипазл и выбор 1 из 3 Знамений. */
  onboarding?: boolean;
  /** Что игрок заработал в обучении и забирает в первый забег. */
  gift?: TutorialGift;
  /** Снимок открытий (TD.8); без него — весь контент (сим, бот, тесты). */
  unlocks?: Unlocks;
  /** Вызов друга (MN.2): в NewRunOptions, чтобы replay(log) совпадал с живым забегом. */
  challenge?: { ante: number; best: number };
}

/**
 * Итог обучения, который переходит в первый забег, — только золото. Знамения игрок
 * зарабатывает в забеге сам (решение Дениса 15.10.2026): с «Звёздной пылью» с первого
 * хода 1-я глава проходилась почти без ходов.
 */
export interface TutorialGift {
  gold: number;
}

/** Больше этого из обучения не переносится — подарок, а не преимущество. */
export const GIFT_GOLD_CAP = 10;

export function rollBoss(rng: RngState, ante: number, previous: readonly string[]): string {
  const pool = BOSS_LIST.filter((b) => b.minAnte <= ante && !previous.slice(-3).includes(b.id));
  return pick(rng, pool.length ? pool : BOSS_LIST).id;
}

export function newRun({ seed, skyId = 'classic', daily = false, dailyDate, archive, stake = 0, gentle = false, onboarding = false, gift, unlocks, challenge }: NewRunOptions): RunState {
  const sky = skyDef(skyId);
  const rng = createRng(seed);
  const open = unlocks ? normalizeUnlocks(unlocks) : allContent();
  const { cards, nextId } = buildDeck(sky.deck, 1);
  const bosses: string[] = [];
  for (let ante = 1; ante <= FINAL_ANTE; ante++) bosses.push(rollBoss(rng, ante, bosses));
  sky.setupDeck?.(cards, rng);

  const run: RunState = {
    version: SAVE_VERSION,
    seed,
    rng,
    skyId,
    daily,
    ante: 1,
    chapter: planChapter({ ante: 1, bosses, seed, unlocks: open }),
    phase: 'map',
    gold: sky.startGold,
    deck: cards,
    nextCardId: nextId,
    omens: [],
    nextOmenUid: 1,
    comboLevels: Object.fromEntries(COMBO_IDS.map((id) => [id, 1])) as Record<ComboId, number>,
    bosses,
    night: null,
    reward: null,
    shop: null,
    pending: [],
    unlocks: open,
    stats: { linesIgnited: 0, bestPlacement: 0, bestCombo: 'scatter', crosses: 0, nightsWon: 0, goldEarned: 0 },
    endless: false,
    stake,
  };
  if (daily && dailyDate) run.dailyDate = dailyDate;
  if (daily && archive) run.archive = true;
  if (challenge) run.challenge = { ante: challenge.ante, best: challenge.best };
  // Вызов дня у всех одинаковый — подыгрывать нельзя
  if (gentle && !daily && !challenge) run.gentle = true;
  if (onboarding && !daily && !challenge) run.onboarding = true;
  if (gift && !daily && !challenge) {
    run.gold = Math.max(run.gold, Math.min(GIFT_GOLD_CAP, gift.gold));
  }
  for (const id of sky.startOmens ?? []) run.omens.push(createOmen(run, id));
  return run;
}

/** Снимок открытий из журнала до 0.7 — без дара и тел, как и игрался. */
function normalizeUnlocks(u: Unlocks): Unlocks {
  return { ...structuredClone(u), gift: u.gift ?? false, bodies: [...(u.bodies ?? [])], routes: u.routes ?? false, wonders: u.wonders ?? false, trophies: u.trophies ?? false, myths: u.myths ?? false, resonance: u.resonance ?? false, ladder: u.ladder ?? false };
}

/**
 * Забрать награду ночи и войти в Обсерваторию. Дар ночи (GF.1) встаёт в очередь выборов
 * раньше лавки: Обсерватория открывается, а сверху — «1 из 3 или чистое небо». После
 * Затмения ещё раньше — трофей (TR.1).
 */
export function collectReward(run: RunState): void {
  if (run.phase !== 'reward' || !run.reward) throw new RuleError('noReward');
  const onboardingFirst = !!run.night?.onboarding;
  run.gold += run.reward.total;
  run.stats.goldEarned += run.reward.total;
  const bossId = run.night?.bossId ?? null;
  run.reward = null;
  run.night = null;
  if (onboardingFirst) {
    run.shop = null;
    run.phase = 'map';
    const options = starterOmenOptions(run);
    if (options.length) offer(run, { kind: 'starterOmen', options });
    return;
  }
  run.phase = 'shop';
  // Трофей Затмения (TR.1 / HK.1): приручить или Знамение — первым, до дара (открывается уже в конце 1-й главы по лестнице)
  const unlocksNow = ladderAt(run.unlocks, run.ante);
  if (bossId && unlocksNow.trophies && !run.tutorial) offer(run, { kind: 'trophy', options: rollTrophy(run, bossId) });
  if (unlocksNow.gift && !run.tutorial) offer(run, { kind: 'gift', options: rollGift(run) });
  // Яркая ночь (RT.1): Знамение 1 из 3 — бесплатно, после дара
  if (currentNode(run).route === 'bright') {
    const options = omenOptions(run);
    if (options.length) offer(run, { kind: 'pack', pack: 'omen', options });
  }
  run.shop = generateShop(run);
}

/** Покинуть Обсерваторию: следующая ночь или победа. */
export function leaveShop(run: RunState): void {
  if (run.phase !== 'shop') throw new RuleError('notShop');
  // Купленный пакет не пропадает молча: сначала выбрать или пропустить
  if (run.pending.length) throw new RuleError('nothing');
  run.shop = null;
  if (!isLastNight(run)) {
    walk(run);
    run.phase = 'map';
    return;
  }
  walk(run);
  run.ante += 1;
  if (run.ante > FINAL_ANTE && !run.endless) {
    run.phase = 'victory';
    return;
  }
  ensureBoss(run);
  // Лестница по главам (LD.1): новая глава — новые открытия, ещё до плана главы
  run.unlocks = ladderAt(run.unlocks, run.ante);
  run.chapter = planChapter(run);
  run.phase = 'map';
}

/** После победы — продолжить в бесконечном режиме. */
export function continueEndless(run: RunState): void {
  if (run.phase !== 'victory') throw new RuleError('notVictory');
  run.endless = true;
  ensureBoss(run);
  run.chapter = planChapter(run);
  run.phase = 'map';
}

function ensureBoss(run: RunState): void {
  while (run.bosses.length < run.ante) run.bosses.push(rollBoss(run.rng, run.bosses.length + 1, run.bosses));
}

export function isRunOver(run: RunState): boolean {
  return run.phase === 'gameOver';
}

/**
 * Соревновательный или учебный режим (MN.2): Вызов дня, архив, вызов друга и обучение.
 * Никакие внутризабеговые rewarded-усиления и Билеты без рекламы здесь не допускаются.
 */
export function isFairMode(run: RunState): boolean {
  return run.daily || !!run.archive || !!run.challenge || !!run.tutorial;
}

/** Сколько ходов даёт второй шанс. */
export const REVIVE_MOVES = 3;

/** Можно ли продолжить проигранную ночь (кончились ходы, шанс не использован, не честный режим). */
export function canRevive(run: RunState): boolean {
  const night = run.night;
  return run.phase === 'gameOver' && !run.revived && !!night && night.movesLeft <= 0 && night.hand.length > 0 && !isFairMode(run);
}

/** Второй шанс: ночь продолжается с несколькими ходами. */
export function reviveNight(run: RunState, moves = REVIVE_MOVES): void {
  if (!canRevive(run)) throw new RuleError('nothing');
  const night = run.night!;
  night.movesLeft += moves;
  night.result = 'playing';
  run.revived = true;
  run.phase = 'night';
}

export function canDoubleReward(run: RunState): boolean {
  return run.phase === 'reward' && !!run.reward && run.doubledAnte !== run.ante && !isFairMode(run) && !run.night?.onboarding;
}

/** Удвоить награду ночи — раз за созвездие. */
export function doubleReward(run: RunState): void {
  if (!canDoubleReward(run)) throw new RuleError('nothing');
  const r = run.reward!;
  r.base *= 2;
  r.moves *= 2;
  r.burns *= 2;
  r.interest *= 2;
  r.total *= 2;
  run.doubledAnte = run.ante;
}

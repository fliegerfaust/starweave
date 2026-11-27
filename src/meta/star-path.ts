import type { RunState } from '@/core/types';
import type { Profile } from './profile';

/**
 * Звёздный путь (SP.2): долгосрочная шкала из 30 ступеней между забегами + бесконечный
 * престиж-хвост после 30-й. Бесплатная дорожка открывает колоды (правило «ИЛИ» с
 * достижениями), украшения и Билеты без рекламы; премиум-дорожка (Звёздный пропуск)
 * даёт только косметику, титулы и Билеты — 0% силы в бою.
 */

export const CURRENT_SEASON_ID = 's1';
/** Потолок Лучей за один забег (включая бесконечный режим): защита от абьюза. */
export const MAX_RUN_RAYS = 600;
/** Разовая награда за завершение обучения (или первую победу, если обучение пропущено): сразу открывает 1-й уровень Пути. */
export const TUTORIAL_COMPLETE_RAYS = 100;
/** Шаг бесконечного престиж-хвоста после 30-го уровня. */
export const PRESTIGE_STEP_RAYS = 800;
/** Потолок ретроактивных Лучей при миграции старого профиля v1 -> v2 (~15 ур.). */
export const RETROACTIVE_RAYS_CAP = 4250;

export type TierReward =
  | { kind: 'tickets'; count: number }
  | { kind: 'sky'; id: string }
  | { kind: 'cosmetic'; id: string }
  | { kind: 'title'; id: string }
  | { kind: 'perk'; id: 'bodies2' }
  | { kind: 'bundle'; items: readonly TierReward[] };

export interface StarPathTier {
  level: number;
  /** Сколько Лучей нужно на этот шаг (от предыдущей ступени). */
  step: number;
  /** Накопительный порог Лучей для открытия этой ступени. */
  total: number;
  free: TierReward;
  premium: TierReward;
}

const RAW_TIERS: readonly [number, TierReward, TierReward][] = [
  [100, { kind: 'title', id: 'apprentice' }, { kind: 'cosmetic', id: 'frame:meridian' }],
  [120, { kind: 'tickets', count: 1 }, { kind: 'cosmetic', id: 'back:moondust' }],
  [150, { kind: 'sky', id: 'twins' }, { kind: 'cosmetic', id: 'cross:amber' }],
  [180, { kind: 'cosmetic', id: 'frame:sigil' }, { kind: 'tickets', count: 2 }],
  [200, { kind: 'cosmetic', id: 'sky:sapphire' }, { kind: 'title', id: 'crosscatcher' }],
  [250, { kind: 'tickets', count: 1 }, { kind: 'cosmetic', id: 'frame:corona' }],
  [275, { kind: 'perk', id: 'bodies2' }, { kind: 'tickets', count: 2 }],
  [300, { kind: 'cosmetic', id: 'frame:silverArc' }, { kind: 'cosmetic', id: 'sky:starTide' }],
  [325, { kind: 'tickets', count: 1 }, { kind: 'cosmetic', id: 'cross:aurora' }],
  [350, { kind: 'sky', id: 'wanderer' }, { kind: 'cosmetic', id: 'back:chronometer' }],
  [375, { kind: 'title', id: 'observer' }, { kind: 'tickets', count: 2 }],
  [400, { kind: 'tickets', count: 1 }, { kind: 'cosmetic', id: 'frame:sunDisk' }],
  [425, { kind: 'cosmetic', id: 'back:parchment' }, { kind: 'title', id: 'shadowTamer' }],
  [450, { kind: 'tickets', count: 1 }, { kind: 'tickets', count: 3 }],
  [450, { kind: 'sky', id: 'abyss' }, { kind: 'cosmetic', id: 'sky:orion' }],
  [500, { kind: 'title', id: 'mythSeeker' }, { kind: 'cosmetic', id: 'cross:cometTail' }],
  [525, { kind: 'tickets', count: 2 }, { kind: 'tickets', count: 2 }],
  [550, { kind: 'cosmetic', id: 'frame:astrolabe' }, { kind: 'cosmetic', id: 'back:prismGlass' }],
  [575, { kind: 'tickets', count: 1 }, { kind: 'title', id: 'silenceKeeper' }],
  [600, { kind: 'cosmetic', id: 'sky:velvet' }, { kind: 'cosmetic', id: 'cross:supernova' }],
  [625, { kind: 'tickets', count: 2 }, { kind: 'tickets', count: 3 }],
  [650, { kind: 'title', id: 'stargazer' }, { kind: 'cosmetic', id: 'frame:cygnusWings' }],
  [675, { kind: 'cosmetic', id: 'back:copper' }, { kind: 'tickets', count: 2 }],
  [700, { kind: 'tickets', count: 2 }, { kind: 'title', id: 'resonanceMaster' }],
  [725, { kind: 'sky', id: 'gilded' }, { kind: 'cosmetic', id: 'sky:goldEclipse' }],
  [750, { kind: 'tickets', count: 2 }, { kind: 'tickets', count: 3 }],
  [775, { kind: 'cosmetic', id: 'frame:milkyWay' }, { kind: 'cosmetic', id: 'cross:liquidGold' }],
  [800, { kind: 'tickets', count: 2 }, { kind: 'cosmetic', id: 'back:skyHeart' }],
  [800, { kind: 'title', id: 'eclipseLord' }, { kind: 'tickets', count: 3 }],
  [
    800,
    { kind: 'bundle', items: [{ kind: 'cosmetic', id: 'sky:crystalDome' }, { kind: 'cosmetic', id: 'back:eternalLight' }] },
    { kind: 'bundle', items: [{ kind: 'title', id: 'starweaver' }, { kind: 'cosmetic', id: 'sky:supernova' }] },
  ],
];

export const STAR_PATH_TIERS: readonly StarPathTier[] = (() => {
  let acc = 0;
  return RAW_TIERS.map(([step, free, premium], idx) => {
    acc += step;
    return { level: idx + 1, step, total: acc, free, premium };
  });
})();

export const STAR_PATH_MAX_LEVEL = STAR_PATH_TIERS.length;
export const STAR_PATH_MAX_XP = STAR_PATH_TIERS[STAR_PATH_TIERS.length - 1]!.total;

export interface StarPathProgress {
  xp: number;
  level: number;
  prestige: number;
  /** Сколько Лучей набрано внутри текущего шага. */
  inLevel: number;
  /** Сколько Лучей нужно для следующего шага. */
  needed: number;
  /** Доля заполнения текущей ступени 0..1. */
  ratio: number;
}

export function starPathProgress(xp: number): StarPathProgress {
  const safe = Math.max(0, Math.floor(xp));
  let prevTotal = 0;
  for (const tier of STAR_PATH_TIERS) {
    if (safe < tier.total) {
      const inLevel = safe - prevTotal;
      return {
        xp: safe,
        level: tier.level - 1,
        prestige: 0,
        inLevel,
        needed: tier.step,
        ratio: tier.step > 0 ? Math.min(1, inLevel / tier.step) : 1,
      };
    }
    prevTotal = tier.total;
  }
  const over = safe - STAR_PATH_MAX_XP;
  const prestige = Math.floor(over / PRESTIGE_STEP_RAYS);
  const inLevel = over % PRESTIGE_STEP_RAYS;
  return {
    xp: safe,
    level: STAR_PATH_MAX_LEVEL,
    prestige,
    inLevel,
    needed: PRESTIGE_STEP_RAYS,
    ratio: Math.min(1, inLevel / PRESTIGE_STEP_RAYS),
  };
}

/** Гарантирует структуру `p.starPath` для текущего сезона. */
export function ensureStarPath(p: Profile): NonNullable<Profile['starPath']> {
  if (!p.starPath) {
    p.starPath = { seasonId: CURRENT_SEASON_ID, xp: 0, claimedFree: [], claimedPremium: [], prestigeClaimed: 0 };
  }
  return p.starPath;
}

/** Ретроактивные Лучи для ветеранов при миграции профиля v1 -> v2. */
export function retroactiveRays(p: Pick<Profile, 'runs' | 'wins' | 'eclipses'>): number {
  if (!p.runs) return 0;
  return Math.min(RETROACTIVE_RAYS_CAP, p.runs * 120 + p.wins * 250 + (p.eclipses ?? 0) * 40);
}

/** Активен ли премиальный Звёздный пропуск. */
export function hasStarPass(p: Profile, owned: ReadonlySet<string> = new Set(), now = Date.now()): boolean {
  return owned.has('star_pass') || owned.has(`star_pass:${CURRENT_SEASON_ID}`) || (p.starPassUntil ?? 0) > now;
}

/** Добавляет Лучи в Звёздный путь (с бонусом +25% при активном Пропуске, если `applyPassBonus`). */
export function addStarPathRays(p: Profile, baseRays: number, passActive = false): { added: number; prevLevel: number; newLevel: number } {
  const sp = ensureStarPath(p);
  const prevLevel = starPathProgress(sp.xp).level;
  const clean = Math.max(0, Math.floor(baseRays));
  const added = passActive ? Math.round(clean * 1.25) : clean;
  sp.xp += added;
  const newLevel = starPathProgress(sp.xp).level;
  return { added, prevLevel, newLevel };
}

/**
 * Расчёт накопленных за забег Лучей (для инкрементального начисления без двойного учёта).
 * Архив и Вызов друга Лучи не дают (защита от фарма лёгкого сида).
 * 0 зажжённых линий = 0 Лучей (защита от «начал и сразу сдался»).
 */
export function computeRunRays(run: RunState, won: boolean): number {
  if (run.tutorial || run.archive || run.challenge) return 0;
  if (run.stats.linesIgnited <= 0) return 0;
  const nights = run.stats.nightsWon * 15;
  const lines = Math.min(40, Math.floor(run.stats.linesIgnited / 3) * 5);
  const crosses = Math.min(25, run.stats.crosses * 5);
  const myths = Math.min(45, (run.stats.mythsFound ?? 0) * 15);
  const eclipses = (run.stats.eclipsesWon ?? 0) * 15; // сверх +15 за ночь = 30 за Затмение
  const brights = (run.stats.brightsWon ?? 0) * 5;   // сверх +15 за ночь = 20 за Яркую ночь
  const victory = won ? 80 + (run.stake ?? 0) * 20 : 0;
  return Math.min(MAX_RUN_RAYS, nights + lines + crosses + myths + eclipses + brights + victory);
}

/** Сколько наград Звёздного пути готово к получению прямо сейчас. */
export function unclaimedStarPathCount(p: Profile, passActive: boolean): number {
  const sp = p.starPath;
  if (!sp) return 0;
  const prog = starPathProgress(sp.xp);
  let count = 0;
  for (let lvl = 1; lvl <= prog.level; lvl++) {
    if (!sp.claimedFree.includes(lvl)) count++;
    if (passActive && !sp.claimedPremium.includes(lvl)) count++;
  }
  const prestigeReady = Math.max(0, prog.prestige - (sp.prestigeClaimed ?? 0));
  return count + prestigeReady;
}

export interface ClaimOutcome {
  claimed: boolean;
  ticketsAdded: number;
  unlockedSky?: string;
  unlockedCosmetic?: string;
  unlockedTitle?: string;
}

function grantReward(p: Profile, reward: TierReward, out: ClaimOutcome): void {
  switch (reward.kind) {
    case 'tickets': {
      p.adSkipTickets = Math.min(999, (p.adSkipTickets ?? 0) + reward.count);
      out.ticketsAdded += reward.count;
      return;
    }
    case 'sky': {
      if (p.unlockedSkies.includes(reward.id)) {
        // Правило ИЛИ: колода уже открыта заранее -> даём 2 Билета без рекламы, чтобы не было пустой ступени
        p.adSkipTickets = Math.min(999, (p.adSkipTickets ?? 0) + 2);
        out.ticketsAdded += 2;
      } else {
        p.unlockedSkies.push(reward.id);
        out.unlockedSky = reward.id;
      }
      return;
    }
    case 'cosmetic': {
      const list = (p.earnedCosmetics ??= []);
      if (!list.includes(reward.id)) {
        list.push(reward.id);
        out.unlockedCosmetic = reward.id;
      }
      return;
    }
    case 'title': {
      const list = (p.earnedTitles ??= []);
      if (!list.includes(reward.id)) {
        list.push(reward.id);
        out.unlockedTitle = reward.id;
      }
      if (!p.activeTitle) p.activeTitle = reward.id;
      return;
    }
    case 'perk': {
      if (reward.id === 'bodies2') {
        if ((p.eclipses ?? 0) >= 3) {
          p.adSkipTickets = Math.min(999, (p.adSkipTickets ?? 0) + 2);
          out.ticketsAdded += 2;
        } else {
          p.eclipses = 3;
        }
      }
      return;
    }
    case 'bundle': {
      for (const item of reward.items) grantReward(p, item, out);
    }
  }
}

/** Забрать конкретную награду ступени Звёздного пути. */
export function claimStarPathTier(p: Profile, level: number, track: 'free' | 'premium', passActive: boolean): ClaimOutcome {
  const out: ClaimOutcome = { claimed: false, ticketsAdded: 0 };
  if (level < 1 || level > STAR_PATH_MAX_LEVEL) return out;
  if (track === 'premium' && !passActive) return out;
  const sp = ensureStarPath(p);
  const prog = starPathProgress(sp.xp);
  if (level > prog.level) return out;
  const bag = track === 'free' ? sp.claimedFree : sp.claimedPremium;
  if (bag.includes(level)) return out;
  const tier = STAR_PATH_TIERS[level - 1]!;
  bag.push(level);
  bag.sort((a, b) => a - b);
  grantReward(p, track === 'free' ? tier.free : tier.premium, out);
  out.claimed = true;
  return out;
}

/** Забрать все доступные награды (включая престиж-билеты). */
export function claimAllStarPath(p: Profile, passActive: boolean): { count: number; ticketsAdded: number } {
  const sp = ensureStarPath(p);
  const prog = starPathProgress(sp.xp);
  let count = 0;
  let ticketsAdded = 0;
  for (let lvl = 1; lvl <= prog.level; lvl++) {
    const rFree = claimStarPathTier(p, lvl, 'free', passActive);
    if (rFree.claimed) {
      count++;
      ticketsAdded += rFree.ticketsAdded;
    }
    if (passActive) {
      const rPrem = claimStarPathTier(p, lvl, 'premium', passActive);
      if (rPrem.claimed) {
        count++;
        ticketsAdded += rPrem.ticketsAdded;
      }
    }
  }
  const prestigeReady = Math.max(0, prog.prestige - (sp.prestigeClaimed ?? 0));
  if (prestigeReady > 0) {
    sp.prestigeClaimed = prog.prestige;
    p.adSkipTickets = Math.min(999, (p.adSkipTickets ?? 0) + prestigeReady);
    count += prestigeReady;
    ticketsAdded += prestigeReady;
  }
  return { count, ticketsAdded };
}

/** На какой ступени и дорожке Звёздного пути лежит предмет косметики (`back`/`sky`/`cross`). */
export function starPathCosmeticSource(slot: 'back' | 'sky' | 'cross', id: string): { level: number; track: 'free' | 'premium' } | null {
  const key = `${slot}:${id}`;
  const hasKey = (r: TierReward): boolean =>
    r.kind === 'cosmetic' ? r.id === key : r.kind === 'bundle' ? r.items.some(hasKey) : false;
  for (const tier of STAR_PATH_TIERS) {
    if (hasKey(tier.free)) return { level: tier.level, track: 'free' };
    if (hasKey(tier.premium)) return { level: tier.level, track: 'premium' };
  }
  return null;
}

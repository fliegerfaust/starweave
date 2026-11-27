import { todayKey, type Profile } from './profile';
import { addStarPathRays } from './star-path';

/**
 * Серия 7 дней (SP.2): награда за каждый день активности (пройти >=1 ночь или выполнить >=1 задание).
 * 1 бесплатный Щит серии за неделю автоматически гасит пропуск ровно 1 дня.
 * При пропуске 2 дней можно 1 раз восстановить серию за Билет или ролик.
 */

export interface StreakDayReward {
  day: number;
  rays: number;
  tickets: number;
  /** Косметика на 7-й день первой закрытой недели (дальше вместо неё +150 Лучей). */
  firstWeekCosmetic?: string;
}

export const STREAK_REWARDS: readonly StreakDayReward[] = [
  { day: 1, rays: 50, tickets: 0 },
  { day: 2, rays: 0, tickets: 1 },
  { day: 3, rays: 100, tickets: 0 },
  { day: 4, rays: 50, tickets: 1 },
  { day: 5, rays: 150, tickets: 0 },
  { day: 6, rays: 0, tickets: 2 },
  { day: 7, rays: 300, tickets: 2, firstWeekCosmetic: 'back:sevenNights' },
];

const DAY_MS = 86_400_000;

function dayNum(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Math.floor(Date.UTC(y!, m! - 1, d!) / DAY_MS);
}

export function ensureStreak(p: Profile): NonNullable<Profile['streak']> {
  if (!p.streak) {
    p.streak = { count: 0, lastClaimDate: '', lastActiveDate: '', shieldUsed: false, weeksDone: 0 };
  }
  return p.streak;
}

/**
 * Засчитывает игровую активность сегодня (1 пройденная ночь или 1 выполненное задание).
 * Не начисляет награду автоматически — открывает кнопку «Забрать день N» в окне Заданий.
 */
export function recordStreakActivity(p: Profile, date = todayKey()): boolean {
  const st = ensureStreak(p);
  // Защита от перевода системных часов назад
  if (st.lastActiveDate && date < st.lastActiveDate) return false;
  if (st.lastActiveDate === date) return false;

  if (!st.lastClaimDate) {
    st.count = 1;
    st.shieldUsed = false;
  } else {
    const gap = dayNum(date) - dayNum(st.lastClaimDate);
    if (gap <= 0) {
      // Уже забирали сегодня
      st.lastActiveDate = date;
      return false;
    }
    if (gap === 1) {
      st.count = st.count >= 7 ? 1 : st.count + 1;
      if (st.count === 1) st.shieldUsed = false;
    } else if (gap === 2 && !st.shieldUsed) {
      // Бесплатный Щит серии автоматически гасит 1 пропущенный день
      st.shieldUsed = true;
      st.count = st.count >= 7 ? 1 : st.count + 1;
      if (st.count === 1) st.shieldUsed = false;
    } else if (gap === 2 || gap === 3) {
      // Пропуск 2 дней: помечаем серию как «можно восстановить» или стартуем заново
      st.brokenFrom = st.count;
      st.count = 1;
      st.shieldUsed = false;
    } else {
      st.brokenFrom = undefined;
      st.count = 1;
      st.shieldUsed = false;
    }
  }
  st.lastActiveDate = date;
  return true;
}

/** Готова ли награда Серии дней к получению сегодня. */
export function canClaimStreakToday(p: Profile, date = todayKey()): boolean {
  const st = p.streak;
  if (!st || st.count < 1) return false;
  if (st.lastActiveDate !== date) return false;
  return st.lastClaimDate !== date;
}

export interface StreakClaimResult {
  ok: boolean;
  day: number;
  raysAdded: number;
  ticketsAdded: number;
  cosmetic?: string;
}

/** Забрать награду за текущий активный день серии. */
export function claimStreakToday(p: Profile, opts: { passActive?: boolean; date?: string } = {}): StreakClaimResult {
  const date = opts.date ?? todayKey();
  if (!canClaimStreakToday(p, date)) return { ok: false, day: 0, raysAdded: 0, ticketsAdded: 0 };
  const st = ensureStreak(p);
  const day = Math.max(1, Math.min(7, st.count));
  const def = STREAK_REWARDS[day - 1]!;
  st.lastClaimDate = date;
  st.brokenFrom = undefined;

  let baseRays = def.rays;
  let cosmetic: string | undefined;
  if (def.firstWeekCosmetic) {
    const earned = (p.earnedCosmetics ??= []);
    if (!earned.includes(def.firstWeekCosmetic)) {
      earned.push(def.firstWeekCosmetic);
      cosmetic = def.firstWeekCosmetic;
    } else {
      // Со 2-й закрытой недели вместо рубашки +150 доп. Лучей (итого 450)
      baseRays += 150;
    }
  }
  if (day === 7) st.weeksDone = (st.weeksDone ?? 0) + 1;

  const raysAdded = baseRays > 0 ? addStarPathRays(p, baseRays, !!opts.passActive).added : 0;
  if (def.tickets > 0) p.adSkipTickets = Math.min(999, (p.adSkipTickets ?? 0) + def.tickets);
  return { ok: true, day, raysAdded, ticketsAdded: def.tickets, cosmetic };
}

/** Можно ли восстановить сорвавшуюся серию (1 раз после пропуска 2 дней). */
export function canRestoreStreak(p: Profile, date = todayKey()): boolean {
  const st = p.streak;
  return !!st && (st.brokenFrom ?? 0) >= 2 && st.lastActiveDate === date && st.lastClaimDate !== date;
}

/** Восстановить сорвавшуюся серию (после ролика или списания 1 Билета). */
export function restoreStreak(p: Profile, date = todayKey()): boolean {
  if (!canRestoreStreak(p, date)) return false;
  const st = ensureStreak(p);
  st.count = Math.min(7, (st.brokenFrom ?? 1) + 1);
  st.brokenFrom = undefined;
  return true;
}

import { registry } from '@/core/content/registry';
import { MYTHS_UNLOCK } from '@/core/content/myths';
import { createRng, hashSeed, random } from '@/core/rng';
import { isUnlocked, todayKey, type Profile } from './profile';
import { addStarPathRays } from './star-path';

/**
 * Ежедневные задания (SP.2): пул из 15 коротких заданий в 3 слотах (лёгкое +60, фишки +80,
 * цель дня +100, бонус за все 3 = +60 Лучей). Детерминированная генерация от даты, 1 бесплатная
 * замена в день, автозачисление незабранных вчерашних наград при смене даты.
 */

export type QuestKind =
  | 'lines'
  | 'pairs'
  | 'burns'
  | 'gold'
  | 'shopBuys'
  | 'crosses'
  | 'flushes'
  | 'straights'
  | 'bestMove'
  | 'brightNights'
  | 'nightsWon'
  | 'eclipses'
  | 'dailyLines'
  | 'anteReached'
  | 'myths';

export interface QuestDef {
  id: string;
  slot: 0 | 1 | 2;
  kind: QuestKind;
  target: number;
  rays: number;
  /** Если true — берётся максимум (например, лучший ход или достигнутая глава), иначе сумма. */
  maxMode?: boolean;
}

export const ALL_QUESTS_BONUS_RAYS = 60;

export const QUEST_LIST: readonly QuestDef[] = [
  // Слот 0: лёгкое (+60 Лучей, 1–3 ночи)
  { id: 'lines6', slot: 0, kind: 'lines', target: 6, rays: 60 },
  { id: 'pairs3', slot: 0, kind: 'pairs', target: 3, rays: 60 },
  { id: 'burns4', slot: 0, kind: 'burns', target: 4, rays: 60 },
  { id: 'gold15', slot: 0, kind: 'gold', target: 15, rays: 60 },
  { id: 'shop2', slot: 0, kind: 'shopBuys', target: 2, rays: 60 },
  // Слот 1: фишки игры (+80 Лучей, 1 забег)
  { id: 'cross2', slot: 1, kind: 'crosses', target: 2, rays: 80 },
  { id: 'flush2', slot: 1, kind: 'flushes', target: 2, rays: 80 },
  { id: 'straight2', slot: 1, kind: 'straights', target: 2, rays: 80 },
  { id: 'move600', slot: 1, kind: 'bestMove', target: 600, rays: 80, maxMode: true },
  { id: 'bright1', slot: 1, kind: 'brightNights', target: 1, rays: 80 },
  { id: 'nights2', slot: 1, kind: 'nightsWon', target: 2, rays: 80 },
  // Слот 2: цель дня (+100 Лучей, 1–2 забега)
  { id: 'eclipse1', slot: 2, kind: 'eclipses', target: 1, rays: 100 },
  { id: 'daily3', slot: 2, kind: 'dailyLines', target: 3, rays: 100 },
  { id: 'ante3', slot: 2, kind: 'anteReached', target: 3, rays: 100, maxMode: true },
  { id: 'lines15', slot: 2, kind: 'lines', target: 15, rays: 100 },
  { id: 'myth1', slot: 2, kind: 'myths', target: 1, rays: 100 },
  { id: 'eclipse2', slot: 2, kind: 'eclipses', target: 2, rays: 100 },
];

export const QUESTS: Record<string, QuestDef> = registry(QUEST_LIST);

export function questDef(id: string): QuestDef | undefined {
  return Object.hasOwn(QUESTS, id) ? QUESTS[id] : undefined;
}

function poolForSlot(slot: 0 | 1 | 2, p: Profile): QuestDef[] {
  const mythsOpen = isUnlocked(MYTHS_UNLOCK, p);
  return QUEST_LIST.filter((q) => {
    if (q.slot !== slot) return false;
    if (q.id === 'bright1' && p.bestAnte < 2) return false;
    if (q.id === 'nights2' && p.bestAnte >= 2) return false;
    if (q.id === 'myth1' && !mythsOpen) return false;
    if (q.id === 'eclipse2' && mythsOpen) return false;
    return true;
  });
}

function generateForDate(p: Profile, date: string): NonNullable<Profile['quests']> {
  const rng = createRng(hashSeed(`starweave-quests-${date}`));
  const quests = ([0, 1, 2] as const).map((slot) => {
    const pool = poolForSlot(slot, p);
    const pick = pool[Math.floor(random(rng) * pool.length)] ?? pool[0]!;
    return { id: pick.id, progress: 0, claimed: false };
  });
  return { date, quests, rerollsUsed: 0, allClaimed: false, doubledToday: false };
}

/**
 * Гарантирует актуальные 3 задания на `date`. При смене дня незабранные выполненные
 * вчерашние награды автоматически зачисляются в Лучи, чтобы игрок ничего не потерял.
 */
export function ensureDailyQuests(p: Profile, date = todayKey(), passActive = false): { state: NonNullable<Profile['quests']>; autoRays: number } {
  let autoRays = 0;
  if (p.quests && p.quests.date !== date) {
    // Защита от перевода системных часов назад
    if (date < p.quests.date) return { state: p.quests, autoRays: 0 };
    let allDone = p.quests.quests.length === 3;
    for (const q of p.quests.quests) {
      const def = questDef(q.id);
      if (!def || q.progress < def.target) {
        allDone = false;
        continue;
      }
      if (!q.claimed) {
        autoRays += addStarPathRays(p, def.rays, passActive).added;
        q.claimed = true;
      }
    }
    if (allDone && !p.quests.allClaimed) {
      autoRays += addStarPathRays(p, ALL_QUESTS_BONUS_RAYS, passActive).added;
      p.quests.allClaimed = true;
    }
    p.quests = generateForDate(p, date);
    return { state: p.quests, autoRays };
  }
  if (!p.quests) {
    p.quests = generateForDate(p, date);
  }
  return { state: p.quests, autoRays };
}

export type QuestDelta = Partial<Record<QuestKind, number>>;

/** Обновляет прогресс текущих ежедневных заданий. Возвращает id впервые выполненных. */
export function advanceDailyQuests(p: Profile, delta: QuestDelta, date = todayKey()): string[] {
  const { state } = ensureDailyQuests(p, date);
  const completed: string[] = [];
  for (const item of state.quests) {
    const def = questDef(item.id);
    if (!def) continue;
    const val = delta[def.kind];
    if (!val || val <= 0) continue;
    const wasDone = item.progress >= def.target;
    item.progress = def.maxMode ? Math.max(item.progress, val) : Math.min(def.target, item.progress + val);
    if (!wasDone && item.progress >= def.target) completed.push(item.id);
  }
  return completed;
}

/** 1 бесплатная замена незавершённого задания в день на другое из того же слота. */
export function rerollDailyQuest(p: Profile, slotIndex: number, date = todayKey()): boolean {
  const { state } = ensureDailyQuests(p, date);
  if ((state.rerollsUsed ?? 0) >= 1) return false;
  const current = state.quests[slotIndex];
  if (!current || current.claimed) return false;
  const def = questDef(current.id);
  if (!def || current.progress >= def.target) return false;
  const pool = poolForSlot(def.slot, p).filter((q) => q.id !== current.id);
  if (!pool.length) return false;
  const rng = createRng(hashSeed(`starweave-quest-reroll-${date}-${slotIndex}-${current.id}`));
  const next = pool[Math.floor(random(rng) * pool.length)]!;
  state.quests[slotIndex] = { id: next.id, progress: 0, claimed: false };
  state.rerollsUsed = (state.rerollsUsed ?? 0) + 1;
  return true;
}

export interface QuestClaimResult {
  ok: boolean;
  raysAdded: number;
  allBonusAdded: number;
}

/** Забрать награду за выполненное задание (опционально ×2 за ролик/билет, 1 раз в день). */
export function claimDailyQuest(p: Profile, slotIndex: number, opts: { doubled?: boolean; passActive?: boolean; date?: string } = {}): QuestClaimResult {
  const date = opts.date ?? todayKey();
  const { state } = ensureDailyQuests(p, date, opts.passActive);
  const item = state.quests[slotIndex];
  if (!item || item.claimed) return { ok: false, raysAdded: 0, allBonusAdded: 0 };
  const def = questDef(item.id);
  if (!def || item.progress < def.target) return { ok: false, raysAdded: 0, allBonusAdded: 0 };
  const canDouble = !!opts.doubled && !state.doubledToday;
  const mult = canDouble ? 2 : 1;
  if (canDouble) state.doubledToday = true;
  item.claimed = true;
  const raysAdded = addStarPathRays(p, def.rays * mult, !!opts.passActive).added;
  let allBonusAdded = 0;
  const allClaimedNow = state.quests.length === 3 && state.quests.every((q) => q.claimed);
  if (allClaimedNow && !state.allClaimed) {
    state.allClaimed = true;
    allBonusAdded = addStarPathRays(p, ALL_QUESTS_BONUS_RAYS, !!opts.passActive).added;
  }
  return { ok: true, raysAdded, allBonusAdded };
}

/** Можно ли применить мета-удвоение ×2 за ролик/билет сегодня. */
export function canDoubleQuestToday(p: Profile, date = todayKey()): boolean {
  const { state } = ensureDailyQuests(p, date);
  return !state.doubledToday;
}

/** Сколько выполненных заданий ждут кнопки «Забрать». */
export function unclaimedQuestsCount(p: Profile, date = todayKey()): number {
  const { state } = ensureDailyQuests(p, date);
  let n = 0;
  for (const item of state.quests) {
    const def = questDef(item.id);
    if (def && !item.claimed && item.progress >= def.target) n++;
  }
  return n;
}

import { SKY_LIST, type Unlock } from '@/core/content/skies';
import { MYTHS } from '@/core/content/myths';
import { MAX_STAKE } from '@/core/content/stakes';
import { hashSeed } from '@/core/rng';
import type { TutorialGift } from '@/core/run';
import { COMBO_IDS, type ComboId, type RunState } from '@/core/types';
import { KEYS, storage } from './storage';
import { CURRENT_SEASON_ID, retroactiveRays } from './star-path';
import { QUESTS } from './quests';

export interface DailyRecord {
  date: string;
  ante: number;
  best: number;
  finished: boolean;
}

/** Лучший итог вызова за день — для архива атласа. */
export interface ArchiveRecord {
  ante: number;
  best: number;
  /** Прошёл все восемь созвездий. */
  won?: boolean;
}

/** Состояние Звёздного пути (SP.2). */
export interface StarPathState {
  seasonId: string;
  xp: number;
  claimedFree: number[];
  claimedPremium: number[];
  prestigeClaimed?: number;
}

export interface QuestProgress {
  id: string;
  progress: number;
  claimed: boolean;
}

/** Состояние ежедневных заданий (SP.2). */
export interface DailyQuestsState {
  date: string;
  quests: QuestProgress[];
  rerollsUsed?: number;
  allClaimed?: boolean;
  /** 4-я мета-точка rewarded (×2 Лучи за дейлик, 1 раз в день). */
  doubledToday?: boolean;
}

/** Состояние Серии 7 дней (SP.2). */
export interface StreakState {
  count: number;
  lastClaimDate: string;
  lastActiveDate: string;
  shieldUsed?: boolean;
  weeksDone?: number;
  /** Если серия сорвалась — с какого дня можно восстановить за билет/ролик. */
  brokenFrom?: number;
}

export interface Profile {
  version: 2;
  runs: number;
  wins: number;
  bestAnte: number;
  bestPlacement: number;
  totalLines: number;
  seenOmens: string[];
  seenBosses: string[];
  unlockedSkies: string[];
  tutorial: string[];
  daily: DailyRecord | null;
  /** Итоги вызовов по датам: и сыгранных в свой день, и из архива. */
  archive?: Record<string, ArchiveRecord>;
  /** Наибольшая открытая звёздность. */
  maxStake: number;
  tutorialDone: boolean;
  /** Обучение пройдено до конца (не пропущено) — короткие подсказки не нужны. */
  tutorialFinished?: boolean;
  /** Коллекция: созвездия, которые игрок хоть раз собрал (кроме Россыпи). */
  combosFound?: ComboId[];
  /** Звёздный каталог (MY.4): найденные мифы в порядке находки. */
  mythsFound?: string[];
  /** Первый крест уже был. */
  crossFound?: boolean;
  /** Сколько Затмений побеждено за всё время — ступень «Небесные тела» (GF.3). */
  eclipses?: number;
  /** Коллекция трофеев (TR.4): сколько раз приручён трофей каждого Затмения. */
  tamed?: Record<string, number>;
  /** Золото и Знамения пройденного обучения — ждут первого забега. */
  tutorialGift?: TutorialGift;
  /** Когда игрок впервые открыл игру (мс). */
  firstSeen?: number;
  /** Звёздный путь (SP.2). */
  starPath?: StarPathState;
  /** Ежедневные задания (SP.2). */
  quests?: DailyQuestsState;
  /** Серия 7 дней (SP.2). */
  streak?: StreakState;
  /** Билеты без рекламы (consumable, 0..999). */
  adSkipTickets?: number;
  /** Кольцевой буфер последних id транзакций начисления билетов (идемпотентность). */
  ticketTx?: string[];
  /** Косметика, заработанная в Звёздном пути и Серии 7 дней (`back:*`, `sky:*`, `cross:*`, `frame:*`). */
  earnedCosmetics?: string[];
  /** Титулы, заработанные в Звёздном пути. */
  earnedTitles?: string[];
  /** Выбранный титул профиля. */
  activeTitle?: string;
  /** Время первого показа Стартового набора (мс, таймер 72 ч). */
  starterOfferShownAt?: number;
  /** Дата окончания 30-дневного Звёздного пропуска (мс). */
  starPassUntil?: number;
  /** Разовый подарок Лучей за завершение обучения уже выдан. */
  tutorialRaysClaimed?: boolean;
}

export function emptyProfile(): Profile {
  return {
    version: 2,
    runs: 0,
    wins: 0,
    bestAnte: 0,
    bestPlacement: 0,
    totalLines: 0,
    seenOmens: [],
    seenBosses: [],
    unlockedSkies: ['classic'],
    tutorial: [],
    daily: null,
    maxStake: 0,
    tutorialDone: false,
    firstSeen: Date.now(),
  };
}

/** Текущая версия профиля. Новая версия — шаг в `PROFILE_MIGRATIONS` и тест на старый JSON. */
export const PROFILE_VERSION = 2;

/**
 * Шаги миграции: `n` переводит профиль версии `n` в `n + 1`.
 * 1 -> 2 (SP.2): добавляется Звёздный путь с ретроактивным начислением Лучей ветеранам.
 */
const PROFILE_MIGRATIONS: Record<number, (p: Record<string, unknown>) => void> = {
  1(p) {
    const runs = typeof p.runs === 'number' && Number.isFinite(p.runs) && p.runs > 0 ? p.runs : 0;
    const wins = typeof p.wins === 'number' && Number.isFinite(p.wins) && p.wins > 0 ? p.wins : 0;
    const eclipses = typeof p.eclipses === 'number' && Number.isFinite(p.eclipses) && p.eclipses > 0 ? p.eclipses : 0;
    if (runs > 0 && !p.starPath) {
      const xp = retroactiveRays({ runs, wins, eclipses });
      if (xp > 0) {
        p.starPath = { seasonId: CURRENT_SEASON_ID, xp, claimedFree: [], claimedPremium: [], prestigeClaimed: 0 };
      }
    }
    p.version = 2;
  },
};

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, def: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : def);
const strs = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length <= 64))] : []);
const ints = (v: unknown, max: number): number[] =>
  Array.isArray(v)
    ? [...new Set(v.filter((x): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= max))].sort((a, b) => a - b)
    : [];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Профиль из сырых данных (TD.1 / SP.2): каждое поле проверяется по типу, неверное заменяется
 * значением по умолчанию — `seenOmens: null` из облака или старой сборки больше не роняет игру.
 */
export function sanitizeProfile(p: Raw): Profile {
  const base = emptyProfile();
  const out: Profile = {
    ...base,
    runs: num(p.runs, 0),
    wins: num(p.wins, 0),
    bestAnte: num(p.bestAnte, 0),
    bestPlacement: num(p.bestPlacement, 0),
    totalLines: num(p.totalLines, 0),
    seenOmens: strs(p.seenOmens),
    seenBosses: strs(p.seenBosses),
    unlockedSkies: strs(p.unlockedSkies).length ? strs(p.unlockedSkies) : base.unlockedSkies,
    tutorial: strs(p.tutorial),
    daily: null,
    maxStake: Math.min(MAX_STAKE, num(p.maxStake, 0)),
    tutorialDone: p.tutorialDone === true,
    // Профили до 0.5.8 без даты: игравшие — давно с нами, остальные — с этой минуты
    firstSeen: typeof p.firstSeen === 'number' ? p.firstSeen : num(p.runs, 0) > 0 ? 0 : Date.now(),
  };
  if (!out.unlockedSkies.includes('classic')) out.unlockedSkies.unshift('classic');
  const d = p.daily;
  if (isObj(d) && typeof d.date === 'string' && DATE.test(d.date)) {
    out.daily = { date: d.date, ante: num(d.ante, 0), best: num(d.best, 0), finished: d.finished === true };
  }
  if (isObj(p.archive)) {
    const archive: Record<string, ArchiveRecord> = {};
    for (const [date, r] of Object.entries(p.archive)) {
      if (!DATE.test(date) || !isObj(r)) continue;
      archive[date] = { ante: num(r.ante, 0), best: num(r.best, 0), ...(r.won === true ? { won: true } : {}) };
    }
    out.archive = archive;
  }
  if (p.tutorialFinished === true) out.tutorialFinished = true;
  const combos = strs(p.combosFound).filter((id): id is ComboId => (COMBO_IDS as readonly string[]).includes(id));
  if (combos.length) out.combosFound = combos;
  const myths = strs(p.mythsFound).filter((id) => MYTHS.some((m) => m.id === id));
  if (myths.length) out.mythsFound = [...new Set(myths)];
  if (p.crossFound === true) out.crossFound = true;
  if (num(p.eclipses, 0) > 0) out.eclipses = num(p.eclipses, 0);
  if (isObj(p.tamed)) {
    const tamed = Object.fromEntries(Object.entries(p.tamed).filter(([id, n]) => id.length <= 64 && num(n, 0) >= 1).map(([id, n]) => [id, Math.floor(n as number)]));
    if (Object.keys(tamed).length) out.tamed = tamed;
  }
  if (isObj(p.tutorialGift)) out.tutorialGift = { gold: num(p.tutorialGift.gold, 0) };
  // Новые поля v2 (SP.2)
  if (isObj(p.starPath)) {
    const sp = p.starPath;
    const seasonId = typeof sp.seasonId === 'string' && sp.seasonId.length <= 24 ? sp.seasonId : CURRENT_SEASON_ID;
    out.starPath = {
      seasonId,
      xp: Math.floor(num(sp.xp, 0)),
      claimedFree: ints(sp.claimedFree, 30),
      claimedPremium: ints(sp.claimedPremium, 30),
      ...(num(sp.prestigeClaimed, 0) > 0 ? { prestigeClaimed: Math.floor(num(sp.prestigeClaimed, 0)) } : {}),
    };
  }
  if (isObj(p.quests) && typeof p.quests.date === 'string' && DATE.test(p.quests.date) && Array.isArray(p.quests.quests)) {
    const valid = p.quests.quests
      .filter((q): q is Raw => isObj(q) && typeof q.id === 'string' && Object.hasOwn(QUESTS, q.id))
      .slice(0, 3)
      .map((q) => ({ id: q.id as string, progress: Math.floor(num(q.progress, 0)), claimed: q.claimed === true }));
    if (valid.length) {
      out.quests = {
        date: p.quests.date,
        quests: valid,
        ...(num(p.quests.rerollsUsed, 0) > 0 ? { rerollsUsed: Math.min(1, Math.floor(num(p.quests.rerollsUsed, 0))) } : {}),
        ...(p.quests.allClaimed === true ? { allClaimed: true } : {}),
        ...(p.quests.doubledToday === true ? { doubledToday: true } : {}),
      };
    }
  }
  if (isObj(p.streak)) {
    const st = p.streak;
    const lastClaimDate = typeof st.lastClaimDate === 'string' && (st.lastClaimDate === '' || DATE.test(st.lastClaimDate)) ? st.lastClaimDate : '';
    const lastActiveDate = typeof st.lastActiveDate === 'string' && (st.lastActiveDate === '' || DATE.test(st.lastActiveDate)) ? st.lastActiveDate : '';
    out.streak = {
      count: Math.min(7, Math.floor(num(st.count, 0))),
      lastClaimDate,
      lastActiveDate,
      ...(st.shieldUsed === true ? { shieldUsed: true } : {}),
      ...(num(st.weeksDone, 0) > 0 ? { weeksDone: Math.floor(num(st.weeksDone, 0)) } : {}),
      ...(num(st.brokenFrom, 0) >= 2 ? { brokenFrom: Math.min(7, Math.floor(num(st.brokenFrom, 0))) } : {}),
    };
  }
  const tickets = Math.min(999, Math.floor(num(p.adSkipTickets, 0)));
  if (tickets > 0) out.adSkipTickets = tickets;
  const tx = strs(p.ticketTx).slice(-24);
  if (tx.length) out.ticketTx = tx;
  const cosmetics = strs(p.earnedCosmetics);
  if (cosmetics.length) out.earnedCosmetics = cosmetics;
  const titles = strs(p.earnedTitles);
  if (titles.length) out.earnedTitles = titles;
  if (typeof p.activeTitle === 'string' && p.activeTitle.length <= 40) out.activeTitle = p.activeTitle;
  if (typeof p.starterOfferShownAt === 'number' && Number.isFinite(p.starterOfferShownAt) && p.starterOfferShownAt > 0) {
    out.starterOfferShownAt = p.starterOfferShownAt;
  }
  if (typeof p.starPassUntil === 'number' && Number.isFinite(p.starPassUntil) && p.starPassUntil > 0) {
    out.starPassUntil = p.starPassUntil;
  }
  if (p.tutorialRaysClaimed === true) out.tutorialRaysClaimed = true;
  return out;
}

/** Начислить Билеты без рекламы (с идемпотентностью по `txId` для покупок/наград). */
export function grantTickets(p: Profile, amount: number, txId?: string): boolean {
  const n = Math.floor(amount);
  if (n <= 0) return false;
  if (txId) {
    const list = (p.ticketTx ??= []);
    if (list.includes(txId)) return false;
    list.push(txId);
    if (list.length > 24) list.splice(0, list.length - 24);
  }
  p.adSkipTickets = Math.min(999, (p.adSkipTickets ?? 0) + n);
  return true;
}

/** Списать 1 Билет без рекламы; возвращает true при успехе. */
export function spendTicket(p: Profile): boolean {
  const cur = p.adSkipTickets ?? 0;
  if (cur <= 0) return false;
  p.adSkipTickets = cur - 1;
  return true;
}

/** Версия профиля, лежащего в хранилище (или null). */
function storedVersion(): number | null {
  try {
    const p = JSON.parse(storage.get(KEYS.profile) ?? 'null') as unknown;
    return isObj(p) && typeof p.version === 'number' ? p.version : null;
  } catch {
    return null;
  }
}

/**
 * Читает профиль: старые версии мигрируют по шагам, поля проверяются. Профиль новее этой
 * сборки (облако от свежей версии игры) читается насколько понятен, но не перезаписывается
 * — см. `saveProfile`.
 */
export function loadProfile(): Profile {
  try {
    const p = JSON.parse(storage.get(KEYS.profile) ?? 'null') as unknown;
    if (isObj(p) && typeof p.version === 'number' && p.version >= 1) {
      for (let v = p.version; v < PROFILE_VERSION; v++) PROFILE_MIGRATIONS[v]?.(p);
      return sanitizeProfile(p);
    }
  } catch {
    /* битый профиль — начинаем заново */
  }
  return emptyProfile();
}

export function saveProfile(p: Profile): void {
  // Профиль из более новой версии игры не затираем: иначе старая сборка на втором устройстве
  // стёрла бы его и в облаке
  const stored = storedVersion();
  if (stored !== null && stored > PROFILE_VERSION) return;
  storage.set(KEYS.profile, JSON.stringify(p));
}

/**
 * Открыта ли колода неба. Колоды атласа открывает покупка (`owned` — купленное на этой
 * площадке), остальные — достижения профиля.
 */
export function isUnlocked(unlock: Unlock, p: Profile, owned: ReadonlySet<string> = new Set()): boolean {
  switch (unlock.kind) {
    case 'atlas':
      return owned.has('atlas_content') || owned.has('atlas');
    case 'default':
      return true;
    case 'reachAnte':
      return p.bestAnte >= unlock.ante;
    case 'winRun':
      return p.wins > 0;
    case 'linesTotal':
      return p.totalLines >= unlock.lines;
    case 'runsDone':
      return p.runs >= unlock.runs;
    case 'eclipses':
      return (p.eclipses ?? 0) >= unlock.count;
    case 'omensSeen':
      return p.seenOmens.length >= unlock.count;
    case 'combos':
      return (p.combosFound?.length ?? 0) >= unlock.count;
  }
}

/** Пересчитывает открытые небеса; возвращает только что открытые. */
export function refreshUnlocks(p: Profile): string[] {
  const fresh: string[] = [];
  for (const sky of SKY_LIST) {
    // Колоды атласа не записываются в профиль: они открыты, пока атлас куплен
    if (sky.unlock.kind !== 'atlas' && !p.unlockedSkies.includes(sky.id) && isUnlocked(sky.unlock, p)) {
      p.unlockedSkies.push(sky.id);
      fresh.push(sky.id);
    }
  }
  return fresh;
}

export function markSeen(p: Profile, run: RunState): void {
  for (const o of run.omens) if (!p.seenOmens.includes(o.id)) p.seenOmens.push(o.id);
  const boss = run.night?.bossId;
  if (boss && !p.seenBosses.includes(boss)) p.seenBosses.push(boss);
}

/** Трофей Затмения взят (TR.4): ещё одно приручение в коллекцию. */
export function markTamed(p: Profile, bossId: string): void {
  p.tamed = { ...p.tamed, [bossId]: (p.tamed?.[bossId] ?? 0) + 1 };
}

/** Знамения, встреченные в Обсерватории, считаются открытыми для Кодекса. */
export function markOmensSeen(p: Profile, ids: string[]): boolean {
  let changed = false;
  for (const id of ids) {
    if (!p.seenOmens.includes(id)) {
      p.seenOmens.push(id);
      changed = true;
    }
  }
  return changed;
}

/** Созвездия коллекции — все, кроме Россыпи («ничего не совпало» нечего собирать). */
export const COLLECTIBLE_COMBOS: readonly ComboId[] = COMBO_IDS.filter((id) => id !== 'scatter');

/** Что впервые случилось за ход: новые созвездия коллекции, первый крест, новые мифы каталога. */
export interface Discovery {
  combos: ComboId[];
  cross: boolean;
  myths: string[];
}

/** Записывает вспыхнувшие созвездия в коллекцию; возвращает то, что открыто впервые. */
export function recordDiscoveries(p: Profile, combos: readonly ComboId[], lines: number): Discovery {
  const found = (p.combosFound ??= []);
  const fresh: ComboId[] = [];
  for (const id of combos) {
    if (COLLECTIBLE_COMBOS.includes(id) && !found.includes(id) && !fresh.includes(id)) fresh.push(id);
  }
  found.push(...fresh);
  const cross = lines >= 2 && !p.crossFound;
  if (cross) p.crossFound = true;
  return { combos: fresh, cross, myths: [] };
}

/** Записывает сложившиеся мифы в Звёздный каталог; возвращает впервые найденные. */
export function recordMyths(p: Profile, myths: readonly string[]): string[] {
  const found = (p.mythsFound ??= []);
  const fresh = [...new Set(myths)].filter((id) => !found.includes(id));
  found.push(...fresh);
  return fresh;
}

/** Итог забега в профиль. Возвращает открытые небеса. */
export function recordRunEnd(p: Profile, run: RunState, won: boolean): string[] {
  // Забег мог уже быть записан (победа, затем бесконечный режим) — второй раз не считаем
  const already = run.recordedLines !== undefined;
  if (!already) {
    p.runs += 1;
    if (won) p.wins += 1;
  }
  if (won) p.maxStake = Math.max(p.maxStake, Math.min(MAX_STAKE, (run.stake ?? 0) + 1));
  p.bestAnte = Math.max(p.bestAnte, run.ante);
  p.bestPlacement = Math.max(p.bestPlacement, run.stats.bestPlacement);
  p.totalLines += run.stats.linesIgnited - (run.recordedLines ?? 0);
  run.recordedLines = run.stats.linesIgnited;
  if (run.daily) {
    const date = run.dailyDate ?? todayKey();
    if (!run.archive) {
      const prev = p.daily?.date === date ? p.daily : null;
      p.daily = {
        date,
        ante: Math.max(prev?.ante ?? 0, run.ante),
        best: Math.max(prev?.best ?? 0, run.stats.bestPlacement),
        finished: true,
      };
    }
    recordArchive(p, date, run.ante, run.stats.bestPlacement, won);
  }
  return refreshUnlocks(p);
}

function recordArchive(p: Profile, date: string, ante: number, best: number, won: boolean): void {
  const archive = (p.archive ??= {});
  const prev = archive[date];
  archive[date] = {
    ante: Math.max(prev?.ante ?? 0, ante),
    best: Math.max(prev?.best ?? 0, best),
    ...(won || prev?.won ? { won: true } : {}),
  };
}

/** Отмена записи поражения: забег продолжился после «второго шанса». */
export function unrecordRunEnd(p: Profile, run: RunState): void {
  if (run.recordedLines === undefined) return;
  p.runs = Math.max(0, p.runs - 1);
  p.totalLines = Math.max(0, p.totalLines - run.recordedLines);
  delete run.recordedLines;
  if (run.daily && !run.archive && p.daily) p.daily.finished = false;
}

/** Вызов дня начат: вторая попытка за день не даётся. */
export function markDailyStarted(p: Profile): void {
  const date = todayKey();
  if (p.daily?.date !== date) p.daily = { date, ante: 0, best: 0, finished: false };
}

export function dailyTaken(p: Profile): boolean {
  return p.daily?.date === todayKey();
}

/** Прогресс по ходу забега (дошёл до созвездия — уже засчитано, даже если вкладку закроют). */
export function recordProgress(p: Profile, run: RunState): string[] {
  p.bestAnte = Math.max(p.bestAnte, run.ante);
  markSeen(p, run);
  return refreshUnlocks(p);
}

export function todayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function dailySeed(date = todayKey()): number {
  return hashSeed(`starweave-daily-${date}`);
}

/** Первый вызов дня — с него начинается архив. */
export const FIRST_DAILY = '2026-10-01';

function keyToUtc(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

/** Номер дня с запуска — для строки шеринга. */
export function dailyNumber(date: Date | string = new Date()): number {
  const key = typeof date === 'string' ? date : todayKey(date);
  return Math.max(1, Math.round((keyToUtc(key) - keyToUtc(FIRST_DAILY)) / 86400000) + 1);
}

/** Прошедшие вызовы дня, от вчерашнего к первому. */
export function archiveDates(today = todayKey()): string[] {
  const out: string[] = [];
  const first = keyToUtc(FIRST_DAILY);
  for (let at = keyToUtc(today) - 86400000; at >= first; at -= 86400000) out.push(new Date(at).toISOString().slice(0, 10));
  return out;
}

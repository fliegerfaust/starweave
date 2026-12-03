import { forgetClientId, track } from '@/analytics';
import { canRerollGift, currentChoice } from '@/core/choices';
import { RuleError } from '@/core/errors';
import { apply, newLoggedRun, type Command } from '@/core/commands';
import { canExtraBurn } from '@/core/night';
import { GIFT_GOLD_CAP, canDoubleReward, canRevive } from '@/core/run';
import { canFreeReroll, isOnboardingShop } from '@/core/shop';
import { deserializeRun, serializeRun } from '@/core/save';
import { applyTutorialNight, newTutorialRun, tutorialShop } from '@/core/tutorial';
import type { GameEvent, RunState } from '@/core/types';
import { dict, named, t } from '@/i18n';
import { featSigil } from '@/art/sigil';
import { featStates } from '@/meta/achievements';
import { sendHallSnapshot } from '@/meta/hall-sync';
import { dailySeed, todayKey, loadProfile, saveProfile, type Discovery } from '@/meta/profile';
import { recordEvent, unlocksFor, type ProgressEvent, type ProgressResult } from '@/meta/progress';
import { KEYS, storage } from '@/meta/storage';
import { TutorialDirector } from '@/tutorial/director';
import { clearCoach } from '@/ui/tutorial';
import { canvasImg, dpr, h } from '@/ui/dom';
import { clearInfoToasts, toast } from '@/ui/widgets';
import type { App } from './app';
import { compareToChallenge, type Challenge } from './challenge';
import type { NightAction } from './night/scene';

/**
 * Забег от старта до итогов: команды ядра, запись итогов в профиль, сохранение на
 * устройство и в облако площадки, учебный забег. UI меняет забег только через этот класс.
 */
export class RunController {
  run: RunState | null = deserializeRun(storage.get(KEYS.run));
  /** Рекорд хода до записи итогов забега — окно итогов сравнивает с ним честно. */
  bestBefore = 0;
  tutorial: TutorialDirector | null = null;
  private cloudTimer = 0;

  constructor(private readonly app: App) {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      this.save();
      this.flushCloudSave();
    });
  }

  private route(): void {
    void this.app.router.route();
  }

  get hasSave(): boolean {
    return !!this.run && !this.run.tutorial && this.run.phase !== 'gameOver' && this.run.phase !== 'victory';
  }

  // ─── Старт ──────────────────────────────────────────────────────────────

  /** Старый забег перед новым: обучение возвращает настоящее сохранение, брошенный засчитывается сданным. */
  private closeCurrent(): void {
    if (this.run?.tutorial) this.endTutorial();
    if (this.hasSave && this.run) this.progress({ e: 'runEnd', won: false }, this.run, false);
  }

  /** Лучи, начисленные за текущий забег (для полосы прогресса в итогах SP.4). */
  runRaysEarned = this.run?.recordedRays ?? 0;
  /** Отметка старта текущей ночи для активного времени ночи (RV.2). */
  private nightStartedAt = 0;

  /**
   * Событие прогресса — в профиль через `meta/progress.ts`, профиль — на устройство и в
   * облако, открытые небеса — тостом (`announce: false` — молча, как у сданного забега).
   */
  progress(ev: ProgressEvent, run: RunState = this.run!, announce = true): ProgressResult {
    // Достижения считаются по профилю: открытые до события запоминаем, чтобы найти новые.
    // Профиль сменился (сброс прогресса) — список считается заново, без тостов за старое
    if (this.featsProfile !== this.app.profile) {
      this.featsProfile = this.app.profile;
      this.featsDone = this.doneFeats();
    }
    if (ev.e === 'runStart') this.runRaysEarned = 0;
    const result = recordEvent(this.app.profile, run, ev, { owned: this.app.money.purchases.owned });
    if (result.raysAdded) this.runRaysEarned += result.raysAdded;
    if (result.levelUp) {
      track('pass_level_up', { level: result.levelUp, xp: this.app.profile.starPath?.xp ?? 0 });
    }
    if (result.questsDone?.length) {
      const quests = this.app.profile.quests?.quests ?? [];
      for (const qid of result.questsDone) {
        const slot = quests.findIndex((q) => q.id === qid);
        track('quest_complete', { id: qid, slot: slot >= 0 ? slot : 0 });
      }
    }
    if (result.changed) {
      this.persistProfile();
      this.checkFeats(announce && !run.tutorial && !run.night?.onboarding);
      if (ev.e === 'runEnd' || ev.e === 'progress') sendHallSnapshot(this.app.profile);
    }
    if (announce) this.announceUnlocks(result.skies);
    return result;
  }

  /** Открытые достижения на момент последней проверки (HF.4) и профиль, к которому они относятся. */
  private featsDone: Set<string> = new Set();
  private featsProfile: object | null = null;

  private doneFeats(): Set<string> {
    return new Set(featStates(this.app.profile).filter((s) => s.done).map((s) => s.def.id));
  }

  /** Новые достижения — в общую очередь тостов с медальоном, после открытий и без наложений (ONB.6). */
  private checkFeats(announce: boolean): void {
    const now = featStates(this.app.profile).filter((s) => s.done);
    const fresh = now.filter((s) => !this.featsDone.has(s.def.id));
    this.featsDone = new Set(now.map((s) => s.def.id));
    fresh.forEach((s) => {
      track('feat_unlock', { id: s.def.id, runs: this.app.profile.runs });
      if (!announce) return;
      const medal = h('span.feat-toast-medal', null, canvasImg(featSigil(s.def.motif, s.def.fam, s.def.tier, 36, dpr()), 36));
      toast(t('hall.unlocked', { name: dict().hall.feat[s.def.id]?.[0] ?? s.def.id }), 'info', medal, {
        onShow: () => this.app.svc.audio.bell(4 + s.def.tier),
      });
    });
  }

  /** Что впервые нашлось за последний ход: экран ночи празднует это после подсчёта. */
  private discovery: Discovery | null = null;

  takeDiscovery(): Discovery | null {
    const d = this.discovery;
    this.discovery = null;
    return d;
  }

  /**
   * Первый запуск без меню (`quickStart`, ONB.3): сразу 1-я ночь настоящего забега
   * с бесшовным онбордингом, без отдельного режима обучения. false — показываем меню.
   */
  firstLaunch(): boolean {
    const { app } = this;
    const { profile } = app;
    if (!app.features.quickStart || this.hasSave || profile.tutorialDone || profile.runs > 0 || app.pendingChallenge) return false;
    profile.tutorialDone = true;
    this.persistProfile();
    this.startRun('classic', false, 0, undefined, { onboarding: true });
    this.doBeginNight();
    return true;
  }

  /** Мягкий рестарт 1-й ночи онбординга, если новичок всё-таки потратил все ходы. */
  retryOnboardingNight(): void {
    clearCoach();
    clearInfoToasts();
    this.startRun('classic', false, 0, undefined, { onboarding: true });
    this.doBeginNight();
  }

  /** Запустить бесшовный онбординг (ONB.5): Ночь 1 -> Первое Знамение -> Ночь 2 -> 1-я лавка. */
  startOnboarding(): void {
    clearCoach();
    clearInfoToasts();
    this.tutorial?.stop();
    this.tutorial = null;
    document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
    this.app.profile.tutorialDone = true;
    this.app.profile.tutorial = this.app.profile.tutorial.filter((s) => !['shop', 'shopSimple', 'shopSimpleLook', 'burn'].includes(s));
    this.persistProfile();
    this.startRun('classic', false, 0, undefined, { onboarding: true });
    this.doBeginNight();
  }

  /** Обучение первого запуска — одна ночь: Обсерваторию потом объяснит подсказка. */
  private get shortTutorial(): boolean {
    return this.tutorialSource === 'auto';
  }

  /** Первый забег сразу с ночи: небо — классика, карта главы покажется после первой ночи. */
  private startFirstNight(): void {
    this.startRun('classic');
    this.doBeginNight();
  }

  /** После обучения: из первого запуска — сразу в ночь, из меню — как раньше, на карту главы. */
  startRunAfterTutorial(): void {
    if (this.shortTutorial) this.startFirstNight();
    else this.startRun('classic');
  }

  /** `seed` — переиграть тот же расклад (после поражения); иначе случайный. */
  startRun(skyId: string, daily = false, stake = 0, seed?: number, opts?: { onboarding?: boolean }): void {
    const { profile } = this.app;
    clearInfoToasts();
    this.closeCurrent();
    const runSeed = daily ? dailySeed() : (seed ?? (Math.random() * 2 ** 32) >>> 0);
    const onboarding = !!opts?.onboarding && !daily && profile.runs === 0;
    // Самый первый забег начинается со щедрой ночи (или бесшовного онбординга)
    const gentle = !onboarding && !daily && profile.runs === 0;
    const gift = gentle ? profile.tutorialGift : undefined;
    const unlocks = unlocksFor(profile, daily, this.app.money.purchases.owned);
    this.run = newLoggedRun({ seed: runSeed, skyId, daily, dailyDate: daily ? todayKey() : undefined, stake: daily ? 0 : stake, gentle, onboarding, gift, unlocks });
    // Подарок — один раз: в первый забег или никогда (первым сыгран вызов дня)
    if (!daily || profile.runs > 0) delete profile.tutorialGift;
    this.progress({ e: 'runStart' });
    track('run_start', { runs: profile.runs, sky: skyId, stake: daily ? 0 : stake, daily, gentle: gentle || onboarding, gift: !!gift, replay: seed !== undefined });
    this.save();
    this.route();
  }

  /**
   * Вызов друга: тот же сид, небо и звёздность, что были у него. Без щедрой первой ночи
   * и без подарка обучения — иначе расклад другой и сравнивать нечестно. Подарок не тратится.
   */
  startChallenge(c: Challenge): void {
    this.closeCurrent();
    this.run = newLoggedRun({
      seed: c.seed,
      skyId: c.skyId,
      stake: c.stake,
      unlocks: unlocksFor(this.app.profile, true),
      challenge: { ante: c.ante, best: c.best },
    });
    this.progress({ e: 'runStart' });
    track('challenge_accept', { ante: c.ante, best: c.best });
    track('run_start', { runs: this.app.profile.runs, sky: c.skyId, stake: c.stake, daily: false, challenge: true });
    this.save();
    this.route();
  }

  /** Вызов прошедшего дня из архива атласа: тот же сид, что был в тот день. */
  startArchive(date: string): void {
    this.closeCurrent();
    this.run = newLoggedRun({ seed: dailySeed(date), skyId: 'classic', daily: true, dailyDate: date, archive: true, unlocks: unlocksFor(this.app.profile, true) });
    this.progress({ e: 'runStart' });
    track('run_start', { runs: this.app.profile.runs, sky: 'classic', stake: 0, daily: true, archive: true });
    this.save();
    this.route();
  }

  // ─── Ход забега ─────────────────────────────────────────────────────────

  /** Кнопки фаз могут нажать дважды, пока закрывается модалка: второе нажатие — тихо игнорируем. */
  private guarded(fn: () => void): boolean {
    // Забега уже нет (обучение закончилось, пока на экране висело его окно) — кнопке нечего делать
    if (!this.run) return false;
    try {
      fn();
      return true;
    } catch (e) {
      if (!(e instanceof RuleError)) throw e;
      return false;
    }
  }

  /** Войти в Комету или Телескоп (RT.4): выбрать узел пути, если надо, и открыть его выбор. */
  visitWonder(node?: number): void {
    if (!this.guarded(() => {
      if (node !== undefined) apply(this.run!, { c: 'route', node });
      apply(this.run!, { c: 'visit' });
    })) return;
    this.save();
    this.route();
  }

  /** Обмен Кометы, улучшение Телескопа или «Мимо» — и дальше по пути главы. */
  wonderAction(cmd: Command): void {
    if (!this.guarded(() => apply(this.run!, cmd))) return;
    track('wonder', { kind: cmd.c === 'skip' ? 'pass' : 'take', ante: this.run!.ante });
    this.save();
    this.route();
  }

  /** Начать ночь; `node` — узел пути, выбранный на развилке главы (RT.1). */
  beginNight(node?: number): void {
    this.guarded(() => {
      if (node !== undefined) apply(this.run!, { c: 'route', node });
      this.doBeginNight();
    });
  }

  private doBeginNight(): void {
    const run = this.run!;
    apply(run, { c: 'startNight' });
    this.nightStartedAt = Date.now();
    if (run.tutorial) applyTutorialNight(run, run.chapter.path.length);
    else track('night_start', { ante: run.ante, night: run.night!.kind, boss: run.night!.bossId ?? '', gentle: !!run.night!.gentle });
    this.progress({ e: 'nightStart' });
    this.app.money.refreshRewarded();
    this.save();
    this.route();
  }

  /** Действие ночи. Ошибки правил превращаются в подсказку. */
  act(action: NightAction): GameEvent[] | null {
    const run = this.run;
    if (!run) return null;
    try {
      const events = apply(run, action.kind === 'place' ? { c: 'place', hand: action.handIndex, cell: action.cell } : { c: 'burn', hand: action.handIndex });
      if (action.kind === 'burn') this.progress({ e: 'burn' });
      this.afterAction(events);
      return events;
    } catch (e) {
      if (e instanceof RuleError) {
        toast(t(`errors.${e.code}`), 'warn');
        return null;
      }
      throw e;
    }
  }

  private afterAction(events: GameEvent[]): void {
    const run = this.run!;
    const lost = events.some((e) => e.t === 'nightLost');
    const won = events.some((e) => e.t === 'nightWon');
    if ((lost || won) && !run.tutorial) this.trackNightEnd(won);
    this.discovery = this.progress({ e: 'turn', events }).discovery;
    if (run.tutorial) {
      // Учебную ночь проиграть почти нельзя, но если вышло — начинаем обучение заново
      return;
    }
    if (lost && run.night?.onboarding) {
      // На 1-й ночи онбординга поражение не записываем в профиль — даём мягко переиграть
      storage.remove(KEYS.run);
      return;
    }
    if (lost) {
      this.trackRunEnd('lost');
      this.bestBefore = this.app.profile.bestPlacement;
      this.progress({ e: 'runEnd', won: false });
      storage.remove(KEYS.run);
      return;
    }
    this.save();
  }

  private trackNightEnd(won: boolean): void {
    const run = this.run!;
    const n = run.night!;
    const sec = this.nightStartedAt > 0 ? Math.min(3600, Math.max(1, Math.round((Date.now() - this.nightStartedAt) / 1000))) : undefined;
    track('night_end', {
      ante: run.ante,
      night: n.kind,
      boss: n.bossId ?? '',
      won,
      score: n.score,
      target: n.target,
      // Цель 0 (обучение) даёт бесконечность — сервер такую пачку отбрасывал целиком (SA.8)
      ratio: n.target > 0 ? Math.round((n.score / n.target) * 100) / 100 : 0,
      moves_left: n.movesLeft,
      burns_left: n.burnsLeft,
      lines: n.linesIgnited,
      runs: this.app.profile.runs,
      ...(sec !== undefined ? { active_sec: sec } : {}),
    });
  }

  private trackRunEnd(result: 'lost' | 'abandon' | 'victory'): void {
    const run = this.run!;
    track('run_end', {
      result,
      ante: run.ante,
      nights: run.stats.nightsWon,
      lines: run.stats.linesIgnited,
      best: run.stats.bestPlacement,
      crosses: run.stats.crosses,
      omens: run.omens.map((o) => o.id).join(','),
    });
    if (run.challenge && result !== 'abandon') {
      const ante = result === 'victory' ? 9 : run.ante;
      const c = run.challenge;
      track('challenge_result', { ante, best: run.stats.bestPlacement, their_ante: c.ante, their_best: c.best, outcome: compareToChallenge(c, ante, run.stats.bestPlacement) });
    }
  }

  /** `stay` — экран ночи ещё сыграет сцену трофея (TR.2) и сам уйдёт в Обсерваторию. */
  collectReward(stay = false): void {
    this.guarded(() => this.doCollectReward(stay));
  }

  private doCollectReward(stay: boolean): void {
    const run = this.run!;
    // Короткое обучение кончается на награде первой ночи: она уходит в первый забег
    if (run.tutorial && this.shortTutorial) return this.finishTutorial();
    apply(run, { c: 'collectReward' });
    if (run.tutorial) run.shop = tutorialShop();
    this.save();
    if (stay && (currentChoice(run)?.kind === 'trophy' || currentChoice(run)?.kind === 'starterOmen')) return;
    this.route();
  }

  /** Выбор стартового Знамения 1 из 3 после 1-й ночи онбординга → сразу 2-я ночь. */
  chooseStarterOmen(index: number): void {
    const run = this.run;
    const choice = run ? currentChoice(run) : null;
    if (!run || choice?.kind !== 'starterOmen') return;
    if (!this.guarded(() => apply(run, { c: 'choose', index }))) return;
    this.progress({ e: 'omensShown', ids: choice.options }, run);
    this.progress({ e: 'progress' });
    this.doBeginNight();
  }

  /** Сцена трофея сыграна — в Обсерваторию (там дар ночи и лавка). */
  afterTrophy(): void {
    this.route();
  }

  leaveShop(): void {
    this.guarded(() => this.doLeaveShop());
  }

  private doLeaveShop(): void {
    const run = this.run!;
    const { profile } = this.app;
    apply(run, { c: 'leaveShop' });
    if (run.tutorial) {
      // В обучении карту созвездия пропускаем — сразу вторая ночь
      this.doBeginNight();
      return;
    }
    if (run.phase === 'victory') {
      this.trackRunEnd('victory');
      this.app.platform.happytime?.();
      this.bestBefore = profile.bestPlacement;
      this.progress({ e: 'runEnd', won: true });
    } else {
      this.progress({ e: 'progress' });
    }
    this.save();
    // Межстраничная реклама на выходе из Обсерватории (MN.3: between_antes или between_nights по AdConfig)
    const ad = run.phase === 'map'
      ? this.app.money.maybeInterstitial({
          placement: run.chapter.path.length === 0 ? 'between_antes' : 'between_nights',
          ante: run.ante,
          nightsWon: run.stats.nightsWon,
          isNewcomer: this.app.profile.runs === 0,
          tutorial: run.tutorial || isOnboardingShop(run),
        })
      : null;
    if (ad) {
      void ad.then(() => this.route());
      return;
    }
    this.route();
  }

  /** Действие в Обсерватории: ошибки правил — подсказкой, успех — сохранение. */
  shopAction(cmd: Command): boolean {
    const run = this.run;
    if (!run) return false;
    // Трофей, а не парное Знамение: приручение — в коллекцию (TR.4)
    const choice = currentChoice(run);
    const offer = cmd.c === 'choose' && choice?.kind === 'trophy' ? choice.options[cmd.index] : undefined;
    try {
      apply(run, cmd);
      if (offer?.k === 'trophy') this.progress({ e: 'tamed', bossId: offer.id });
      if (cmd.c === 'buyOmen' || cmd.c === 'buyItem' || cmd.c === 'buyPack') this.progress({ e: 'shopBuy' });
      this.save();
      return true;
    } catch (e) {
      if (e instanceof RuleError) {
        toast(t(`errors.${e.code}`), 'warn');
        return false;
      }
      throw e;
    }
  }

  continueEndless(): void {
    if (!this.guarded(() => apply(this.run!, { c: 'continueEndless' }))) return;
    this.save();
    this.route();
  }

  abandonRun(): void {
    if (this.run?.tutorial) return this.skipTutorial();
    if (this.run && this.run.phase !== 'gameOver' && this.run.phase !== 'victory') {
      this.trackRunEnd('abandon');
      this.progress({ e: 'runEnd', won: false }, this.run, false);
    }
    this.run = null;
    storage.remove(KEYS.run);
    void this.app.router.goMenu();
  }

  /** Рестарт забега с экрана поражения с проверкой interstitial `game_over` (MN.3). */
  restartAfterLoss(skyId: string, stake = 0, seed?: number): void {
    const prev = this.run;
    const ad = prev && prev.phase === 'gameOver'
      ? this.app.money.maybeInterstitial({
          placement: 'game_over',
          ante: prev.ante,
          nightsWon: prev.stats.nightsWon,
          isNewcomer: this.app.profile.runs <= 1,
          tutorial: prev.tutorial,
        })
      : null;
    if (ad) {
      void ad.then(() => this.startRun(skyId, false, stake, seed));
      return;
    }
    this.startRun(skyId, false, stake, seed);
  }

  /** Второй шанс после поражения — за билет, ролик или legacy-атлас. */
  async revive(): Promise<boolean> {
    const run = this.run;
    if (!run || !canRevive(run)) return false;
    const claim = await this.app.money.claimRewardedOrTicket('revive', { freeWithLegacy: true });
    if (!claim.ok) return false;
    if (!canRevive(run)) {
      if (claim.via === 'ticket') this.app.money.refundTicket();
      return false;
    }
    apply(run, { c: 'revive' });
    // Поражение уже записали в профиль — забег продолжается, запись отменяем
    this.progress({ e: 'revived' });
    this.save();
    this.route();
    return true;
  }

  /** Удвоить награду ночи — за билет или ролик. */
  async doubleReward(): Promise<boolean> {
    const run = this.run;
    if (!run || !canDoubleReward(run)) return false;
    const claim = await this.app.money.claimRewardedOrTicket('double_reward');
    if (!claim.ok) return false;
    if (!canDoubleReward(run)) {
      if (claim.via === 'ticket') this.app.money.refundTicket();
      return false;
    }
    apply(run, { c: 'doubleReward' });
    this.save();
    return true;
  }

  /** Бесплатный переброс Обсерватории за билет или ролик (MN.2, 1/главу). */
  async freeReroll(): Promise<boolean> {
    const run = this.run;
    if (!run || !canFreeReroll(run)) return false;
    const claim = await this.app.money.claimRewardedOrTicket('shop_reroll');
    if (!claim.ok) return false;
    if (!canFreeReroll(run)) {
      if (claim.via === 'ticket') this.app.money.refundTicket();
      return false;
    }
    apply(run, { c: 'freeReroll' });
    this.save();
    return true;
  }

  /** Переброс Дара ночи за билет или ролик (MN.2, 1/главу). */
  async rerollGift(): Promise<boolean> {
    const run = this.run;
    if (!run || !canRerollGift(run)) return false;
    const claim = await this.app.money.claimRewardedOrTicket('gift_reroll');
    if (!claim.ok) return false;
    if (!canRerollGift(run)) {
      if (claim.via === 'ticket') this.app.money.refundTicket();
      return false;
    }
    apply(run, { c: 'rerollGift' });
    this.save();
    return true;
  }

  /** +1 сжигание в ночи при 0 сжиганий за билет или ролик (MN.2, 1/главу). */
  async extraBurn(): Promise<GameEvent[] | null> {
    const run = this.run;
    if (!run || !canExtraBurn(run)) return null;
    const claim = await this.app.money.claimRewardedOrTicket('bonus_burn');
    if (!claim.ok) return null;
    if (!canExtraBurn(run)) {
      if (claim.via === 'ticket') this.app.money.refundTicket();
      return null;
    }
    const events = apply(run, { c: 'extraBurn' });
    this.save();
    return events;
  }

  private announceUnlocks(ids: string[]): void {
    for (const id of ids) {
      window.setTimeout(() => toast(t('over.unlocked', { name: named('sky', id).name })), 600);
    }
  }

  // ─── Сохранения ─────────────────────────────────────────────────────────

  save(): void {
    const run = this.run;
    if (!run || run.phase === 'gameOver' || run.tutorial) return;
    storage.set(KEYS.run, serializeRun(run));
    this.scheduleCloudSave();
  }

  /** Профиль на устройство и в облако площадки (`immediate` — без дебаунса для Билетов, SP.3). */
  persistProfile(immediate = false): void {
    saveProfile(this.app.profile);
    if (immediate) this.flushCloudSave();
    else this.scheduleCloudSave();
  }

  /** Облачное сохранение площадки — не чаще раза в пару секунд. */
  scheduleCloudSave(): void {
    window.clearTimeout(this.cloudTimer);
    this.cloudTimer = window.setTimeout(() => this.flushCloudSave(), 2000);
  }

  /** Отправить в облако сразу (вкладку сворачивают — таймер может не дожить). */
  private flushCloudSave(): void {
    window.clearTimeout(this.cloudTimer);
    const data: Record<string, string> = {};
    for (const key of [KEYS.run, KEYS.profile, KEYS.settings]) {
      const value = storage.get(key);
      if (value) data[key] = value;
    }
    void this.app.platform.cloudSave(data);
  }

  resetProgress(): void {
    storage.remove(KEYS.run);
    storage.remove(KEYS.profile);
    forgetClientId();
    window.clearTimeout(this.cloudTimer);
    void this.app.platform.cloudSave({});
    this.run = null;
    this.app.profile = loadProfile();
    void this.app.router.goMenu();
  }

  // ─── Обучение ───────────────────────────────────────────────────────────

  /** Откуда начато обучение: из первого запуска (`auto`) после него сразу ночь, а не меню. */
  private tutorialSource: 'auto' | 'offer' | 'menu' | 'retry' = 'menu';

  /** Учебный забег не трогает сохранённый настоящий: тот вернётся после обучения. */
  startTutorial(source: 'auto' | 'offer' | 'menu' | 'retry' = 'menu'): void {
    track('tutorial_start', { source });
    this.tutorialSource = source;
    // Обучение ведёт сам режиссёр — плашки первых забегов ему мешают
    clearCoach();
    this.tutorial?.stop();
    document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
    this.run = newTutorialRun();
    this.tutorial = new TutorialDirector(this.app, this.shortTutorial);
    this.tutorial.start();
    this.doBeginNight();
  }

  private endTutorial(): void {
    this.tutorial?.stop();
    this.tutorial = null;
    this.app.profile.tutorialDone = true;
    this.persistProfile();
    this.run = deserializeRun(storage.get(KEYS.run));
  }

  skipTutorial(): void {
    const at = this.tutorial?.progress ?? { step: '', index: 0 };
    track('tutorial_skip', at);
    // Пройденное до «Пропустить» не пропадает: плашки о том же не повторяются, золото ждёт
    // первого забега — раньше пропуск в Обсерватории сжигал заработанное (CQ.2)
    this.rememberTaught();
    this.keepTutorialGold();
    this.endTutorial();
    if (this.shortTutorial) this.startFirstNight();
    else void this.app.router.goMenu();
  }

  /** Подсказки первых забегов о том, что обучение уже показало, больше не появляются. */
  private rememberTaught(): void {
    const { profile } = this.app;
    for (const step of this.tutorial?.taught ?? []) if (!profile.tutorial.includes(step)) profile.tutorial.push(step);
  }

  /**
   * Золото обучения (с несобранной наградой) ждёт первого настоящего забега;
   * Знамения игрок заработает там сам.
   */
  private keepTutorialGold(): void {
    const { profile } = this.app;
    const tut = this.run;
    if (tut?.tutorial && profile.runs === 0) {
      profile.tutorialGift = { gold: Math.min(GIFT_GOLD_CAP, tut.gold + (tut.reward?.total ?? 0)) };
    }
  }

  /** Обучение пройдено: поздравление и старт настоящего забега. */
  finishTutorial(): void {
    // Последний шаг (короткого или полного обучения) выполнен — отметка до «пройдено» (SA.4)
    this.tutorial?.markDone();
    track('tutorial_complete', {});
    // Короткое обучение не показало Обсерваторию: её подсказки первых забегов остаются
    if (this.shortTutorial) this.rememberTaught();
    else this.app.profile.tutorialFinished = true;
    this.keepTutorialGold();
    if (this.run) this.progress({ e: 'tutorialComplete' }, this.run, false);
    this.endTutorial();
    // Окно награды учебной ночи ещё открыто: под «Обучение пройдено» его кнопка «Забрать»
    // оставалась нажимаемой и вела в уже несуществующий забег (js_error 14.10.2026)
    document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
    this.app.svc.audio.win();
    void import('@/ui/screens/tutorial-done').then(({ showTutorialDone }) => showTutorialDone(this.app, this.shortTutorial));
  }
}

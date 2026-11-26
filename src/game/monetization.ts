import { setCardBack } from '@/art/card';
import { SKY_THEMES, crossEffect, isFreeCosmetic, skyTheme } from '@/art/cosmetics';
import { track } from '@/analytics';
import { grantTickets, spendTicket } from '@/meta/profile';
import type { AdOutcome, Platform, PurchaseResult } from '@/platform';
import { Entitlements } from '@/store/entitlements';
import { isPermanent, PRODUCT_BY_ID } from '@/store/catalog';
import { DEFAULT_AD_CONFIG, sanitizeAdConfig, shouldShowInterstitial, type AdConfig, type InterstitialContext, type PacingState } from './ad-pacing';
import type { App } from './app';

export type RewardedMode = 'adFree' | 'ticket' | 'ad' | 'none';
export type RewardedClaim = { ok: true; via: 'adFree' | 'ticket' | 'ad' } | { ok: false };

/**
 * Деньги игры: покупки площадки, внешний вид за покупки/Звёздный путь и реклама.
 * Здесь же — тишина, пока идёт реклама или окно оплаты: требование порталов.
 */
export class Monetization {
  /** Купленное на этой площадке: атлас, внешний вид, no_ads. */
  readonly purchases = new Entitlements();
  /** Идёт реклама или окно оплаты — звук молчит. */
  adPlaying = false;
  /** Настройка частоты рекламы (может переопределяться Remote Config, MN.3). */
  adConfig: AdConfig = sanitizeAdConfig(DEFAULT_AD_CONFIG);
  /** Состояние pacing межстраничной рекламы в этой сессии. */
  private pacing: PacingState = { lastInterstitialAt: null, lastRewardedAt: null, shownThisSession: 0 };

  constructor(private readonly app: App) {
    // Покупка или возврат меняют, что можно носить
    this.purchases.onChange(() => this.applyCosmetics());
    this.platform.onPauseChange((paused) => {
      this.adPlaying = paused;
      this.syncMute();
    });
    document.addEventListener('visibilitychange', () => this.syncMute());
  }

  private get platform(): Platform {
    return this.app.platform;
  }

  /** Без фокуса и во время рекламы игра молчит. */
  syncMute(): void {
    this.app.svc.audio.setMuted(document.hidden || this.adPlaying);
  }

  /** Неблокирующая подгрузка Remote Config рекламы от площадки/SDK (MN.3). */
  async loadAdConfig(): Promise<void> {
    const raw = await this.platform.remoteAdConfig?.().catch(() => null);
    if (raw) this.adConfig = sanitizeAdConfig(raw);
  }

  /** Сверить купленное с площадкой (возвраты, покупки с другого устройства). */
  async refreshPurchases(): Promise<void> {
    const list = await this.platform.payments?.owned().catch(() => null);
    if (list) this.purchases.replace(list);
  }

  /** Купить товар каталога средствами площадки. */
  async purchase(productId: string): Promise<PurchaseResult | 'unavailable'> {
    const payments = this.platform.payments;
    if (!payments) {
      track('purchase_result', { product: productId, result: 'unavailable' });
      return 'unavailable';
    }
    track('purchase_start', { product: productId });
    this.adPlaying = true;
    this.syncMute();
    const result = await payments.buy(productId).catch((): PurchaseResult => 'failed');
    this.adPlaying = false;
    this.syncMute();
    track('purchase_result', { product: productId, result });
    if (result === 'paid') {
      const def = PRODUCT_BY_ID[productId];
      const already = this.purchases.paid(productId);
      if (isPermanent(productId)) this.purchases.add(productId);
      let changedProfile = false;
      if (def?.tickets && (!isPermanent(productId) || !already)) {
        grantTickets(this.app.profile, def.tickets);
        track('ticket_earn', { source: `iap:${productId}`, count: def.tickets, balance: this.tickets });
        changedProfile = true;
      }
      if (def?.passDays) {
        const base = Math.max(Date.now(), this.app.profile.starPassUntil ?? 0);
        this.app.profile.starPassUntil = base + def.passDays * 86_400_000;
        changedProfile = true;
      }
      if (changedProfile) this.app.runs.persistProfile(true);
    }
    return result;
  }

  /** Можно ли носить предмет внешнего вида: бесплатный, куплен или заработан в Звёздном пути. */
  canWear(slot: 'back' | 'sky' | 'cross', id: string): boolean {
    const key = `${slot}:${id}`;
    return isFreeCosmetic(slot, id) || this.purchases.has(key) || !!this.app.profile.earnedCosmetics?.includes(key);
  }

  /** Выбранные рубашка и небо — если куплены, иначе обычные. */
  applyCosmetics(): void {
    const { settings } = this.app;
    const back = this.canWear('back', settings.cardBack) ? settings.cardBack : 'classic';
    setCardBack(back);
    const sky = this.canWear('sky', settings.skyTheme) ? settings.skyTheme : 'night';
    this.app.svc.starfield.setTheme(sky, skyTheme(sky).palette, SKY_THEMES.findIndex((t) => t.id === sky));
    const cross = this.canWear('cross', settings.crossEffect) ? settings.crossEffect : 'classic';
    this.app.svc.world.res.crossEffect = crossEffect(cross);
  }

  /** Купленный no_ads (или старый atlas) убирает межстраничную рекламу. */
  get adFree(): boolean {
    return this.purchases.paid('no_ads') || this.purchases.paid('atlas');
  }

  /** Прежние покупатели старого `atlas` сохраняют бесплатный «Второй шанс» без ролика. */
  get legacyFreeRevive(): boolean {
    return this.purchases.paid('legacy_free_revive') || this.purchases.paid('atlas');
  }

  /** Количество доступных Билетов без рекламы. */
  get tickets(): number {
    return this.app.profile.adSkipTickets ?? 0;
  }

  /** Реклама за награду с учётом в аналитике: награда — только за досмотренный ролик. */
  async rewarded(placement: string): Promise<boolean> {
    track('ad_request', { kind: 'rewarded', placement });
    const outcome = await this.platform.showRewarded().catch((): AdOutcome => ({ result: 'error' }));
    track('ad_result', { kind: 'rewarded', placement, ...outcome });
    if (outcome.result === 'rewarded') {
      this.pacing.lastRewardedAt = Date.now();
      return true;
    }
    return false;
  }

  /**
   * Единый способ получить rewarded-награду (MN.3):
   * 1) legacy-льгота (если `freeWithLegacy` и есть старый `atlas`);
   * 2) 1 Билет без рекламы (мгновенно, с немедленным `flushCloudSave`);
   * 3) просмотр rewarded-ролика.
   */
  async claimRewardedOrTicket(placement: string, opts: { freeWithLegacy?: boolean; preferTicket?: boolean } = {}): Promise<RewardedClaim> {
    if (opts.freeWithLegacy && this.legacyFreeRevive) {
      return { ok: true, via: 'adFree' };
    }
    if ((opts.preferTicket ?? true) && spendTicket(this.app.profile)) {
      this.app.runs.persistProfile(true);
      track('ticket_spend', { placement, balance: this.tickets });
      return { ok: true, via: 'ticket' };
    }
    if (!this.rewardedOffer) return { ok: false };
    const ok = await this.rewarded(placement);
    return ok ? { ok: true, via: 'ad' } : { ok: false };
  }

  /** Вернуть списанный билет, если команда ядра после `await` оказалась недоступна. */
  refundTicket(): void {
    grantTickets(this.app.profile, 1);
    this.app.runs.persistProfile(true);
  }

  /**
   * Есть ли ролик за награду: без него кнопку не показываем (просьба Пикабу). Площадку
   * спрашиваем в начале ночи, к экрану награды ответ уже есть и окно не перестраивается.
   */
  rewardedReady = true;

  refreshRewarded(): void {
    if (!this.platform.rewardedAvailable || !this.platform.canShowRewarded) return;
    void this.platform.canShowRewarded().catch(() => false).then((ok) => (this.rewardedReady = ok));
  }

  /** Кнопку «за рекламу» показываем, только если ролик есть. */
  get rewardedOffer(): boolean {
    return this.platform.rewardedAvailable && this.rewardedReady;
  }

  /** Режим кнопки rewarded для UI: различает иконку билета, ролика или бесплатный legacy. */
  rewardedMode(freeWithLegacy = false): RewardedMode {
    if (freeWithLegacy && this.legacyFreeRevive) return 'adFree';
    if (this.tickets > 0) return 'ticket';
    if (this.rewardedOffer) return 'ad';
    return 'none';
  }

  /** Доступно ли получение rewarded-награды (билетом или роликом). */
  get canClaimRewarded(): boolean {
    return this.tickets > 0 || this.rewardedOffer;
  }

  /**
   * Межстраничная реклама в естественной паузе (`between_antes`, `between_nights`, `game_over`)
   * по адаптивному `AdConfig` (MN.3). `null` — показывать нечего.
   */
  maybeInterstitial(ctx: InterstitialContext): Promise<void> | null {
    if (this.adFree || !this.platform.interstitialAvailable) return null;
    const now = Date.now();
    if (!shouldShowInterstitial(now, ctx, this.pacing, this.adConfig)) return null;
    track('ad_request', { kind: 'interstitial', placement: ctx.placement });
    this.pacing.lastInterstitialAt = now;
    this.pacing.shownThisSession += 1;
    return this.platform.showInterstitial()
      .catch((): AdOutcome => ({ result: 'error' }))
      .then((outcome) => track('ad_result', { kind: 'interstitial', placement: ctx.placement, ...outcome }));
  }

  /** Обёртка обратной совместимости для перехода между главами. */
  interstitialBetweenAntes(ante: number): Promise<void> | null {
    return this.maybeInterstitial({
      placement: 'between_antes',
      ante,
      nightsWon: this.app.run?.stats.nightsWon ?? 3,
      isNewcomer: this.app.profile.runs === 0,
      tutorial: this.app.run?.tutorial,
    });
  }
}

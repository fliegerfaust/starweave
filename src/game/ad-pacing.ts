/**
 * Адаптивный pacing межстраничной рекламы (MN.3): естественные паузы (`leaveShop`, `game_over`),
 * cooldown 165 с с полным сбросом после любого досмотренного rewarded, защита обучения и первых
 * 2 ночей новичка, кап 6 показов за сессию, баннеры запрещены. Параметры переопределяются
 * через Remote Config (`Platform.remoteAdConfig`).
 */

export type InterstitialPlacement = 'between_antes' | 'between_nights' | 'game_over';

export interface AdConfig {
  interstitialCooldownMs: number;
  postRewardedGraceMs: number;
  resetOnRewarded: boolean;
  /** С какой завершённой ночи забега возможен interstitial (1-я и 2-я ночи чистые). */
  firstInterstitialNight: number;
  /** Первые N ночей новичка (runs === 0) всегда без interstitial. */
  newcomerFreeNights: number;
  /** Минимум пройденных ночей для показа interstitial на рестарте после поражения. */
  minNightsForGameOverAd: number;
  maxInterstitialsPerSession: number;
  placements: Record<InterstitialPlacement, boolean>;
}

export interface PacingState {
  lastInterstitialAt: number | null;
  lastRewardedAt: number | null;
  shownThisSession: number;
}

export interface InterstitialContext {
  placement: InterstitialPlacement;
  ante: number;
  nightsWon: number;
  isNewcomer: boolean;
  tutorial?: boolean;
}

export const DEFAULT_AD_CONFIG: AdConfig = {
  interstitialCooldownMs: 165_000,
  postRewardedGraceMs: 165_000,
  resetOnRewarded: true,
  firstInterstitialNight: 2,
  newcomerFreeNights: 2,
  minNightsForGameOverAd: 2,
  maxInterstitialsPerSession: 6,
  placements: {
    between_antes: true,
    between_nights: true,
    game_over: true,
  },
};

/** Обратная совместимость для импортов/документации. */
export const AD_GAP_MS = DEFAULT_AD_CONFIG.interstitialCooldownMs;
export const FIRST_AD_ANTE = 2;

const clampNum = (v: unknown, min: number, max: number, def: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : def;

/** Безопасная очистка Remote Config: опечатка на сервере не вызовет спам рекламой. */
export function sanitizeAdConfig(raw?: Partial<AdConfig> | null): AdConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_AD_CONFIG, placements: { ...DEFAULT_AD_CONFIG.placements } };
  const p = raw.placements;
  return {
    interstitialCooldownMs: clampNum(raw.interstitialCooldownMs, 45_000, 600_000, DEFAULT_AD_CONFIG.interstitialCooldownMs),
    postRewardedGraceMs: clampNum(raw.postRewardedGraceMs, 45_000, 600_000, DEFAULT_AD_CONFIG.postRewardedGraceMs),
    resetOnRewarded: typeof raw.resetOnRewarded === 'boolean' ? raw.resetOnRewarded : DEFAULT_AD_CONFIG.resetOnRewarded,
    firstInterstitialNight: Math.floor(clampNum(raw.firstInterstitialNight, 1, 9, DEFAULT_AD_CONFIG.firstInterstitialNight)),
    newcomerFreeNights: Math.floor(clampNum(raw.newcomerFreeNights, 1, 9, DEFAULT_AD_CONFIG.newcomerFreeNights)),
    minNightsForGameOverAd: Math.floor(clampNum(raw.minNightsForGameOverAd, 1, 9, DEFAULT_AD_CONFIG.minNightsForGameOverAd)),
    maxInterstitialsPerSession: Math.floor(clampNum(raw.maxInterstitialsPerSession, 1, 20, DEFAULT_AD_CONFIG.maxInterstitialsPerSession)),
    placements: {
      between_antes: typeof p?.between_antes === 'boolean' ? p.between_antes : DEFAULT_AD_CONFIG.placements.between_antes,
      between_nights: typeof p?.between_nights === 'boolean' ? p.between_nights : DEFAULT_AD_CONFIG.placements.between_nights,
      game_over: typeof p?.game_over === 'boolean' ? p.game_over : DEFAULT_AD_CONFIG.placements.game_over,
    },
  };
}

export function shouldShowInterstitial(
  now: number,
  ctx: InterstitialContext,
  state: PacingState,
  config: AdConfig = DEFAULT_AD_CONFIG,
): boolean {
  if (ctx.tutorial) return false;
  if (!config.placements[ctx.placement]) return false;
  if (state.shownThisSession >= config.maxInterstitialsPerSession) return false;
  if (ctx.isNewcomer && ctx.nightsWon < config.newcomerFreeNights) return false;
  if (ctx.placement === 'game_over') {
    if (ctx.nightsWon < config.minNightsForGameOverAd) return false;
  } else if (ctx.nightsWon < config.firstInterstitialNight && ctx.ante < FIRST_AD_ANTE) {
    return false;
  }
  if (state.lastInterstitialAt !== null && now - state.lastInterstitialAt < config.interstitialCooldownMs) {
    return false;
  }
  if (config.resetOnRewarded && state.lastRewardedAt !== null && now - state.lastRewardedAt < config.postRewardedGraceMs) {
    return false;
  }
  return true;
}

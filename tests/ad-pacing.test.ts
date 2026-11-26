import { describe, expect, it } from 'vitest';
import { DEFAULT_AD_CONFIG, sanitizeAdConfig, shouldShowInterstitial, type PacingState } from '../src/game/ad-pacing';

const fresh = (): PacingState => ({ lastInterstitialAt: null, lastRewardedAt: null, shownThisSession: 0 });

describe('адаптивный AdConfig (MN.3)', () => {
  it('обучение и первые 2 ночи новичка защищены от interstitial', () => {
    expect(shouldShowInterstitial(0, { placement: 'between_nights', ante: 1, nightsWon: 1, isNewcomer: true }, fresh())).toBe(false);
    expect(shouldShowInterstitial(0, { placement: 'between_nights', ante: 1, nightsWon: 2, isNewcomer: true }, fresh())).toBe(true);
    expect(shouldShowInterstitial(0, { placement: 'between_antes', ante: 3, nightsWon: 8, isNewcomer: false, tutorial: true }, fresh())).toBe(false);
  });

  it('game_over только при >=2 пройденных ночах и уважает cooldown 165 с', () => {
    expect(shouldShowInterstitial(0, { placement: 'game_over', ante: 1, nightsWon: 1, isNewcomer: false }, fresh())).toBe(false);
    expect(shouldShowInterstitial(0, { placement: 'game_over', ante: 1, nightsWon: 2, isNewcomer: false }, fresh())).toBe(true);
    const t = 1_000_000;
    const gap = DEFAULT_AD_CONFIG.interstitialCooldownMs;
    expect(gap).toBe(165_000);
    expect(shouldShowInterstitial(t + gap - 1, { placement: 'between_antes', ante: 3, nightsWon: 6, isNewcomer: false }, { lastInterstitialAt: t, lastRewardedAt: null, shownThisSession: 1 })).toBe(false);
    expect(shouldShowInterstitial(t + gap, { placement: 'between_antes', ante: 3, nightsWon: 6, isNewcomer: false }, { lastInterstitialAt: t, lastRewardedAt: null, shownThisSession: 1 })).toBe(true);
  });

  it('после досмотренного rewarded таймер сбрасывается и уважается кап 6 за сессию', () => {
    const t = 2_000_000;
    expect(shouldShowInterstitial(t + 60_000, { placement: 'between_nights', ante: 3, nightsWon: 6, isNewcomer: false }, { lastInterstitialAt: null, lastRewardedAt: t, shownThisSession: 0 })).toBe(false);
    expect(shouldShowInterstitial(t + 200_000, { placement: 'between_nights', ante: 3, nightsWon: 6, isNewcomer: false }, { lastInterstitialAt: null, lastRewardedAt: null, shownThisSession: 6 })).toBe(false);
  });

  it('sanitizeAdConfig зажимает опасные значения Remote Config', () => {
    const safe = sanitizeAdConfig({ interstitialCooldownMs: 1000, maxInterstitialsPerSession: 999, placements: { between_antes: true, between_nights: false, game_over: false } });
    expect(safe.interstitialCooldownMs).toBe(45_000);
    expect(safe.maxInterstitialsPerSession).toBe(20);
    expect(safe.placements.between_nights).toBe(false);
  });
});

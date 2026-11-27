import type { Platform } from './types';
import { WebPlatform } from './web';

export type { AdOutcome, AdResult, Payments, Platform, PurchaseResult } from './types';
export { FEATURES, resolveFeatures, type Feature, type Features } from './features';

/** Активен ли ревью-режим монетизации (ревью-APK для издателя или `?review=1` в DEV). */
export function isReviewMode(): boolean {
  return (
    import.meta.env.VITE_REVIEW_MONETIZATION === '1' ||
    (import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).get('review') === '1')
  );
}

/**
 * Яндекс, Пикабу и Android выбираются при сборке (`VITE_PLATFORM=yandex|pikabu|android`): у них свои сборки.
 * Telegram — по параметрам запуска: Mini App открывает тот же сайт, что и браузер.
 */
export async function createPlatform(): Promise<Platform> {
  const reviewMode = isReviewMode();
  const finish = async (p: Platform): Promise<Platform> => {
    if (!reviewMode) return p;
    const { wrapReviewMonetization } = await import('./review-monetization');
    return wrapReviewMonetization(p);
  };
  if (import.meta.env.VITE_PLATFORM === 'yandex') {
    const { YandexPlatform } = await import('./yandex');
    return finish(new YandexPlatform());
  }
  if (import.meta.env.VITE_PLATFORM === 'pikabu') {
    const { PikabuPlatform } = await import('./pikabu');
    return finish(new PikabuPlatform());
  }
  if (import.meta.env.VITE_PLATFORM === 'android') {
    const { AndroidPlatform } = await import('./android');
    return finish(new AndroidPlatform());
  }
  const { isTelegramLaunch } = await import('./telegram');
  if (isTelegramLaunch()) {
    const { TelegramPlatform } = await import('./telegram');
    return finish(new TelegramPlatform());
  }
  return finish(new WebPlatform());
}

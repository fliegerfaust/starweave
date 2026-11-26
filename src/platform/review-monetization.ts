import { DEFAULT_AD_CONFIG, type AdConfig } from '@/game/ad-pacing';
import { getLang } from '@/i18n';
import { isPermanent, PRODUCTS } from '@/store/catalog';
import { h } from '@/ui/dom';
import type { AdOutcome, Payments, Platform, PurchaseResult } from './types';

/**
 * Демо-обёртка монетизации для ревью-APK издателя (`VITE_REVIEW_MONETIZATION=1`)
 * и локального теста в браузере (`?review=1` в DEV).
 *
 * Показывает честные CSP-безопасные оверлеи без внешних SDK:
 * - Rewarded (3 с таймер + кнопки «Получить награду» и «Закрыть без награды»);
 * - Interstitial (2 с таймер + кнопка «Закрыть»);
 * - IAP-диалог с демо-ценами USD и 3 исходами («Оплатить (тест)», «Отменить», «Ошибка»).
 * Постоянные покупки сохраняются в localStorage (`starweave.review.owned.v1`).
 *
 * В обычных прод-сборках модуль не импортируется и вырезается tree-shaking'ом.
 */

const OWNED_KEY = 'starweave.review.owned.v1';

const REVIEW_PRICES: Record<string, string> = {
  starter_pack: '$1.99',
  no_ads: '$2.99',
  atlas_content: '$2.99',
  star_pass: '$4.99',
  tickets_10: '$0.99',
  tickets_30: '$2.49',
  tickets_100: '$6.99',
  set_aurora: '$1.99',
  set_ember: '$1.99',
  set_eclipse: '$1.99',
  back_comet: '$0.99',
  supporter: '$7.99',
  tip_small: '$0.99',
  tip_medium: '$2.99',
  tip_large: '$4.99',
  atlas: '$4.99',
};

function readOwned(): string[] {
  try {
    const raw = localStorage.getItem(OWNED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && isPermanent(x)) : [];
  } catch {
    return [];
  }
}

function saveOwned(list: string[]): void {
  try {
    localStorage.setItem(OWNED_KEY, JSON.stringify([...new Set(list)]));
  } catch {
    /* приватный режим */
  }
}

function ru(): boolean {
  return getLang() === 'ru';
}

interface ActiveOverlay {
  cancel(): void;
}

class ReviewPayments implements Payments {
  constructor(
    private readonly pause: (paused: boolean) => void,
    private readonly setOverlay: (ov: ActiveOverlay | null) => void,
  ) {}

  async prices(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const p of PRODUCTS) {
      if (p.retired) continue;
      out[p.id] = REVIEW_PRICES[p.id] ?? '$1.99';
    }
    return out;
  }

  async owned(): Promise<string[] | null> {
    return readOwned();
  }

  buy(productId: string): Promise<PurchaseResult> {
    const price = REVIEW_PRICES[productId] ?? '$1.99';
    const isRu = ru();
    return new Promise((resolve) => {
      let settled = false;
      this.pause(true);
      const finish = (res: PurchaseResult) => {
        if (settled) return;
        settled = true;
        if (res === 'paid' && isPermanent(productId)) {
          saveOwned([...readOwned(), productId]);
        }
        el.remove();
        this.setOverlay(null);
        this.pause(false);
        resolve(res);
      };

      const payBtn = h('button.btn.primary', { type: 'button', onclick: () => finish('paid') }, isRu ? `Оплатить · ${price} (тест)` : `Pay · ${price} (test)`);
      const cancelBtn = h('button.btn.secondary', { type: 'button', onclick: () => finish('cancelled') }, isRu ? 'Отменить' : 'Cancel');
      const failBtn = h('button.btn.ghost', { type: 'button', onclick: () => finish('failed') }, isRu ? 'Имитировать ошибку' : 'Simulate error');

      const card = h('div.rv-card', { attrs: { role: 'dialog', 'aria-modal': 'true' } }, [
        h('div.rv-tag', null, isRu ? 'РЕВЬЮ-РЕЖИМ · ТЕСТОВАЯ ПОКУПКА' : 'REVIEW MODE · TEST PURCHASE'),
        h('h3.rv-title', null, productId),
        h('p.rv-sub', null, isRu
          ? `Демо-оплата без реального списания (${price}). Выбери исход для проверки сценария:`
          : `Demo checkout without real billing (${price}). Pick an outcome to test:`),
        h('div.rv-acts', null, [payBtn, cancelBtn, failBtn]),
      ]);
      const el = h('div.rv-overlay', null, card);
      document.body.append(el);
      this.setOverlay({ cancel: () => finish('cancelled') });
    });
  }
}

function showDemoAd(
  kind: 'rewarded' | 'interstitial',
  seconds: number,
  pause: (paused: boolean) => void,
  setOverlay: (ov: ActiveOverlay | null) => void,
): Promise<AdOutcome> {
  const isRu = ru();
  return new Promise((resolve) => {
    let settled = false;
    let left = seconds;
    pause(true);

    const finish = (outcome: AdOutcome) => {
      if (settled) return;
      settled = true;
      window.clearInterval(timer);
      el.remove();
      setOverlay(null);
      pause(false);
      resolve(outcome);
    };

    const countdown = h('b.rv-count', null, `${left}s`);
    const barFill = h('i', { style: { width: '0%' } });
    const doneBtn = h(
      'button.btn.primary',
      {
        type: 'button',
        onclick: () => finish({ result: kind === 'rewarded' ? 'rewarded' : 'shown' }),
      },
      kind === 'rewarded'
        ? (isRu ? `Получить награду (${left} с)` : `Claim reward (${left}s)`)
        : (isRu ? `Закрыть (${left} с)` : `Close (${left}s)`),
    );
    doneBtn.disabled = true;

    const skipBtn = kind === 'rewarded'
      ? h('button.btn.ghost', { type: 'button', onclick: () => finish({ result: 'closed' }) }, isRu ? 'Закрыть без награды' : 'Close without reward')
      : null;

    const card = h('div.rv-card', { attrs: { role: 'dialog', 'aria-modal': 'true' } }, [
      h('div.rv-tag', null, kind === 'rewarded'
        ? (isRu ? 'РЕВЬЮ-РЕЖИМ · REWARDED-РОЛИК' : 'REVIEW MODE · REWARDED AD')
        : (isRu ? 'РЕВЬЮ-РЕЖИМ · МЕЖСТРАНИЧНАЯ РЕКЛАМА' : 'REVIEW MODE · INTERSTITIAL AD')),
      h('h3.rv-title', null, kind === 'rewarded'
        ? (isRu ? 'Демо-реклама за награду' : 'Demo Rewarded Video')
        : (isRu ? 'Демо межстраничной рекламы' : 'Demo Interstitial Ad')),
      h('p.rv-sub', null, [
        isRu ? 'Звук и игра на паузе. Осталось: ' : 'Audio and game paused. Remaining: ',
        countdown,
      ]),
      h('div.rv-bar', null, barFill),
      h('div.rv-acts', null, [doneBtn, skipBtn]),
    ]);
    const el = h('div.rv-overlay', null, card);
    document.body.append(el);
    setOverlay({ cancel: () => finish(kind === 'rewarded' ? { result: 'closed' } : { result: 'shown' }) });

    const started = performance.now();
    const totalMs = seconds * 1000;
    const timer = window.setInterval(() => {
      const elapsed = performance.now() - started;
      const pct = Math.min(100, Math.round((elapsed / totalMs) * 100));
      barFill.style.width = `${pct}%`;
      const rem = Math.max(0, Math.ceil((totalMs - elapsed) / 1000));
      if (rem !== left) {
        left = rem;
        countdown.textContent = `${left}s`;
        if (left > 0) {
          doneBtn.textContent = kind === 'rewarded'
            ? (isRu ? `Получить награду (${left} с)` : `Claim reward (${left}s)`)
            : (isRu ? `Закрыть (${left} с)` : `Close (${left}s)`);
        }
      }
      if (elapsed >= totalMs) {
        window.clearInterval(timer);
        doneBtn.disabled = false;
        doneBtn.textContent = kind === 'rewarded'
          ? (isRu ? 'Получить награду' : 'Claim reward')
          : (isRu ? 'Продолжить игру' : 'Continue game');
      }
    }, 100);
  });
}

/**
 * Оборачивает любую `Platform` в ревью-декоратор: включает Rewarded, Interstitial и ReviewPayments
 * с честной паузой/глушением звука и перехватом кнопки «Назад».
 */
export function wrapReviewMonetization(base: Platform): Platform {
  const pauseListeners: ((paused: boolean) => void)[] = [];
  let activeOverlay: ActiveOverlay | null = null;
  const emitPause = (paused: boolean) => {
    for (const fn of pauseListeners) fn(paused);
  };
  const setOverlay = (ov: ActiveOverlay | null) => {
    activeOverlay = ov;
  };
  const payments = new ReviewPayments(emitPause, setOverlay);

  const wrapped: Platform = {
    get id() {
      return base.id;
    },
    get rewardedAvailable() {
      return true;
    },
    get interstitialAvailable() {
      return true;
    },
    get payments() {
      return payments;
    },
    get features() {
      return base.features;
    },
    get challenges() {
      return base.challenges;
    },
    get cloudFirst() {
      return base.cloudFirst;
    },
    get fixedFx() {
      return base.fixedFx;
    },
    get booting() {
      return base.booting;
    },
    init: () => base.init(),
    ready: (returning = false) => base.ready(returning),
    gameplayStart: () => base.gameplayStart(),
    gameplayStop: () => base.gameplayStop(),
    showInterstitial: () => showDemoAd('interstitial', 2, emitPause, setOverlay),
    showRewarded: () => showDemoAd('rewarded', 3, emitPause, setOverlay),
    canShowRewarded: () => Promise.resolve(true),
    remoteAdConfig: async (): Promise<Partial<AdConfig> | null> => ({ ...DEFAULT_AD_CONFIG }),
    language: () => base.language(),
    cloudLoad: () => base.cloudLoad(),
    cloudSave: (data) => base.cloudSave(data),
    onPauseChange: (fn) => {
      pauseListeners.push(fn);
      base.onPauseChange(fn);
    },
    onWarm: base.onWarm ? (ready) => base.onWarm!(ready) : undefined,
    onBack: base.onBack
      ? (fn) => base.onBack!(() => {
          if (activeOverlay) activeOverlay.cancel();
          else fn();
        })
      : undefined,
    exit: base.exit ? () => base.exit!() : undefined,
    startParam: base.startParam ? () => base.startParam!() : undefined,
    share: base.share ? (text, startParam) => base.share!(text, startParam) : undefined,
  };
  return wrapped;
}

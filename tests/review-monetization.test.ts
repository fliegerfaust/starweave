import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Platform } from '../src/platform/types';
import { wrapReviewMonetization } from '../src/platform/review-monetization';

class FakeEl {
  children: FakeEl[] = [];
  attrs: Record<string, string> = {};
  style: Record<string, string> = {};
  textContent = '';
  disabled = false;
  className = '';
  type = '';
  onclick: (() => void) | null = null;
  parent: FakeEl | null = null;
  constructor(readonly tag: string) {}
  append(...nodes: (FakeEl | string | null | undefined)[]) {
    for (const n of nodes) {
      if (n instanceof FakeEl) {
        n.parent = this;
        this.children.push(n);
      } else if (typeof n === 'string') {
        this.textContent += n;
      }
    }
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
  }
  addEventListener(ev: string, fn: () => void) {
    if (ev === 'click') this.onclick = fn;
  }
  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  findAll(pred: (el: FakeEl) => boolean): FakeEl[] {
    const out: FakeEl[] = [];
    if (pred(this)) out.push(this);
    for (const c of this.children) out.push(...c.findAll(pred));
    return out;
  }
}

const mem = new Map<string, string>();
let body: FakeEl;

beforeEach(() => {
  mem.clear();
  body = new FakeEl('body');
  vi.stubGlobal('Node', FakeEl);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  });
  vi.stubGlobal('document', {
    body,
    createElement: (tag: string) => new FakeEl(tag),
    createTextNode: (text: string) => text,
  });
  vi.stubGlobal('window', {
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
  });
});

function basePlatform(): { platform: Platform; triggerBack: () => void } {
  let backHandler: (() => void) | null = null;
  const platform: Platform = {
    id: 'android',
    rewardedAvailable: false,
    interstitialAvailable: false,
    payments: null,
    features: ['quickStart', 'music', 'cosmicFx'],
    init: async () => undefined,
    ready: () => undefined,
    gameplayStart: () => undefined,
    gameplayStop: () => undefined,
    showInterstitial: async () => ({ result: 'nofill' }),
    showRewarded: async () => ({ result: 'nofill' }),
    language: () => null,
    cloudLoad: async () => null,
    cloudSave: async () => undefined,
    onPauseChange: () => undefined,
    onBack: (fn) => {
      backHandler = fn;
    },
  };
  return { platform, triggerBack: () => backHandler?.() };
}

describe('ревью-декоратор монетизации (RV.1)', () => {
  it('включает рекламу, цены и сохраняет постоянные покупки в localStorage', async () => {
    const { platform } = basePlatform();
    const wrapped = wrapReviewMonetization(platform);
    expect(wrapped.rewardedAvailable).toBe(true);
    expect(wrapped.interstitialAvailable).toBe(true);
    expect(await wrapped.canShowRewarded?.()).toBe(true);
    expect(wrapped.payments).not.toBeNull();

    const prices = await wrapped.payments!.prices();
    expect(prices.starter_pack).toBe('$1.99');
    expect(prices.star_pass).toBe('$4.99');
    expect(prices.tickets_10).toBe('$0.99');
    expect(prices.atlas).toBeUndefined(); // retired

    const pauses: boolean[] = [];
    wrapped.onPauseChange((p) => pauses.push(p));

    const buyPromise = wrapped.payments!.buy('starter_pack');
    expect(pauses).toEqual([true]);
    const payBtn = body.findAll((el) => el.tag === 'button' && el.className.includes('primary'))[0]!;
    payBtn.onclick!();
    expect(await buyPromise).toBe('paid');
    expect(pauses).toEqual([true, false]);
    expect(await wrapped.payments!.owned()).toEqual(['starter_pack']);
  });

  it('перехватывает аппаратную кнопку Назад при открытом демо-оверлее', async () => {
    const { platform, triggerBack } = basePlatform();
    const wrapped = wrapReviewMonetization(platform);
    let appBackCalled = 0;
    wrapped.onBack!(() => appBackCalled++);

    const buyPromise = wrapped.payments!.buy('tickets_10');
    triggerBack();
    expect(await buyPromise).toBe('cancelled');
    expect(appBackCalled).toBe(0);

    // После закрытия оверлея «Назад» снова уходит в игру
    triggerBack();
    expect(appBackCalled).toBe(1);
  });

  it('rewarded можно закрыть без награды и получить closed с паузой/снятием паузы', async () => {
    const { platform } = basePlatform();
    const wrapped = wrapReviewMonetization(platform);
    const pauses: boolean[] = [];
    wrapped.onPauseChange((p) => pauses.push(p));

    const adPromise = wrapped.showRewarded();
    expect(pauses).toEqual([true]);
    const closeBtn = body.findAll((el) => el.tag === 'button' && el.className.includes('ghost'))[0]!;
    closeBtn.onclick!();
    expect(await adPromise).toEqual({ result: 'closed' });
    expect(pauses).toEqual([true, false]);
  });
});

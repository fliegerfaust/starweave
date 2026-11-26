/*
 * Обновлённый 3-вкладочный Магазин «Разворот 4A» (MN.5):
 * 1) «Наборы» (Мастер-деталь): слева/сверху живая обложка выбранного набора фиксированной высоты,
 *    справа спокойный список строками (Стартовый набор, Звёздный пропуск, Звёздный атлас,
 *    Убрать рекламу, Набор мецената) и одна золотая кнопка покупки внизу.
 * 2) «Оформление» (Примерочная): живая сцена + 3 подкатегории (Рубашки | Небо | Вспышки)
 *    с живой примеркой Вспышки Креста поверх неба (в .calm / reduced-motion — статичный узор).
 * 3) «Билеты»: крупный баланс Билетов без рекламы, 3 пачки (10 / 30 / 100) и тихая поддержка автора.
 */
import { cardBack, cardFace } from '@/art/card';
import { BACKS, CROSS_EFFECTS, SKY_THEMES, crossEffect, type SkyTheme } from '@/art/cosmetics';
import { DEFAULT_NEBULA } from '@/art/nebula';
import { skyMiniature } from '@/art/sky-miniature';
import type { Card } from '@/core/types';
import type { App, Screen } from '@/game/app';
import { dict, format, t } from '@/i18n';
import { hasStarPass } from '@/meta/star-path';
import { PRODUCT_BY_ID, productForCosmetic } from '@/store/catalog';
import { canvasImg, dpr, h } from '../dom';
import { icon } from '../icons';
import { PreviewStage } from '../preview-stage';
import { button, toast } from '../widgets';
import { confirmNewRun } from './common';

type Tab = 'atlas' | 'look' | 'support';
type LookCat = 'back' | 'sky' | 'cross';
type BundleId = 'starter_pack' | 'star_pass' | 'atlas_content' | 'no_ads' | 'supporter';

const TABS: Tab[] = ['atlas', 'look', 'support'];
const BUNDLES: BundleId[] = ['starter_pack', 'star_pass', 'atlas_content', 'no_ads', 'supporter'];
const TICKET_PACKS = ['tickets_10', 'tickets_30', 'tickets_100'] as const;

const ASTRO_CARDS: Pick<Card, 'suit' | 'rank' | 'glyph'>[] = [
  { suit: 'moon', rank: 4, glyph: 'echo' },
  { suit: 'sun', rank: 9, glyph: 'prism' },
  { suit: 'comet', rank: 6, glyph: 'blazing' },
];
const PATRON_CARDS: Pick<Card, 'suit' | 'rank' | 'glyph'>[] = [
  { suit: 'sun', rank: 8, glyph: 'gilded' },
  { suit: 'star', rank: 7, glyph: 'radiant' },
  { suit: 'sun', rank: 9, glyph: 'prism' },
];

const BUNDLE_ART: Record<BundleId, { sky: string; back: string; cards: Pick<Card, 'suit' | 'rank' | 'glyph'>[] }> = {
  starter_pack: { sky: 'sapphire', back: 'wayfarer', cards: ASTRO_CARDS },
  star_pass: { sky: 'supernova', back: 'eternalLight', cards: PATRON_CARDS },
  atlas_content: { sky: 'astrolabe', back: 'astrolabe', cards: ASTRO_CARDS },
  no_ads: { sky: 'night', back: 'classic', cards: ASTRO_CARDS },
  supporter: { sky: 'patron', back: 'patron', cards: PATRON_CARDS },
};

const SVG = 'http://www.w3.org/2000/svg';

/** Звезда Telegram — нарисованный знак цены вместо эмодзи. */
function tstar(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'tstar');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="m12 2.8 2.7 5.9 6.4.7-4.8 4.3 1.4 6.3L12 16.8l-5.7 3.2 1.4-6.3-4.8-4.3 6.4-.7Z"/>';
  return svg;
}

function priceNode(label: string): HTMLElement {
  const m = /^(\d+)\s*⭐$/.exec(label.trim());
  return h('span.atl-price', null, m ? [tstar(), m[1]!] : [label]);
}

const glintMasks = new Map<string, Promise<string>>();
function glintMask(back: string, art: HTMLCanvasElement): Promise<string> {
  const key = `${back}:${art.width}`;
  let url = glintMasks.get(key);
  if (!url) {
    url = new Promise<string>((resolve) => art.toBlob((b) => resolve(b ? URL.createObjectURL(b) : art.toDataURL())));
    glintMasks.set(key, url);
  }
  return url;
}

export class AtlasScreen implements Screen {
  private el!: HTMLElement;
  private prices: Record<string, string> | null = null;
  private busy = false;
  private off: (() => void) | null = null;
  private tab: Tab = 'atlas';
  private shown = new Set<Tab>();
  private shownTab: Tab | null = null;
  private selectedBundle: BundleId = 'starter_pack';
  private lookCat: LookCat = 'back';
  private tryBack: string;
  private trySky: string;
  private tryCross: string;
  private flarePulse = 0;
  private stages: Partial<Record<Tab, PreviewStage>> = {};
  private capRo: ResizeObserver | null = null;

  constructor(
    private readonly app: App,
    focus?: string,
  ) {
    if (focus === 'wardrobe') this.tab = 'look';
    if (focus === 'support' || focus === 'tickets') this.tab = 'support';
    if (focus === 'star_pass') this.selectedBundle = 'star_pass';
    else if (this.app.money.adFree) this.selectedBundle = 'star_pass';
    this.tryBack = app.money.canWear('back', app.settings.cardBack) ? app.settings.cardBack : 'classic';
    this.trySky = app.money.canWear('sky', app.settings.skyTheme) ? app.settings.skyTheme : 'night';
    this.tryCross = app.money.canWear('cross', app.settings.crossEffect) ? app.settings.crossEffect : 'classic';
  }

  back(): void {
    void this.app.router.goMenu();
  }

  mount(root: HTMLElement): void {
    this.el = h('div.atlas');
    root.append(this.el);
    this.render();
    this.off = this.app.money.purchases.onChange(() => this.render());
    void this.app.platform.payments
      ?.prices()
      .then((p) => {
        this.prices = p;
        this.render();
      })
      .catch(() => undefined);
    void this.app.money.refreshPurchases();
  }

  unmount(): void {
    this.off?.();
    this.capRo?.disconnect();
    for (const s of Object.values(this.stages)) s.destroy();
    this.el.remove();
  }

  private get ownedAtlas(): boolean {
    return this.app.money.purchases.has('atlas_content') || this.app.money.purchases.has('atlas');
  }

  private bundleOwned(id: BundleId): boolean {
    if (id === 'starter_pack') return this.app.money.purchases.paid('starter_pack');
    if (id === 'no_ads') return this.app.money.adFree;
    if (id === 'atlas_content') return this.ownedAtlas;
    if (id === 'supporter') return this.app.money.purchases.has('supporter');
    return false;
  }

  private stage(tab: Tab): PreviewStage {
    return (this.stages[tab] ??= new PreviewStage({ cards: tab === 'look' ? 3 : 0, reduceMotion: this.app.settings.reduceMotion }));
  }

  private render(): void {
    const same = this.shownTab === this.tab;
    const scrollers = () => [...this.el.querySelectorAll<HTMLElement>('.atl-body, .atl-right, .atl-strip')];
    const keep = same ? scrollers().map((e) => [e.scrollTop, e.scrollLeft] as const) : [];
    const [body, cta] = this.tab === 'atlas' ? this.bundlesTab() : this.tab === 'look' ? this.lookTab() : this.ticketsTab();
    if (same) {
      const old = this.el.querySelector<HTMLElement>(':scope > .atl-body > .atl-hero');
      const fresh = body.querySelector<HTMLElement>(':scope > .atl-hero');
      if (old && fresh && old.dataset.key === fresh.dataset.key) {
        const oldBody = old.parentElement!;
        [...body.children].forEach((child, i) => {
          if (child !== fresh) oldBody.children[i]?.replaceWith(child);
        });
        const [top, , oldCta] = [...this.el.children];
        if (top && oldCta && oldBody.parentElement === this.el) {
          top.replaceWith(this.top());
          oldCta.replaceWith(cta);
        } else this.el.replaceChildren(this.top(), oldBody, cta);
      } else this.el.replaceChildren(this.top(), body, cta);
    } else {
      this.el.className = `atlas tab-${this.tab}${this.shown.has(this.tab) ? ' settled' : ''}`;
      this.el.replaceChildren(this.top(), body, cta);
      if (!this.shown.has(this.tab)) this.startEntry();
    }
    if (same) {
      scrollers().forEach((e, i) => {
        const k = keep[i];
        if (k) [e.scrollTop, e.scrollLeft] = k;
      });
    }
    this.shownTab = this.tab;
    this.shown.add(this.tab);
    this.watchCaption();
  }

  private top(): HTMLElement {
    return h('header.atl-top', null, [
      h('button.atl-back', { type: 'button', ariaLabel: t('menu.back'), onclick: () => void this.app.router.goMenu() }, [icon('back'), h('span.atl-back-lbl', null, t('menu.back'))]),
      h('h1.atl-plaque', null, t('atlas.title')),
      this.tabs(),
    ]);
  }

  private tabs(): HTMLElement {
    const bar = h('nav.atl-tabs', { attrs: { role: 'tablist', 'aria-label': t('atlas.title') } });
    TABS.forEach((id, i) => {
      const on = id === this.tab;
      const b = h(`button.atl-tab${on ? '.on' : ''}`, {
        type: 'button',
        tabIndex: on ? 0 : -1,
        attrs: { role: 'tab', 'aria-selected': String(on) },
      }, dict().atlas.tabs[id]!);
      b.addEventListener('click', () => this.openTab(id));
      b.addEventListener('keydown', (e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        this.openTab(TABS[(i + step + TABS.length) % TABS.length]!);
        this.el.querySelector<HTMLElement>('.atl-tab.on')?.focus();
      });
      bar.append(b);
    });
    return bar;
  }

  private startEntry(): void {
    const el = this.el;
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('enter')));
  }

  private openTab(id: Tab): void {
    if (this.tab === id) return;
    this.tab = id;
    this.app.svc.audio.click();
    this.render();
  }

  private hero(tab: Tab, sky: string, back: string, faces: Pick<Card, 'suit' | 'rank' | 'glyph'>[], title: string, sub: string): HTMLElement {
    const stage = this.stage(tab);
    stage.setSky(sky);
    const stack = h('div.atl-stack', { attrs: { 'aria-hidden': 'true' } });
    faces.forEach((c, i) => {
      const img = canvasImg(cardFace(c, 84, dpr()), 84 * 1.24, (84 / 0.7) * 1.24, 'atl-face');
      img.style.setProperty('--r', `${(i - 1) * 22}deg`);
      img.style.setProperty('--d', `${0.25 + i * 0.08}s`);
      stack.append(img);
    });
    const backArt = cardBack(104, dpr(), back);
    stack.append(canvasImg(backArt, 104 * 1.24, (104 / 0.7) * 1.24, 'atl-backc'));
    const glint = h('i.atl-glint', { attrs: { 'aria-hidden': 'true' } });
    void glintMask(back, backArt).then((url) => glint.style.setProperty('--m', `url(${url})`));
    glint.style.setProperty('--gh', String((backArt.height / backArt.width).toFixed(4)));
    stack.append(glint);
    return h(`section.atl-hero.hero-${tab}`, { dataset: { key: `${back}:${sky}:${title}:${sub}` } }, [stage.el, stack, h('h2.atl-title', null, title), h('p.atl-sub', null, sub)]);
  }

  // ─── Вкладка 1: Наборы (Вариант 4A «Мастер-деталь») ────────────────────

  private bundlesTab(): [HTMLElement, HTMLElement] {
    const visible = BUNDLES.filter((id) => !(id === 'starter_pack' && this.bundleOwned('starter_pack')));
    if (!visible.includes(this.selectedBundle)) this.selectedBundle = visible[0] ?? 'star_pass';
    const sel = this.selectedBundle;
    const art = BUNDLE_ART[sel];
    const [title, desc] = dict().atlas.bundles[sel] ?? [sel, ''];

    const passActive = hasStarPass(this.app.profile, this.app.money.purchases.owned);
    const passDaysLeft = passActive && this.app.profile.starPassUntil
      ? Math.max(1, Math.ceil((this.app.profile.starPassUntil - Date.now()) / 86_400_000))
      : 0;

    const makeRow = (id: BundleId) => {
      const [name, sub] = dict().atlas.bundles[id] ?? [id, ''];
      const owned = this.bundleOwned(id);
      const isPassOn = id === 'star_pass' && passActive;
      const on = sel === id;
      const priced = this.prices?.[id];
      const right = owned
        ? h('span.atl-row-st.ok', null, [icon('check'), t('atlas.alreadyHave')])
        : isPassOn
          ? h('span.atl-row-st.ok', null, t('atlas.passActiveSub', { d: passDaysLeft }))
          : priced
            ? h('span.atl-row-pr', null, priceNode(priced))
            : h('span.atl-row-st.dim', null, this.app.platform.payments ? t('atlas.loading') : '—');
      const b = h(`button.atl-bundle-row${on ? '.on' : ''}${owned ? '.owned' : ''}`, {
        type: 'button',
        attrs: { 'aria-pressed': String(on) },
      }, [
        h('span.atl-bundle-txt', null, [h('b', null, name), h('small', null, sub)]),
        right,
      ]);
      b.addEventListener('click', () => {
        if (this.selectedBundle === id) return;
        this.selectedBundle = id;
        this.app.svc.audio.click();
        this.render();
      });
      return b;
    };

    const nowIds = visible.filter((id) => id === 'starter_pack' || id === 'star_pass');
    const permIds = visible.filter((id) => id === 'atlas_content' || id === 'no_ads' || id === 'supporter');
    const rightCol = h('div.atl-right', null, [
      nowIds.length ? h('h2.atl-section', null, t('atlas.bundlesNow')) : null,
      nowIds.length ? h('div.atl-bundle-list', null, nowIds.map(makeRow)) : null,
      h('h2.atl-section', null, t('atlas.bundlesForever')),
      h('div.atl-bundle-list', null, permIds.map(makeRow)),
    ]);

    const body = h('div.atl-body', null, [
      this.hero('atlas', art.sky, art.back, art.cards, title, desc),
      rightCol,
    ]);
    return [body, this.bundleCta(sel)];
  }

  private bundleCta(id: BundleId): HTMLElement {
    const foot = h('footer.atl-cta');
    const payments = this.app.platform.payments;
    if (id === 'atlas_content' && this.ownedAtlas) {
      foot.append(
        h('div.atl-owned', null, [icon('check'), t('atlas.owned')]),
        h('div.atl-two', null, [
          button(h('span.btn-row', null, [icon('archive'), t('atlas.archiveShort')]), () => void this.app.router.goArchive(), { variant: 'secondary', ariaLabel: t('atlas.openArchive') }),
          button(h('span.btn-row', null, [icon('deck'), t('atlas.astroShort')]), () => this.playAstrolabe(), { variant: 'secondary', ariaLabel: t('atlas.playAstrolabe') }),
        ]),
      );
      return foot;
    }
    if (this.bundleOwned(id)) {
      foot.append(h('div.atl-owned', null, [icon('check'), t('atlas.alreadyHave')]));
      return foot;
    }
    if (!payments) return this.unavailable(foot, t('atlas.unavailable'));
    if (this.prices && !this.prices[id]) {
      foot.append(h('p.atl-note', null, t('atlas.soon')));
      return foot;
    }
    const [name] = dict().atlas.bundles[id] ?? [id];
    const shortName = name.split(' · ')[0]!;
    foot.append(this.buyButton(id, format(t('atlas.buyIt'), { name: shortName })), this.promise());
    return foot;
  }

  private promise(): HTMLElement {
    return h('p.atl-promise', null, [
      h('b', null, t('atlas.promiseLead')),
      ` ${t('atlas.promiseRest')} `,
      h('button.link-btn.atl-terms', { type: 'button', onclick: () => void import('./legal').then(({ showLegal }) => showLegal('terms')) }, t('atlas.terms')),
    ]);
  }

  private unavailable(foot: HTMLElement, note: string): HTMLElement {
    foot.append(h('p.atl-note', null, note));
    const link = import.meta.env.VITE_TG_APP_LINK;
    if (link) foot.append(button(t('atlas.openTelegram'), () => window.open(link, '_blank', 'noopener'), { variant: 'secondary' }));
    return foot;
  }

  private buyButton(id: string, label: string, variant: 'primary' | 'secondary' = 'primary'): HTMLButtonElement {
    const priced = this.prices?.[id];
    const content = this.busy
      ? h('span.btn-row', null, [h('span.atl-spin'), t('atlas.paying')])
      : h('span.btn-row', null, [label, h('span.atl-pr', null, priced ? priceNode(priced) : t('atlas.loading'))]);
    const b = button(content, () => void this.buy(id), { variant, disabled: this.busy || !priced, className: `atl-buy${priced ? '' : ' loading'}` });
    if (this.busy) b.setAttribute('aria-busy', 'true');
    return b;
  }

  private async buy(id: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.render();
    const result = await this.app.money.purchase(id);
    this.busy = false;
    if (result === 'paid') {
      if (id === 'atlas_content' || id === 'supporter' || id === 'starter_pack') this.shown.clear();
      this.app.svc.audio.win();
      toast(PRODUCT_BY_ID[id]?.kind === 'tip' ? t('atlas.thanksTip') : t('atlas.thanks'));
    } else if (result === 'cancelled') toast(t('atlas.cancelled'));
    else toast(t('atlas.failed'), 'warn');
    this.render();
  }

  private playAstrolabe(): void {
    const start = () => this.app.runs.startRun('astrolabe');
    confirmNewRun(this.app, start);
  }

  private wear(next: { cardBack?: string; skyTheme?: string; crossEffect?: string }): void {
    this.app.applySettings({ ...this.app.settings, ...next });
    this.render();
  }

  // ─── Вкладка 2: Оформление (Рубашки | Небо | Вспышки) ──────────────────

  private where(slot: LookCat, id: string): Node {
    if (this.app.money.canWear(slot, id)) return document.createTextNode(id === 'classic' || id === 'night' ? t('atlas.free') : t('atlas.yours'));
    const product = productForCosmetic(slot, id);
    if (!product) return document.createTextNode(t('atlas.inPath'));
    if (product.id === 'atlas_content' || product.id === 'atlas') return document.createTextNode(t('atlas.inAtlas'));
    if (product.id === 'supporter') return document.createTextNode(t('atlas.atPatron'));
    const label = this.app.platform.payments ? this.prices?.[product.id] : '';
    return label ? priceNode(label) : document.createTextNode('—');
  }

  private lookTab(): [HTMLElement, HTMLElement] {
    const stage = this.stage('look');
    stage.setBack(this.tryBack);
    stage.setSky(this.trySky);
    const cat = this.lookCat;
    const activeId = cat === 'back' ? this.tryBack : cat === 'sky' ? this.trySky : this.tryCross;
    const lblKey = cat === 'back' ? 'atlas.backOne' : cat === 'sky' ? 'atlas.skyOne' : 'atlas.crossOne';
    const name = dict().cosmetic[cat][activeId] ?? activeId;
    const cap = h('div.atl-cap', null, [
      h('span', null, [h('span.lbl', null, `${t(lblKey)} `), h('b', null, name), ' · ', this.where(cat, activeId)]),
    ]);

    const fx = crossEffect(this.tryCross);
    const crossOverlay = cat === 'cross'
      ? h(`div.atl-cross-fx${this.flarePulse ? '.pulse' : ''}`, {
          attrs: { 'aria-hidden': 'true' },
          style: `--fx-a: ${fx.primary}; --fx-b: ${fx.secondary}`,
        }, [h('span.cfx-h'), h('span.cfx-v'), h('span.cfx-core')])
      : null;

    const catBar = h('div.atl-cats', { attrs: { role: 'tablist' } }, (['back', 'sky', 'cross'] as const).map((c) => {
      const lbl = c === 'back' ? t('atlas.catBack') : c === 'sky' ? t('atlas.catSky') : t('atlas.catCross');
      const b = h(`button.atl-cat${cat === c ? '.on' : ''}`, { type: 'button', attrs: { role: 'tab', 'aria-selected': String(cat === c) } }, lbl);
      b.addEventListener('click', () => {
        if (this.lookCat === c) return;
        this.lookCat = c;
        if (c === 'cross') this.flarePulse++;
        this.app.svc.audio.click();
        this.render();
      });
      return b;
    }));

    const strip = h('div.atl-strip', { attrs: { role: 'listbox' } });
    if (cat === 'back') {
      for (const b of BACKS) strip.append(this.item('back', b.id, canvasImg(cardBack(50, dpr(), b.id), 50 * 1.24, (50 / 0.7) * 1.24)));
    } else if (cat === 'sky') {
      for (const s of SKY_THEMES) strip.append(this.item('sky', s.id, this.skySwatch(s, 50, 70)));
    } else {
      for (const c of CROSS_EFFECTS) {
        const sw = h('span.cross-swatch', { style: `--fx-a: ${c.primary}; --fx-b: ${c.secondary}` }, [h('i.cs-h'), h('i.cs-v')]);
        strip.append(this.item('cross', c.id, sw));
      }
    }

    const body = h('div.atl-body.look-body', null, [
      h('div.look-left', null, [h('section.atl-stage', null, [stage.el, crossOverlay, cap]), h('p.atl-hint', null, t('atlas.lookLede'))]),
      h('div.atl-right', null, [catBar, strip]),
    ]);
    return [body, h('footer.atl-cta', null, [this.lookAction(), h('p.atl-promise', null, t('atlas.lookPromise'))])];
  }

  private watchCaption(): void {
    this.capRo?.disconnect();
    const cap = this.el.querySelector<HTMLElement>('.atl-cap');
    const stage = this.stages.look;
    if (!cap || !stage) return;
    this.capRo = new ResizeObserver(() => (stage.bottomInset = cap.offsetHeight));
    this.capRo.observe(cap);
  }

  private lookAction(): HTMLElement {
    const app = this.app;
    const slot = this.lookCat;
    const id = slot === 'back' ? this.tryBack : slot === 'sky' ? this.trySky : this.tryCross;
    const name = dict().cosmetic[slot][id] ?? id;
    const current = slot === 'back' ? app.settings.cardBack : slot === 'sky' ? app.settings.skyTheme : app.settings.crossEffect;
    const product = productForCosmetic(slot, id);
    if (app.money.canWear(slot, id)) {
      const worn = current === id;
      const patch = slot === 'back' ? { cardBack: id } : slot === 'sky' ? { skyTheme: id } : { crossEffect: id };
      return button(worn ? h('span.btn-row', null, [icon('check'), t('atlas.wearing')]) : format(t('atlas.wearIt'), { name }), () => this.wear(patch), {
        disabled: worn, variant: worn ? 'secondary' : 'primary', className: 'atl-look-btn',
      });
    }
    if (!product) {
      return button(t('atlas.inPathGo'), () => void import('./star-path').then(({ showStarPath }) => showStarPath(this.app, 'path')), { variant: 'secondary', className: 'atl-look-btn' });
    }
    if (product.id === 'atlas_content' || product.id === 'supporter' || product.id === 'starter_pack') {
      const btnLabel = product.id === 'supporter'
        ? t('atlas.inSupporterGo')
        : product.id === 'starter_pack'
          ? (dict().atlas.bundles.starter_pack?.[0] ?? t('atlas.inAtlasGo'))
          : t('atlas.inAtlasGo');
      return button(btnLabel, () => {
        this.selectedBundle = product.id as BundleId;
        this.openTab('atlas');
      }, { variant: 'secondary', className: 'atl-look-btn' });
    }
    if (app.platform.payments && this.prices?.[product.id]) {
      return this.buyButton(product.id, product.grants.length > 1 ? t('atlas.inSetGo') : format(t('atlas.buyIt'), { name }));
    }
    return h('p.atl-note', null, app.platform.payments ? (this.prices ? t('atlas.soon') : t('atlas.loading')) : t('atlas.unavailable'));
  }

  private item(slot: LookCat, id: string, art: HTMLElement): HTMLElement {
    const trying = (slot === 'back' ? this.tryBack : slot === 'sky' ? this.trySky : this.tryCross) === id;
    const where = this.where(slot, id);
    const inPack = !this.app.money.canWear(slot, id) && productForCosmetic(slot, id)?.kind !== 'cosmetic';
    const item = h(`button.atl-item${trying ? '.on' : ''}`, {
      type: 'button',
      attrs: { role: 'option', 'aria-selected': String(trying) },
    }, [h('span.atl-thumb', null, art), h('b', null, dict().cosmetic[slot][id] ?? id), h(`small${inPack ? '.in' : ''}`, null, where)]);
    item.addEventListener('click', () => {
      if (slot === 'back') this.tryBack = id;
      else if (slot === 'sky') this.trySky = id;
      else {
        this.tryCross = id;
        this.flarePulse++;
      }
      this.app.svc.audio.click();
      this.render();
    });
    return item;
  }

  private skySwatch(theme: SkyTheme, w: number, hgt: number): HTMLElement {
    return canvasImg(skyMiniature(theme.palette ?? DEFAULT_NEBULA, w * 1.24, hgt * 1.24, dpr()), w, hgt, 'sky-swatch');
  }

  // ─── Вкладка 3: Билеты без рекламы + тихая поддержка ───────────────────

  private ticketsTab(): [HTMLElement, HTMLElement] {
    const app = this.app;
    const balance = h('section.atl-ticket-head', null, [
      h('div.atl-ticket-bal', null, [icon('ticket'), h('b', null, t('atlas.ticketsBalance', { n: app.money.tickets }))]),
      h('p.atl-sub', null, t('atlas.ticketsSub')),
    ]);

    const packs = h('div.atl-tips.atl-tickets', null, TICKET_PACKS.map((id) => {
      const [name, sub] = dict().atlas.ticketPacks[id] ?? [id, ''];
      const priced = this.prices?.[id];
      return button(
        h('span.tip-in', null, [
          h('span.tk-name', null, [icon('ticket'), name]),
          h('small.tk-sub', null, sub),
          priced ? priceNode(priced) : h('span.atl-row-st.dim', null, app.platform.payments ? t('atlas.loading') : '—'),
        ]),
        () => void this.buy(id),
        { variant: 'secondary', disabled: this.busy || !priced, className: 'atl-tip atl-ticket-card' },
      );
    }));

    const tipIds = ['tip_small', 'tip_medium', 'tip_large'].filter((id) => this.prices?.[id]);
    const tips = tipIds.length
      ? [
          h('h2.atl-section', null, t('atlas.tips')),
          h('div.atl-tips', null, tipIds.map((id) => button(h('span.tip-in', null, [h('span', null, dict().atlas.tipNames[id] ?? id), priceNode(this.prices![id]!)]), () => void this.buy(id), { variant: 'secondary', disabled: this.busy, className: 'atl-tip' }))),
          h('p.atl-promise', null, t('atlas.tipNote')),
        ]
      : [];

    const body = h('div.atl-body.tickets-body', null, [
      balance,
      h('div.atl-right', null, [h('h2.atl-section', null, t('atlas.ticketsHead')), packs, ...tips]),
    ]);
    const foot = h('footer.atl-cta', null, app.platform.payments ? [this.promise()] : []);
    if (!app.platform.payments) this.unavailable(foot, t('atlas.unavailable'));
    return [body, foot];
  }
}

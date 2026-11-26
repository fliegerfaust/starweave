/*
 * Звёздный атлас — Вариант B «Листаемый разворот» (MN.6):
 * 1) «Наборы»: верхняя латунная полоса выбора 5 наборов, слева/сверху живая обложка
 *    фиксированной высоты (0 px скачков), справа 4 пункта состава с рисованными миниатюрами
 *    (а для Звёздного пропуска — мгновенная сводка + 4 главных трофея + кнопка «Все 30 наград»),
 *    внизу фиксированный двухслотовый футер с одной золотой кнопкой.
 * 2) «Оформление»: родные латунные суб-вкладки (Рубашки | Небо | Вспышки) со счётчиками n/N,
 *    живая сцена (веер рубашек или живое мини-поле 4×4 с космической Вспышкой Креста ×2
 *    и кнопкой «Повторить»), миниатюры на canvas без прочерков.
 * 3) «Билеты»: крупный баланс, 3 пункта применения, 3 пачки (спокойные строки «В приложении»
 *    на web без покупок), тихая поддержка автора.
 */
import { cardBack, cardFace } from '@/art/card';
import { BACKS, CROSS_EFFECTS, SKY_THEMES, crossEffect, skyTheme, type SkyTheme } from '@/art/cosmetics';
import { DEFAULT_NEBULA } from '@/art/nebula';
import { skyMiniature } from '@/art/sky-miniature';
import type { Card } from '@/core/types';
import type { App, Screen } from '@/game/app';
import { dict, format, t } from '@/i18n';
import { ensureStarPath, hasStarPass, starPathCosmeticSource, starPathProgress } from '@/meta/star-path';
import { PRODUCT_BY_ID, productForCosmetic } from '@/store/catalog';
import { canvasImg, dpr, h } from '../dom';
import { icon } from '../icons';
import { PreviewStage, drawCrossSwatchCanvas } from '../preview-stage';
import { rewardThumb } from '../reward-thumb';
import { rich } from '../rich';
import { playClaimCeremony, pointOf, uiCrossImpact, uiTapBurst, uiWearBurst } from '../ui-fx';
import { button, toast } from '../widgets';
import { confirmNewRun } from './common';

type Tab = 'atlas' | 'look' | 'support';
type LookCat = 'back' | 'sky' | 'cross';
type BundleId = 'starter_pack' | 'star_pass' | 'atlas_content' | 'no_ads' | 'supporter';

const TABS: Tab[] = ['atlas', 'look', 'support'];
const LOOK_CATS: LookCat[] = ['back', 'sky', 'cross'];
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
  star_pass: { sky: 'supernova', back: 'skyHeart', cards: PATRON_CARDS },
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
    const scrollers = () => [...this.el.querySelectorAll<HTMLElement>('.atl-picker, .atl-body, .atl-right, .atl-strip')];
    const keep = same ? scrollers().map((e) => [e.scrollTop, e.scrollLeft] as const) : [];
    const [picker, body, cta] = this.tab === 'atlas'
      ? this.bundlesTab()
      : this.tab === 'look'
        ? [null, ...this.lookTab()]
        : [null, ...this.ticketsTab()];
    if (same) {
      const old = this.el.querySelector<HTMLElement>(':scope > .atl-body > .atl-hero');
      const fresh = body.querySelector<HTMLElement>(':scope > .atl-hero');
      if (old && fresh && old.dataset.key === fresh.dataset.key) {
        const oldBody = old.parentElement!;
        [...body.children].forEach((child, i) => {
          if (child !== fresh) oldBody.children[i]?.replaceWith(child);
        });
        const oldTop = this.el.querySelector(':scope > .atl-top');
        const oldPicker = this.el.querySelector(':scope > .atl-picker');
        const oldCta = this.el.querySelector(':scope > .atl-cta');
        if (oldTop && oldCta && oldBody.parentElement === this.el) {
          oldTop.replaceWith(this.top());
          if (picker) {
            if (oldPicker) oldPicker.replaceWith(picker);
            else oldBody.before(picker);
          } else {
            oldPicker?.remove();
          }
          oldCta.replaceWith(cta);
        } else {
          this.el.replaceChildren(...[this.top(), picker, oldBody, cta].filter((n): n is HTMLElement => !!n));
        }
      } else {
        this.el.replaceChildren(...[this.top(), picker, body, cta].filter((n): n is HTMLElement => !!n));
      }
    } else {
      this.el.className = `atlas tab-${this.tab}${this.shown.has(this.tab) ? ' settled' : ''}`;
      this.el.replaceChildren(...[this.top(), picker, body, cta].filter((n): n is HTMLElement => !!n));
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
      b.addEventListener('click', () => {
        if (this.tab === id) return;
        uiTapBurst(this.app, b, { radius: 42, sparks: 12 });
        this.openTab(id);
      });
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

  // ─── Вкладка 1: Наборы (Вариант B «Листаемый разворот») ─────────────────

  private bundlesTab(): [HTMLElement, HTMLElement, HTMLElement] {
    const visible = BUNDLES.filter((id) => !(id === 'starter_pack' && this.bundleOwned('starter_pack')));
    if (!visible.includes(this.selectedBundle)) this.selectedBundle = visible[0] ?? 'star_pass';
    const sel = this.selectedBundle;
    const art = BUNDLE_ART[sel];
    const [title, desc] = dict().atlas.bundles[sel] ?? [sel, ''];

    const passActive = hasStarPass(this.app.profile, this.app.money.purchases.owned);
    const passDaysLeft = passActive && this.app.profile.starPassUntil
      ? Math.max(1, Math.ceil((this.app.profile.starPassUntil - Date.now()) / 86_400_000))
      : 0;

    const picker = h('div.atl-picker', {
      style: `--n: ${visible.length}`,
      attrs: { role: 'tablist', 'aria-label': dict().atlas.tabs.atlas ?? '' },
    }, visible.map((id, idx) => {
      const on = id === sel;
      const owned = this.bundleOwned(id);
      const isPassOn = id === 'star_pass' && passActive;
      const priced = this.prices?.[id];
      const short = dict().atlas.bundleShort[id] ?? dict().atlas.bundles[id]?.[0] ?? id;
      let meta: HTMLElement;
      if (owned) {
        meta = h('small.ok', null, [icon('check'), t('atlas.alreadyHave')]);
      } else if (isPassOn) {
        meta = h('small.ok', null, [icon('check'), t('atlas.passActiveShort', { d: passDaysLeft })]);
      } else if (priced) {
        meta = h('small.pr', null, priceNode(priced));
      } else if (this.app.platform.payments) {
        meta = h('small.dim', null, t('atlas.loading'));
      } else {
        meta = h('small.dim', null, dict().atlas.bundleWebTag[id] ?? t('atlas.inAppTag'));
      }
      const btn = h(`button.atl-pick${on ? '.on' : ''}${owned ? '.owned' : ''}`, {
        type: 'button',
        tabIndex: on ? 0 : -1,
        attrs: { role: 'tab', 'aria-selected': String(on) },
      }, [h('b', null, short), meta]);
      btn.addEventListener('click', () => {
        if (this.selectedBundle === id) return;
        this.selectedBundle = id;
        this.app.svc.audio.click();
        uiTapBurst(this.app, btn, { radius: 44, sparks: 14 });
        this.render();
        const right = this.el.querySelector<HTMLElement>('.atl-right');
        if (right) {
          right.classList.add('fx-swap');
          window.setTimeout(() => right.classList.remove('fx-swap'), 260);
        }
      });
      btn.addEventListener('keydown', (e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        this.selectedBundle = visible[(idx + step + visible.length) % visible.length]!;
        this.app.svc.audio.click();
        this.render();
        this.el.querySelector<HTMLElement>('.atl-pick.on')?.focus();
      });
      return btn;
    }));

    const rightCol = sel === 'star_pass'
      ? this.passDetails(passActive, passDaysLeft)
      : this.bundleDetails(sel);

    const body = h('div.atl-body.bundles-body', null, [
      this.hero('atlas', art.sky, art.back, art.cards, title, desc),
      rightCol,
    ]);
    return [picker, body, this.bundleCta(sel, passActive, passDaysLeft)];
  }

  private partArt(bundle: BundleId, idx: number): HTMLElement {
    const box = h('span.atl-part-art', { attrs: { 'aria-hidden': 'true' } });
    if (bundle === 'starter_pack') {
      if (idx === 0) box.append(icon('shield'));
      else if (idx === 1) box.append(icon('ticket'));
      else if (idx === 2) box.append(canvasImg(cardBack(34, dpr(), 'wayfarer'), 34 * 1.24, (34 / 0.7) * 1.24, 'part-card'));
      else box.append(icon('check'));
      return box;
    }
    if (bundle === 'atlas_content') {
      if (idx === 0) {
        const grid = h('span.pv-days-sm');
        const pat = [0, 1, 2, 1, 0, 2, 1, 0, 1, 1, 0, 2];
        pat.forEach((v) => grid.append(h(v === 2 ? 'i.w' : v === 1 ? 'i.p' : 'i')));
        box.append(grid);
      } else if (idx === 1) {
        box.append(canvasImg(cardBack(34, dpr(), 'astrolabe'), 34 * 1.24, (34 / 0.7) * 1.24, 'part-card'));
      } else if (idx === 2) {
        box.classList.add('art-sky');
        box.append(this.skySwatch(skyTheme('astrolabe'), 44, 44));
      } else {
        box.append(icon('archive'));
      }
      return box;
    }
    if (bundle === 'no_ads') {
      if (idx === 0) box.append(icon('shield'));
      else if (idx === 1) box.append(icon('midnight'));
      else if (idx === 2) box.append(icon('check'));
      else box.append(icon('star'));
      return box;
    }
    if (bundle === 'supporter') {
      if (idx === 0) box.append(icon('archive'));
      else if (idx === 1) box.append(canvasImg(cardBack(34, dpr(), 'patron'), 34 * 1.24, (34 / 0.7) * 1.24, 'part-card'));
      else if (idx === 2) box.append(icon('ticket'));
      else box.append(icon('hall'));
      return box;
    }
    box.append(icon('path'));
    return box;
  }

  private bundleDetails(id: BundleId): HTMLElement {
    const items = dict().atlas.bundleParts[id] ?? [];
    const list = h('div.atl-parts-v2', null, items.map(([head, text], i) =>
      h('div.atl-part-v2', null, [
        this.partArt(id, i),
        h('div.atl-part-txt', null, [
          h('b', null, head),
          h('p', null, rich(text)),
        ]),
      ]),
    ));
    return h('div.atl-right', null, [
      h('h2.atl-section', null, t('atlas.whatsIn')),
      list,
    ]);
  }

  private passDetails(passActive: boolean, passDaysLeft: number): HTMLElement {
    const sp = ensureStarPath(this.app.profile);
    const prog = starPathProgress(sp.xp);
    const instantText = passActive
      ? t('atlas.passActiveFull', { d: passDaysLeft })
      : prog.level > 0
        ? t('atlas.passInstant', { n: prog.level })
        : t('atlas.passInstantZero');

    const instant = h('div.atl-pass-instant', null, [
      h('span', null, instantText),
      h('button.atl-pass-all', {
        type: 'button',
        onclick: () => {
          this.app.svc.audio.click();
          void import('./star-path').then(({ showStarPath }) => showStarPath(this.app, 'path', () => this.render()));
        },
      }, t('atlas.passAllRewards')),
    ]);

    const trophies = h('div.atl-trophies', null, [
      h('div.atl-trophy', null, [
        h('span.atl-trophy-ic', null, icon('ticket')),
        h('b', null, t('atlas.passTrophyTickets')),
        h('small', null, t('atlas.passTrophyTicketsSub')),
      ]),
      h('div.atl-trophy', null, [
        this.skySwatch(skyTheme('supernova'), 40, 50),
        h('b', null, dict().cosmetic.sky.supernova ?? 'Сверхновая'),
        h('small', null, t('atlas.passTier', { n: 30 })),
      ]),
      h('div.atl-trophy', null, [
        canvasImg(drawCrossSwatchCanvas(crossEffect('liquidGold'), 40, 50, dpr()), 40, 50, 'cross-mini'),
        h('b', null, dict().cosmetic.cross.liquidGold ?? 'Жидкое золото'),
        h('small', null, t('atlas.passTier', { n: 27 })),
      ]),
      h('div.atl-trophy', null, [
        canvasImg(cardBack(38, dpr(), 'skyHeart'), 38 * 1.24, (38 / 0.7) * 1.24, 'trophy-card'),
        h('b', null, dict().cosmetic.back.skyHeart ?? 'Сердце неба'),
        h('small', null, t('atlas.passTier', { n: 28 })),
      ]),
    ]);

    const items = dict().atlas.bundleParts.star_pass ?? [];
    const boost = h('div.atl-parts-v2.single', null, items.map(([head, text]) =>
      h('div.atl-part-v2', null, [
        h('span.atl-part-art', { attrs: { 'aria-hidden': 'true' } }, icon('ray', 'icon icon-ray')),
        h('div.atl-part-txt', null, [
          h('b', null, head),
          h('p', null, rich(text)),
        ]),
      ]),
    ));

    return h('div.atl-right.pass-right', null, [
      instant,
      h('h2.atl-section', null, t('atlas.passTrophiesHead')),
      trophies,
      boost,
    ]);
  }

  private bundleCta(id: BundleId, passActive: boolean, passDaysLeft: number): HTMLElement {
    const payments = this.app.platform.payments;
    if (id === 'atlas_content' && this.ownedAtlas) {
      return this.ctaShell(
        h('div.atl-two', null, [
          button(h('span.btn-row', null, [icon('archive'), t('atlas.archiveShort')]), () => void this.app.router.goArchive(), { variant: 'secondary', ariaLabel: t('atlas.openArchive') }),
          button(h('span.btn-row', null, [icon('deck'), t('atlas.astroShort')]), () => this.playAstrolabe(), { variant: 'secondary', ariaLabel: t('atlas.playAstrolabe') }),
        ]),
        h('div.atl-owned', null, [icon('check'), t('atlas.owned')]),
      );
    }
    if (id === 'star_pass' && passActive) {
      return this.ctaShell(
        button(h('span.btn-row', null, [icon('path'), t('atlas.passOpenPath')]), () => void import('./star-path').then(({ showStarPath }) => showStarPath(this.app, 'path', () => this.render())), { variant: 'primary' }),
        h('div.atl-owned', null, [icon('check'), t('atlas.passActiveFull', { d: passDaysLeft })]),
      );
    }
    if (id === 'supporter' && this.bundleOwned('supporter')) {
      return this.ctaShell(
        button(h('span.btn-row', null, [icon('star'), t('atlas.tryPatron')]), () => {
          this.tryBack = 'patron';
          this.trySky = 'patron';
          this.tryCross = 'patron';
          this.openTab('look');
        }, { variant: 'secondary' }),
        h('div.atl-owned', null, [icon('check'), t('atlas.supporterOwned')]),
      );
    }
    if (this.bundleOwned(id)) {
      return this.ctaShell(
        h('div.atl-owned', null, [icon('check'), t('atlas.alreadyOpenFull')]),
        this.promise(false),
      );
    }
    if (!payments) {
      const link = import.meta.env.VITE_TG_APP_LINK;
      if (link) {
        return this.ctaShell(
          button(t('atlas.openTelegram'), () => window.open(link, '_blank', 'noopener'), { variant: 'secondary' }),
          h('p.atl-note', null, t('atlas.webFooterNote')),
        );
      }
      return this.ctaShell(
        h('p.atl-note', null, t('atlas.webFooterNote')),
        this.promise(id === 'star_pass'),
      );
    }
    if (this.prices && !this.prices[id]) {
      return this.ctaShell(
        h('p.atl-note', null, t('atlas.soon')),
        this.promise(id === 'star_pass'),
      );
    }
    const shortName = dict().atlas.bundleShort[id] ?? dict().atlas.bundles[id]?.[0] ?? id;
    const label = id === 'star_pass' ? t('atlas.passBuyCta') : format(t('atlas.buyIt'), { name: shortName });
    return this.ctaShell(
      this.buyButton(id, label),
      this.promise(id === 'star_pass'),
    );
  }

  private ctaShell(slot1: HTMLElement, slot2: HTMLElement): HTMLElement {
    return h('footer.atl-cta', null, [
      h('div.cta-slot1', null, slot1),
      h('div.cta-slot2', null, slot2),
    ]);
  }

  private promise(isPass = false): HTMLElement {
    return h('p.atl-promise', null, [
      h('b', null, t(isPass ? 'atlas.passPromiseLead' : 'atlas.promiseLead')),
      ` ${t(isPass ? 'atlas.passPromiseRest' : 'atlas.promiseRest')} `,
      h('button.link-btn.atl-terms', { type: 'button', onclick: () => void import('./legal').then(({ showLegal }) => showLegal('terms')) }, t('atlas.terms')),
    ]);
  }

  private buyButton(id: string, label: string, variant: 'primary' | 'secondary' = 'primary'): HTMLButtonElement {
    const priced = this.prices?.[id];
    const content = this.busy
      ? h('span.btn-row', null, [h('span.atl-spin'), t('atlas.paying')])
      : h('span.btn-row', null, [label, h('span.atl-pr', null, priced ? priceNode(priced) : t('atlas.loading'))]);
    const b = button(content, () => void this.buy(id, b), { variant, disabled: this.busy || !priced, className: `atl-buy${priced ? '' : ' loading'}` });
    if (this.busy) b.setAttribute('aria-busy', 'true');
    return b;
  }

  private async buy(id: string, fromEl?: HTMLElement): Promise<void> {
    if (this.busy) return;
    const origin = pointOf(fromEl ?? this.el.querySelector<HTMLElement>('.atl-buy'));
    this.busy = true;
    this.render();
    const result = await this.app.money.purchase(id);
    this.busy = false;
    if (result === 'paid') {
      if (id === 'atlas_content' || id === 'supporter' || id === 'starter_pack') this.shown.clear();
      const prod = PRODUCT_BY_ID[id];
      if (prod?.kind === 'tip') {
        this.app.svc.audio.win();
        uiTapBurst(this.app, origin ?? this.el.querySelector<HTMLElement>('.atl-tips'), { radius: 96, sparks: 42, haptic: 'ignite' });
        toast(t('atlas.thanksTip'));
      } else {
        const bundleName = dict().atlas.bundles[id]?.[0] ?? dict().atlas.ticketPacks[id]?.[0] ?? t('atlas.thanks');
        const thumbs = id === 'star_pass'
          ? [rewardThumb({ kind: 'cosmetic', id: 'back:skyHeart' }, 86)]
          : id === 'starter_pack'
            ? [rewardThumb({ kind: 'cosmetic', id: 'back:wayfarer' }, 86)]
            : id === 'atlas_content'
              ? [rewardThumb({ kind: 'cosmetic', id: 'back:astrolabe' }, 86)]
              : id === 'supporter'
                ? [rewardThumb({ kind: 'cosmetic', id: 'back:patron' }, 86)]
                : id.startsWith('tickets_')
                  ? [rewardThumb({ kind: 'tickets', count: Number(id.split('_')[1]) || 10 }, 86)]
                  : [rewardThumb({ kind: 'perk', id: 'bodies2' }, 86)];
        void playClaimCeremony(this.app, {
          kicker: t('atlas.bundleUnlockedKicker'),
          title: bundleName,
          thumbs,
          fromEl: origin,
          major: true,
        });
      }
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
    uiWearBurst(this.app, this.el.querySelector<HTMLElement>('.atl-stage'));
    this.render();
  }

  // ─── Вкладка 2: Оформление (Рубашки | Небо | Вспышки) ──────────────────

  private cosmeticStatus(slot: LookCat, id: string): { node: Node; tone: 'ok' | 'gold' | 'in' | 'path' | 'dim' } {
    const current = slot === 'back' ? this.app.settings.cardBack : slot === 'sky' ? this.app.settings.skyTheme : this.app.settings.crossEffect;
    if (this.app.money.canWear(slot, id)) {
      if (current === id) return { node: document.createTextNode(t('atlas.wearing')), tone: 'ok' };
      return { node: document.createTextNode(id === 'classic' || id === 'night' ? t('atlas.baseLook') : t('atlas.yours')), tone: 'ok' };
    }
    const product = productForCosmetic(slot, id);
    if (!product) {
      const src = starPathCosmeticSource(slot, id);
      if (src) {
        return {
          node: document.createTextNode(t(src.track === 'premium' ? 'atlas.passTier' : 'atlas.pathTier', { n: src.level })),
          tone: 'path',
        };
      }
      return { node: document.createTextNode(t('atlas.inPath')), tone: 'path' };
    }
    if (product.id === 'atlas_content' || product.id === 'atlas') return { node: document.createTextNode(t('atlas.inAtlas')), tone: 'in' };
    if (product.id === 'supporter') return { node: document.createTextNode(t('atlas.atPatron')), tone: 'in' };
    if (product.id === 'starter_pack') return { node: document.createTextNode(t('atlas.inStarter')), tone: 'in' };
    const label = this.app.platform.payments ? this.prices?.[product.id] : '';
    if (label) return { node: priceNode(label), tone: 'gold' };
    return { node: document.createTextNode(this.app.platform.payments ? t('atlas.loading') : t('atlas.inAppTag')), tone: 'dim' };
  }

  private ownedCount(cat: LookCat): [number, number] {
    const list = cat === 'back' ? BACKS : cat === 'sky' ? SKY_THEMES : CROSS_EFFECTS;
    let have = 0;
    for (const item of list) if (this.app.money.canWear(cat, item.id)) have++;
    return [have, list.length];
  }

  private lookTab(): [HTMLElement, HTMLElement] {
    const stage = this.stage('look');
    stage.setBack(this.tryBack);
    stage.setSky(this.trySky);
    const cat = this.lookCat;
    stage.setCrossEffect(cat === 'cross' ? crossEffect(this.tryCross) : null);

    const activeId = cat === 'back' ? this.tryBack : cat === 'sky' ? this.trySky : this.tryCross;
    const lblKey = cat === 'back' ? 'atlas.backOne' : cat === 'sky' ? 'atlas.skyOne' : 'atlas.crossOne';
    const name = dict().cosmetic[cat][activeId] ?? activeId;
    const st = this.cosmeticStatus(cat, activeId);
    const mood = cat === 'cross' ? dict().atlas.crossMood[activeId] : undefined;

    const cap = h('div.atl-cap', null, [
      h('span.atl-cap-main', null, [h('span.lbl', null, `${t(lblKey)} `), h('b', null, name), h(`span.atl-cap-st.${st.tone}`, null, st.node)]),
      mood ? h('span.atl-cap-sub', null, mood) : null,
    ]);

    const replayBtn = cat === 'cross' && !this.app.settings.reduceMotion
      ? h('button.stage-replay', {
          type: 'button',
          onclick: (e: MouseEvent) => {
            e.stopPropagation();
            stage.replayCross();
            const fx = crossEffect(this.tryCross);
            uiCrossImpact(this.app, stageBox, fx.primary, fx.secondary, stage.crossGeometry());
            this.app.svc.audio.count(10, 'xmult');
          },
        }, [icon('again'), t('atlas.replayFlare')])
      : null;

    const stageBox = h(`section.atl-stage${cat === 'cross' ? '.is-cross' : ''}`, null, [stage.el, replayBtn, cap]);
    if (cat === 'cross') {
      stageBox.addEventListener('click', () => {
        stage.replayCross();
        const fx = crossEffect(this.tryCross);
        uiCrossImpact(this.app, stageBox, fx.primary, fx.secondary, stage.crossGeometry());
        this.app.svc.audio.count(10, 'xmult');
      });
    }

    const catBar = h('div.atl-cats', { attrs: { role: 'tablist' } }, LOOK_CATS.map((c, idx) => {
      const lbl = c === 'back' ? t('atlas.catBack') : c === 'sky' ? t('atlas.catSky') : t('atlas.catCross');
      const [have, total] = this.ownedCount(c);
      const on = cat === c;
      const b = h(`button.atl-cat${on ? '.on' : ''}`, {
        type: 'button',
        tabIndex: on ? 0 : -1,
        attrs: { role: 'tab', 'aria-selected': String(on) },
      }, [lbl, h('span.cnt', null, `${have}/${total}`)]);
      b.addEventListener('click', () => {
        if (this.lookCat === c) return;
        this.lookCat = c;
        this.app.svc.audio.click();
        uiTapBurst(this.app, b, { radius: 40, sparks: 12 });
        this.render();
      });
      b.addEventListener('keydown', (e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        this.lookCat = LOOK_CATS[(idx + step + LOOK_CATS.length) % LOOK_CATS.length]!;
        this.app.svc.audio.click();
        this.render();
        this.el.querySelector<HTMLElement>('.atl-cat.on')?.focus();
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
        strip.append(this.item('cross', c.id, canvasImg(drawCrossSwatchCanvas(c, 50, 70, dpr()), 50, 70, 'cross-mini')));
      }
    }

    const lede = dict().atlas.lookLedeByCat[cat] ?? t('atlas.lookLede');
    const body = h('div.atl-body.look-body', null, [
      h('div.look-left', null, [stageBox, h('p.atl-hint', null, rich(lede))]),
      h('div.atl-right', null, [catBar, strip]),
    ]);
    return [body, this.ctaShell(this.lookAction(), h('p.atl-promise', null, t('atlas.lookPromise')))];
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
      return button(h('span.btn-row', null, [icon('path'), t('atlas.inPathGo')]), () => void import('./star-path').then(({ showStarPath }) => showStarPath(this.app, 'path', () => this.render())), { variant: 'secondary', className: 'atl-look-btn' });
    }
    if (product.id === 'atlas_content' || product.id === 'supporter' || product.id === 'starter_pack') {
      const btnLabel = product.id === 'supporter'
        ? t('atlas.inSupporterGo')
        : product.id === 'starter_pack'
          ? t('atlas.inStarterGo')
          : t('atlas.inAtlasGo');
      return button(btnLabel, () => {
        this.selectedBundle = product.id as BundleId;
        this.openTab('atlas');
      }, { variant: 'secondary', className: 'atl-look-btn' });
    }
    if (app.platform.payments && this.prices?.[product.id]) {
      return this.buyButton(product.id, product.grants.length > 1 ? t('atlas.inSetGo') : format(t('atlas.buyIt'), { name }));
    }
    return h('p.atl-note', null, app.platform.payments ? (this.prices ? t('atlas.soon') : t('atlas.loading')) : t('atlas.webFooterNote'));
  }

  private item(slot: LookCat, id: string, art: HTMLElement): HTMLElement {
    const trying = (slot === 'back' ? this.tryBack : slot === 'sky' ? this.trySky : this.tryCross) === id;
    const st = this.cosmeticStatus(slot, id);
    const item = h(`button.atl-item${trying ? '.on' : ''}`, {
      type: 'button',
      attrs: { role: 'option', 'aria-selected': String(trying) },
    }, [h('span.atl-thumb', null, art), h('b', null, dict().cosmetic[slot][id] ?? id), h(`small.${st.tone}`, null, st.node)]);
    item.addEventListener('click', () => {
      if (slot === 'back') this.tryBack = id;
      else if (slot === 'sky') this.trySky = id;
      else {
        const same = this.tryCross === id;
        this.tryCross = id;
        if (same) this.stages.look?.replayCross();
        const fx = crossEffect(id);
        this.app.svc.audio.count(10, 'xmult');
        this.render();
        uiCrossImpact(this.app, this.el.querySelector<HTMLElement>('.atl-stage'), fx.primary, fx.secondary, this.stages.look?.crossGeometry());
        return;
      }
      this.app.svc.audio.click();
      uiTapBurst(this.app, item, { radius: 38, sparks: 12 });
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
    const uses = h('div.tk-uses', null, dict().atlas.ticketsUses.map((line) =>
      h('div', null, [icon('check'), h('span', null, line)]),
    ));
    const balance = h('section.atl-ticket-head', null, [
      h('div.atl-ticket-bal', null, [icon('ticket'), h('b', null, t('atlas.ticketsBalance', { n: app.money.tickets }))]),
      h('p.atl-ticket-sub', null, t('atlas.ticketsSub')),
      uses,
    ]);

    const hasPay = !!app.platform.payments;
    const packs = h('div.atl-tips.atl-tickets', null, TICKET_PACKS.map((id) => {
      const [name, sub] = dict().atlas.ticketPacks[id] ?? [id, ''];
      const priced = this.prices?.[id];
      if (!hasPay) {
        return h('div.atl-ticket-static', null, [
          h('span.tk-name', null, [icon('ticket'), name]),
          h('small.tk-sub', null, sub),
          h('span.atl-row-st.dim', null, t('atlas.inAppTag')),
        ]);
      }
      return button(
        h('span.tip-in', null, [
          h('span.tk-name', null, [icon('ticket'), name]),
          h('small.tk-sub', null, sub),
          priced ? priceNode(priced) : h('span.atl-row-st.dim', null, t('atlas.loading')),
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
      h('div.atl-right', null, [
        h('h2.atl-section', null, t('atlas.ticketsHead')),
        packs,
        h('p.atl-ticket-free', null, t('atlas.ticketsFreeNote')),
        ...tips,
      ]),
    ]);

    const fair = h('p.atl-promise', null, [
      t('atlas.ticketsFairNote'),
      hasPay ? ' ' : '',
      hasPay ? h('button.link-btn.atl-terms', { type: 'button', onclick: () => void import('./legal').then(({ showLegal }) => showLegal('terms')) }, t('atlas.terms')) : null,
    ]);

    if (!hasPay) {
      const link = import.meta.env.VITE_TG_APP_LINK;
      if (link) {
        return [body, this.ctaShell(
          button(t('atlas.openTelegram'), () => window.open(link, '_blank', 'noopener'), { variant: 'secondary' }),
          h('p.atl-note', null, t('atlas.ticketsFairNote')),
        )];
      }
      return [body, this.ctaShell(
        h('p.atl-note', null, t('atlas.webFooterNote')),
        fair,
      )];
    }

    return [body, this.ctaShell(
      button(h('span.btn-row', null, [icon('path'), t('atlas.inPathGo')]), () => void import('./star-path').then(({ showStarPath }) => showStarPath(this.app, 'path', () => this.render())), { variant: 'secondary' }),
      fair,
    )];
  }
}

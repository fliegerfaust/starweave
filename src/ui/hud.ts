import { cardFace } from '@/art/card';
import { bossSigil, omenSigil } from '@/art/sigil';
import { omenDef, type OmenKind } from '@/core/content/omens';
import { comboBase } from '@/core/content/combos';
import { omenSlots } from '@/core/shop';
import { trophiesOf } from '@/core/trophy';
import { COMBO_IDS, type Card, type ComboId, type NightKind, type NightState, type OmenInstance, type RunState } from '@/core/types';
import { dict, getLang, named, num, t } from '@/i18n';
import type { Rect } from '@/game/layout';
import { canvasImg, clear, dpr, h } from './dom';
import { icon } from './icons';
import { rich } from './rich';
import { attachTooltip, button } from './widgets';

export interface HudCallbacks {
  onMenu(): void;
  onGuide(focus?: string): void;
  onBurn(): void;
  onDeck(): void;
}

/** Описание Знамения для подсказок и магазина. */
export function omenTooltip(omen: { id: string; data?: Record<string, number> }): HTMLElement {
  const def = omenDef(omen.id);
  const vars = def.vars?.(omen.data ?? def.initialData?.() ?? {}) ?? {};
  const { name, desc } = named('omen', omen.id, vars);
  const kindDesc = dict().omenKind[def.kind][1];
  return h('div.tip-body', null, [
    h('div.tip-title', null, name),
    // Слитое Резонансом — не «Редкое», а легендарное (KW.5)
    h(`div.tip-rarity.r${def.rarity}`, null, t(`rarity.${def.pair ? 'legend' : def.rarity}`)),
    h('div.tip-desc', null, rich(desc)),
    h('div.tip-kind', null, [omenBadge(def.kind), h('span', null, kindDesc)]),
  ]);
}

const BADGE_SYMBOL: Record<OmenKind, string> = { light: '+', mult: '+', xmult: '×', rule: '✦', gold: '●' };

/** Значок типа Знамения: цвет и символ показывают, что оно делает со счётом. */
export function omenBadge(kind: OmenKind): HTMLElement {
  return h(`span.omen-badge.k-${kind}`, { title: dict().omenKind[kind][0] }, BADGE_SYMBOL[kind]);
}

/**
 * Медальон Знамения. Что оно делает со счётом, говорит камешек в оправе самого медальона
 * («Эмаль», FP.4) — отдельный значок поверх больше не нужен; он остался только в подсказке.
 */
export function omenMedal(id: string, size: number): HTMLElement {
  return h('div.omen-medal', { style: { width: `${size}px`, height: `${size}px` } }, [canvasImg(omenSigil(id, size, dpr()), size)]);
}

/** Трофей Затмения (TR.2): знак Затмения в золотой оправе. */
export function trophyMedal(id: string, size: number): HTMLElement {
  return h('div.trophy-medal', { style: { width: `${size}px`, height: `${size}px` } }, [canvasImg(bossSigil(id, size, dpr()), size)]);
}

export function trophyTooltip(id: string): HTMLElement {
  const { name, desc } = named('trophy', id);
  return h('div.tip-body', null, [h('div.tip-title.trophy', null, t('night.trophy', { name })), h('div.tip-desc', null, rich(desc))]);
}

export function bossTooltip(bossId: string): HTMLElement {
  const { name, desc } = named('boss', bossId);
  return h('div.tip-body', null, [h('div.tip-title.boss', null, name), h('div.tip-desc', null, rich(desc))]);
}

/**
 * HUD ночи. Владеет только DOM: значения ему передают сцена и презентер.
 * Числа счёта анимируются здесь, чтобы презентер просто говорил «стало N».
 */
export class Hud {
  readonly el: HTMLElement;
  private readonly title: HTMLElement;
  private readonly bossBadge: HTMLElement;
  private readonly gold: HTMLElement;
  private readonly score: HTMLElement;
  private readonly target: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly moves: HTMLElement;
  private readonly burns: HTMLElement;
  private readonly burnsStat: HTMLElement;
  private readonly omens: HTMLElement;
  private readonly trophies: HTMLElement;
  private readonly peek: HTMLElement;
  private drawnPeek = '';
  private drawnTrophies = '';
  /** Широкий ПК (CQ.5): созвездия под рамой — свет × множитель с уровнем. */
  readonly combos: HTMLElement;
  private drawnCombos = '';
  private readonly calc: HTMLElement;
  private readonly calcCombo: HTMLElement;
  private readonly calcLight: HTMLElement;
  private readonly calcMult: HTMLElement;
  private readonly calcTotal: HTMLElement;
  private readonly calcCaption: HTMLElement;
  /** Разбор формулы в обучении: база созвездия и вклад каждого шага фишками. */
  private readonly calcParts: HTMLElement;
  private readonly calcLightLabel: HTMLElement;
  private readonly preview: HTMLElement;
  /** Лента с названием созвездия поперёк вспыхнувшей линии — над слоем вспышки. */
  private readonly ribbon: HTMLElement;
  /** Невидимая строка для скринридера: выбор карты, клетка, итог хода. */
  private readonly live: HTMLElement;
  private readonly cardInfo: HTMLElement;
  /** Раздел Справочника, который открывает касание подписи карты: `glyph-echo`, `body-meteor`. */
  private cardInfoFocus: string | null = null;
  readonly actions: HTMLElement;
  readonly guideBtn: HTMLButtonElement;
  readonly burnBtn: HTMLButtonElement;
  readonly deckBtn: HTMLButtonElement;
  private shownScore = 0;
  private scoreAnim = 0;

  constructor(cb: HudCallbacks) {
    this.title = h('div.hud-title');
    this.bossBadge = h('div.hud-rule');
    this.gold = h('div.hud-gold');
    this.score = h('div.hud-score', null, '0');
    this.target = h('div.hud-target');
    this.bar = h('div.hud-bar-fill');
    this.moves = h('div.stat-value');
    this.burns = h('div.stat-value');
    this.omens = h('div.hud-omens');
    this.trophies = h('div.hud-trophies');
    this.peek = h('span.deck-peek', { attrs: { 'aria-hidden': 'true' } });
    this.calcCombo = h('div.calc-combo');
    this.calcLight = h('div.calc-light', null, '0');
    this.calcMult = h('div.calc-mult', null, '0');
    this.calcTotal = h('div.calc-total', null, '?');
    this.calcCaption = h('div.calc-caption');
    this.calcParts = h('div.calc-parts', { attrs: { 'aria-hidden': 'true' } });
    this.calcLightLabel = h('div.calc-label', null, t('calc.light'));
    const cell = (box: HTMLElement, label: string | HTMLElement) =>
      h('div.calc-cell', null, [box, typeof label === 'string' ? h('div.calc-label', null, label) : label]);
    this.calc = h('div.calc', null, [
      this.calcCombo,
      h('div.calc-row', null, [
        cell(this.calcLight, this.calcLightLabel),
        h('span.calc-x', null, '×'),
        cell(this.calcMult, t('calc.mult')),
        h('span.calc-x', null, '='),
        cell(this.calcTotal, t('calc.total')),
      ]),
      this.calcParts,
      this.calcCaption,
    ]);
    this.preview = h('div.preview');
    this.live = h('div.sr-only', { attrs: { 'aria-live': 'polite', 'aria-atomic': 'true' } });

    const menuBtn = h('button.icon-btn.medal', { type: 'button', ariaLabel: t('pause.title'), onclick: () => cb.onMenu() }, h('span.burger'));
    const guideBtn = (this.guideBtn = h('button.icon-btn.medal.q', { type: 'button', ariaLabel: t('guide.title'), onclick: () => cb.onGuide() }, '?'));
    this.cardInfo = h('div.card-info');
    this.cardInfo.addEventListener('click', () => {
      if (this.cardInfoFocus) cb.onGuide(this.cardInfoFocus);
    });
    this.ribbon = h('div.combo-ribbon', { attrs: { 'aria-hidden': 'true' } }, [h('b'), h('small')]);
    // «Рама» (RD.1): всё о ночи в одной латунной раме — табличка главы, правило Затмения,
    // счёт с полосой, ходы и сжигания, ряд Знамений и золото
    this.el = h('div.hud', null, [h('div.hud-frame', null, [
      h('div.hud-row.top', null, [menuBtn, h('div.hud-title-wrap', null, this.title), guideBtn]),
      this.bossBadge,
      h('div.hud-row.mid', null, [
        h('div.hud-score-wrap', null, [h('div.row.baseline', null, [this.score, this.target]), h('div.hud-bar', null, this.bar)]),
        h('div.stat', null, [this.moves, h('div.stat-label', null, t('night.moves'))]),
        (this.burnsStat = h('div.stat', null, [this.burns, h('div.stat-label', null, t('night.burns'))])),
      ]),
      h('div.hud-row.omens', null, [this.omens, this.trophies, this.gold]),
    ]), (this.combos = h('div.hud-combos', { attrs: { 'aria-hidden': 'true' } }))]);

    this.deckBtn = button('', () => cb.onDeck(), { variant: 'secondary', className: 'deck-btn' });
    // «Ясное небо» (TR.2): верхние карты колоды лицом вверх — прямо на кнопке колоды
    this.deckBtn.prepend(this.peek);
    this.burnBtn = button(t('night.burn'), () => cb.onBurn(), { variant: 'secondary', className: 'burn-btn' });
    this.actions = h('div.actions', null, [this.deckBtn, this.burnBtn]);
  }

  mount(root: HTMLElement): void {
    root.append(this.el, this.calc, this.preview, this.cardInfo, this.actions, this.live);
    document.body.append(this.ribbon);
  }

  unmount(): void {
    this.el.remove();
    this.ribbon.remove();
    this.calc.remove();
    this.preview.remove();
    this.cardInfo.remove();
    this.actions.remove();
    this.live.remove();
  }

  /** Сказать скринридеру (вежливо, не перебивая). */
  announce(text: string): void {
    // Тот же текст подряд скринридер не повторит — пересоздаём содержимое
    this.live.textContent = '';
    window.setTimeout(() => (this.live.textContent = text), 30);
  }

  /** Что уже нарисовано в табличке и ряду Знамений: `sync` после хода пересобирает только изменившееся. */
  private drawnHead = '';
  private drawnOmens = '';
  /** Знамения последнего `sync`: подсказка читает свежие счётчики, а не снимок на момент сборки. */
  private omenList: OmenInstance[] = [];

  /** Полное обновление из стейта (кроме счёта — он анимируется отдельно). */
  sync(run: RunState, opts: { score?: boolean } = {}): void {
    const night = run.night;
    const kind = night?.kind ?? 'dusk';
    const head = `${getLang()}|${run.ante}|${kind}|${night?.bossId ?? ''}`;
    this.combos.classList.toggle('off', !!run.tutorial);
    const levels = COMBO_IDS.map((id) => run.comboLevels[id] ?? 1).join(',') + getLang();
    if (levels !== this.drawnCombos) {
      this.drawnCombos = levels;
      this.combos.replaceChildren(h('div.hud-combos-title', null, t('combos.title')), ...COMBO_IDS.map((id) => {
        const level = run.comboLevels[id] ?? 1;
        const base = comboBase(id, level);
        return h('div.hud-combo', null, [
          h('span', null, [t(`combo.${id}`), level > 1 ? h('small', null, ` ${t('combos.level', { n: level })}`) : null]),
          h('b', null, [h('i.l', null, num(base.light)), ' × ', h('i.m', null, String(base.mult))]),
        ]);
      }));
    }
    if (head !== this.drawnHead) {
      this.drawnHead = head;
      this.renderHead(run.ante, kind, night?.bossId ?? null);
    }
    this.gold.textContent = `${run.gold}`;
    if (night) {
      this.target.textContent = `/ ${num(night.target)}`;
      this.moves.textContent = String(night.movesLeft);
      this.moves.classList.toggle('low', night.movesLeft <= 3);
      this.burns.textContent = String(night.burnsLeft);
      this.setBurnLabel(night.burnsLeft);
      if (opts.score !== false) this.setScore(night.score, night.target, false);
      this.setDeck(night);
    }
    this.syncBelt(run);
  }

  /** Только ряд Знамений и трофеев: шапка ночи остаётся, даже когда ночи уже нет (TR.2). */
  syncBelt(run: RunState): void {
    this.omenList = run.omens;
    const slots = omenSlots(run);
    const omens = `${getLang()}|${slots}|${run.omens.map((o) => `${o.uid}:${o.id}`).join(',')}`;
    if (omens !== this.drawnOmens) {
      this.drawnOmens = omens;
      this.renderOmens(run.omens, slots);
    }
    const trophies = `${getLang()}|${trophiesOf(run).join(',')}`;
    if (trophies !== this.drawnTrophies) {
      this.drawnTrophies = trophies;
      this.renderTrophies(trophiesOf(run));
    }
  }

  /** Знак правила Затмения в раме: оттуда спускается сигил в сцене трофея. */
  bossSigilEl(): HTMLElement | null {
    return this.bossBadge.querySelector('canvas');
  }

  /** Знак в раме, куда прилетает выбор после Затмения: трофей или Знамение. */
  beltSlot(kind: 'trophy' | 'omen', id: string): HTMLElement | null {
    if (kind === 'trophy') return this.trophies.querySelector(`[data-trophy="${id}"]`);
    const slots = [...this.omens.querySelectorAll<HTMLElement>('.omen-slot:not(.empty)')];
    return slots.at(-1) ?? null;
  }

  /** Трофеи — за волосяной линией после Знамений; пока трофея нет, места не занимают. */
  private renderTrophies(ids: string[]): void {
    this.trophies.classList.toggle('none', ids.length === 0);
    this.trophies.replaceChildren(...ids.map((id) => {
      const el = h('div.omen-slot.trophy', { dataset: { trophy: id } }, trophyMedal(id, 34));
      attachTooltip(el, () => trophyTooltip(id));
      return el;
    }));
  }

  private renderHead(ante: number, kind: NightKind, bossId: string | null): void {
    // Глава — отдельным кусочком: в тесном заголовке (ландшафт) остаётся только ночь
    this.title.replaceChildren(h('span.hud-chapter', null, `${t('night.constellation', { n: ante })}, `), t(`night.${kind}`));
    clear(this.bossBadge);
    this.title.parentElement?.classList.toggle('boss', !!bossId);
    // Затмение: рама в жемчужной короне, правило — одной строкой с сигилом под табличкой
    this.el.classList.toggle('boss', !!bossId);
    if (bossId) {
      const icon = canvasImg(bossSigil(bossId, 24, dpr()), 24);
      // Кнопка, а не подпись: правило Затмения можно открыть касанием в любой момент ночи
      const boss = named('boss', bossId);
      const badge = h('button.boss-chip', { type: 'button', ariaLabel: `${boss.name}: ${boss.desc}` }, [icon, h('span.boss-chip-name', null, `${boss.name}: ${boss.desc.charAt(0).toLocaleLowerCase()}${boss.desc.slice(1)}`)]);
      attachTooltip(badge, () => bossTooltip(bossId));
      this.bossBadge.append(badge);
    }
  }

  private renderOmens(omens: OmenInstance[], slots: number): void {
    clear(this.omens);
    // Пока Знамений нет, пустой ряд только отнимает место у неба
    this.omens.classList.toggle('none', omens.length === 0);
    for (let i = 0; i < slots; i++) {
      const omen = omens[i];
      if (!omen) {
        this.omens.append(h('div.omen-slot.empty'));
        continue;
      }
      const el = h('div.omen-slot', { dataset: { uid: String(omen.uid) } }, omenMedal(omen.id, 34));
      attachTooltip(el, () => omenTooltip(this.omenList.find((o) => o.uid === omen.uid) ?? omen));
      this.omens.append(el);
    }
  }

  setGold(gold: number): void {
    this.gold.textContent = String(gold);
    this.gold.classList.remove('pop');
    void this.gold.offsetWidth;
    this.gold.classList.add('pop');
  }

  setMoves(moves: number, burns: number): void {
    this.moves.textContent = String(moves);
    this.moves.classList.toggle('low', moves <= 3);
    this.burns.textContent = String(burns);
    this.setBurnLabel(burns);
  }

  /** «Сжечь 2» — сколько сжиганий осталось видно прямо на кнопке. */
  private setBurnLabel(burns: number): void {
    this.burnBtn.querySelector('.btn-label')!.textContent = `${t('night.burn')} ${burns}`;
  }

  /** Число карт в колоде и, при «Ясном небе», её верхние карты: ближайшая — справа, крупнее. */
  setDeck(night: NightState): void {
    this.deckBtn.querySelector('.btn-label')!.textContent = `${t('night.deck')} ${night.drawPile.length}`;
    // Без «Ясного неба» карт не видно: slice(-0) отдал бы всю колоду
    const peek = night.rules.peek ?? 0;
    const top = peek > 0 ? night.drawPile.slice(-peek).reverse() : [];
    const key = top.map((c) => c.id).join(',');
    if (key === this.drawnPeek) return;
    const fresh = !this.drawnPeek;
    this.drawnPeek = key;
    this.deckBtn.classList.toggle('peeking', top.length > 0);
    const hide = night.rules.hideRanks;
    const cards = top.map((card, i) => {
      // Ближайшая карта чуть крупнее: её возьмёшь следующей
      const w = i === 0 ? 26 : 21;
      const pad = Math.ceil(w * 0.12);
      const art = cardFace(card, w, dpr(), { hideRank: hide });
      return h(`span.peek-card${i === 0 ? '.next' : ''}`, null, canvasImg(art, w + pad * 2, Math.round(w / 0.7) + pad * 2));
    });
    this.peek.replaceChildren(...cards.reverse());
    if (!fresh) for (const el of this.peek.children) el.classList.add('in');
  }

  /** Счёт ночи: плавно докручивается до значения. */
  setScore(score: number, target: number, animate = true): void {
    const from = this.shownScore;
    this.shownScore = score;
    this.bar.style.transform = `scaleX(${Math.min(1, score / target)})`;
    this.bar.classList.toggle('done', score >= target);
    cancelAnimationFrame(this.scoreAnim);
    if (!animate) {
      this.score.textContent = num(score);
      return;
    }
    const start = performance.now();
    const dur = 600;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / dur);
      this.score.textContent = num(from + (score - from) * (1 - (1 - k) ** 3));
      if (k < 1) this.scoreAnim = requestAnimationFrame(step);
    };
    this.scoreAnim = requestAnimationFrame(step);
    this.score.classList.remove('pop');
    void this.score.offsetWidth;
    this.score.classList.add('pop');
  }

  /** Тряхнуть медальон Знамения, когда оно срабатывает. Возвращает его центр. */
  pulseOmen(uid: number): { x: number; y: number } | null {
    const el = this.omens.querySelector<HTMLElement>(`[data-uid="${uid}"]`);
    if (!el) return null;
    el.classList.remove('fire');
    void el.offsetWidth;
    el.classList.add('fire');
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.bottom };
  }

  bossAnchor(): { x: number; y: number } {
    const r = this.bossBadge.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.bottom };
  }

  showCalc(combo: ComboId, light: number, mult: number): void {
    this.showCalcNamed(t(`combo.${combo}`), light, mult);
  }

  /** Формула формации с готовым названием: созвездие линии или миф (MY.3). */
  showCalcNamed(name: string, light: number, mult: number): void {
    this.calcCombo.textContent = name;
    this.setCalcMode('line');
    this.calcTotal.textContent = '?';
    this.calcTotal.classList.remove('done');
    this.calcCaption.textContent = '';
    this.calcParts.replaceChildren();
    this.setCalc(light, mult);
    this.calc.classList.add('show');
    document.body.classList.add('scoring');
  }

  /**
   * Откуда числа формулы (TU.3): первая фишка — база созвездия (свет и множитель, с которых
   * всё начинается), дальше — вклад каждого шага. Фишки шагов тусклые и загораются по очереди.
   */
  showParts(combo: ComboId, light: number, mult: number, parts: { text: string; kind: 'light' | 'mult' }[]): void {
    const base = h('span.calc-part.base', null, [
      h('small', null, t('calc.base', { combo: t(`combo.${combo}`) })),
      h('b.light', null, num(light)),
      h('b.mult', null, `×${num(mult)}`),
    ]);
    this.calcParts.replaceChildren(base, ...parts.map((p) => h(`span.calc-part.${p.kind}.dim`, null, p.text)));
  }

  /** Зажечь фишку шага `index` (по порядку шагов после базы). */
  lightPart(index: number): void {
    const el = this.calcParts.children[index + 1];
    if (!el) return;
    el.classList.remove('dim');
    el.classList.add('lit');
  }

  /** Обучение запирает шапку и кнопки ночи; `allowBurn` — «Сжечь» остаётся живой. */
  setTutorialLock(on: boolean, allowBurn = false): void {
    this.el.classList.toggle('tut-lock', on);
    this.actions.classList.toggle('tut-lock', on);
    this.burnBtn.classList.toggle('tut-allow', on && allowBurn);
  }

  setCalcLabel(text: string): void {
    this.calcCombo.textContent = text;
  }

  /**
   * Что стоит в левой ячейке формулы: свет линии или — на шагах всего хода (крест,
   * Знамения «×» хода) — уже посчитанные очки линий. Подпись и цвет меняются вместе,
   * чтобы «очки = свет × множитель» не путалось в самый яркий момент.
   */
  setCalcMode(mode: 'line' | 'move'): void {
    this.calcLight.classList.toggle('points', mode === 'move');
    this.calcLightLabel.textContent = t(mode === 'move' ? 'calc.total' : 'calc.light');
  }

  setCalc(light: number, mult: number, flash?: 'light' | 'mult'): void {
    this.calcLight.textContent = num(light);
    this.calcMult.textContent = Number.isInteger(mult) ? num(mult) : mult.toFixed(1);
    fitCalc(this.calcLight);
    fitCalc(this.calcMult);
    const el = flash === 'light' ? this.calcLight : flash === 'mult' ? this.calcMult : null;
    if (el) {
      el.classList.remove('bump');
      void el.offsetWidth;
      el.classList.add('bump');
    }
  }

  /** Центр ячейки формулы на экране — туда прилетает искра шага подсчёта. */
  calcAnchor(kind: 'light' | 'mult'): { x: number; y: number } | null {
    if (!this.calc.classList.contains('show')) return null;
    const r = (kind === 'light' ? this.calcLight : this.calcMult).getBoundingClientRect();
    return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }

  /**
   * Поставить панель подсчёта сверху или снизу. Снизу — когда сверху она закрыла бы
   * вспыхнувшие карты (низкие экраны, линия в верхнем ряду).
   */
  placeCalc(_avoidTop: number | null): void {
    // «Рама»: лоток всегда над рукой (на ПК и в ландшафте — в колонке под табло),
    // вспыхнувших карт он не закрывает. Место задаёт сцена через --calc-*.
  }

  /** Лента с названием созвездия поперёк линии; y — центр линии в координатах экрана. */
  showRibbon(name: string, desc: string, y: number): void {
    this.ribbon.querySelector('b')!.textContent = name;
    this.ribbon.querySelector('small')!.textContent = desc;
    this.ribbon.style.top = `${y}px`;
    this.ribbon.classList.remove('show', 'hide');
    void this.ribbon.offsetWidth;
    this.ribbon.classList.add('show');
    this.announce(`${name}. ${desc}`);
  }

  hideRibbon(): void {
    this.ribbon.classList.replace('show', 'hide');
  }

  /** Пояснение текущего шага подсчёта простыми словами. */
  setCaption(text: string): void {
    this.calcCaption.textContent = text;
    this.calcCaption.classList.remove('flash');
    void this.calcCaption.offsetWidth;
    this.calcCaption.classList.add('flash');
  }

  setCalcTotal(total: number): void {
    this.calcTotal.textContent = num(total);
    fitCalc(this.calcTotal);
    this.calcTotal.classList.add('done');
    this.calcTotal.classList.remove('bump');
    void this.calcTotal.offsetWidth;
    this.calcTotal.classList.add('bump');
  }

  hideCalc(): void {
    this.calc.classList.remove('show');
    document.body.classList.remove('scoring');
  }

  /** Превью хода: какие созвездия вспыхнут и примерно сколько дадут. */
  setPreview(lines: { combo: ComboId; total: number }[] | null, total = 0): void {
    clear(this.preview);
    if (!lines || lines.length === 0) {
      this.preview.classList.remove('show');
      return;
    }
    const names = lines.map((l) => t(`combo.${l.combo}`)).join(' + ');
    this.preview.append(h('span.preview-combo', null, names), h('span.preview-total', null, `≈ ${num(total)}`));
    this.preview.classList.add('show');
  }

  /**
   * Подпись о выбранной карте: ранг, масть и правило глифа или небесного тела простыми словами.
   * В ландшафте и на ПК рука справа — подпись встаёт слева от самой карты, носиком к ней (FB.3):
   * в углу под созвездиями её не связать с картой.
   */
  setCardInfo(card: Card | null, hideRank = false, at: Rect | null = null): void {
    clear(this.cardInfo);
    this.cardInfoFocus = card?.body ? `body-${card.body}` : card?.glyph ? `glyph-${card.glyph}` : null;
    if (!card) {
      this.cardInfo.classList.remove('show');
      return;
    }
    // Небесное тело объясняется так же, как глиф (KW.3, отзыв Андрея 28.10). Глиф на теле не
    // действует (traitOf: тело важнее), поэтому и не показывается
    const rule = card.body ? [t(`body.${card.body}`), dict().bodyShort[card.body]] : card.glyph ? [t(`glyph.${card.glyph}`), dict().glyphDesc[card.glyph]] : null;
    const name = `${hideRank ? '?' : card.rank} ${t(`suitPl.${card.suit}`)}`;
    this.cardInfo.append(h('span.ci-card', null, [h('b', null, name), rule ? ': ' : '']));
    if (rule) this.cardInfo.append(h('span', null, `${rule[0]}: `), rich(rule[1]!));
    if (this.cardInfoFocus) this.cardInfo.append(h('span.more', null, ' ⓘ'));
    this.cardInfo.classList.toggle('clickable', !!this.cardInfoFocus);
    this.cardInfo.classList.toggle('has-rule', !!rule);
    this.cardInfo.classList.add('show');
    const side = !!at && document.body.classList.contains('landscape');
    this.cardInfo.classList.toggle('at-card', side);
    if (side) {
      // На широком ПК подпись масштабируется через zoom — координаты делим на тот же коэффициент
      const k = parseFloat(getComputedStyle(this.cardInfo).zoom) || 1;
      this.cardInfo.style.left = `${(at.x - 12) / k}px`;
      this.cardInfo.style.top = `${(at.y + at.h / 2) / k}px`;
    } else {
      this.cardInfo.style.left = '';
      this.cardInfo.style.top = '';
    }
  }

  /** Подсветить «?», пока новичок её ни разу не открыл. */
  setGuideAttention(on: boolean): void {
    this.guideBtn.classList.toggle('attn', on);
  }

  private bonusBurnMode = false;
  private burnHidden = false;

  /**
   * Режим 1-й ночи онбординга (ONB.3): скрывает сжигание и пустые слоты Знамений через
   * `visibility: hidden` (`.hud-ghost`), сохраняя геометрию сетки ровно с точностью до 0 px.
   */
  setOnboardingMode(hideBurn: boolean, hideEmptyOmens: boolean): void {
    this.burnHidden = hideBurn;
    this.burnsStat.classList.toggle('hud-ghost', hideBurn);
    this.burnsStat.setAttribute('aria-hidden', String(hideBurn));
    this.burnBtn.classList.toggle('hud-ghost', hideBurn);
    this.burnBtn.setAttribute('aria-hidden', String(hideBurn));
    this.burnBtn.tabIndex = hideBurn ? -1 : 0;
    if (hideBurn) this.burnBtn.disabled = true;
    this.omens.classList.toggle('hud-ghost', hideEmptyOmens);
    this.omens.setAttribute('aria-hidden', String(hideEmptyOmens));
  }

  setBurnEnabled(enabled: boolean): void {
    if (this.burnHidden) {
      this.burnBtn.disabled = true;
      return;
    }
    if (this.bonusBurnMode) {
      this.burnBtn.disabled = false;
      return;
    }
    this.burnBtn.disabled = !enabled;
  }

  /**
   * Трансформация кнопки «Сжечь · 0» -> «+1 сжигание» на своём месте (MN.5).
   * При `active = true` перетаскивание карты на кнопку отключено, срабатывает только осознанный клик.
   */
  setBonusBurn(active: boolean, tickets: number): void {
    this.bonusBurnMode = active;
    this.burnBtn.classList.toggle('is-bonus-burn', active);
    const lbl = this.burnBtn.querySelector('.btn-label')!;
    if (active) {
      this.burnBtn.disabled = false;
      lbl.replaceChildren(h('span.rw-inline', null, [icon(tickets > 0 ? 'ticket' : 'video'), t('atlas.rwExtraBurn')]));
    } else {
      lbl.textContent = `${t('night.burn')} ${this.burns.textContent ?? '0'}`;
    }
  }

  /** Карту тащат: «Сжечь» становится целью броска (ready) или карта уже над ней (hover). */
  setBurnDrop(state: 'ready' | 'hover' | null): void {
    // Защита от мисклика (UX-ревью MN.5): при 0 сжиганий drag-and-drop не запускает ролик/билет
    if (this.bonusBurnMode || this.burnHidden) {
      this.burnBtn.classList.remove('drop-ready', 'drop-hover');
      return;
    }
    this.burnBtn.classList.toggle('drop-ready', state !== null);
    this.burnBtn.classList.toggle('drop-hover', state === 'hover');
    if (state !== null) this.burnBtn.disabled = false;
  }

  scoreAnchor(): { x: number; y: number } {
    const r = this.score.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
}

/**
 * Число формулы не шире своей ячейки (CQ.10): «27 774» в ячейке очков ужимается шрифтом,
 * а не выдавливает плашку за край лотка. Каждый раз — от размера из стилей.
 */
function fitCalc(el: HTMLElement): void {
  el.style.fontSize = '';
  const cell = el.parentElement;
  if (!cell) return;
  const room = cell.clientWidth - parseFloat(getComputedStyle(cell).paddingLeft) - parseFloat(getComputedStyle(cell).paddingRight);
  // Запас 2 px: дробные ширины цифр и разрядка иначе вылезают на пиксель-другой
  const fit = room - 2;
  if (fit <= 0 || el.scrollWidth <= fit) return;
  const size = parseFloat(getComputedStyle(el).fontSize);
  el.style.fontSize = `${Math.max(12, Math.floor(size * (fit / el.scrollWidth)))}px`;
}

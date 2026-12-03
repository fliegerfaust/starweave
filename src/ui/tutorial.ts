import type { App } from '@/game/app';
import { saveProfile } from '@/meta/profile';
import { t } from '@/i18n';
import { h } from './dom';
import { withMentor } from './mentor';
import { actionText } from './rich';
import { hasPendingInfoToast } from './widgets';

export type TutorialStep =
  | 'place'
  | 'fillLine'
  | 'combos'
  | 'cross'
  | 'target'
  | 'burn'
  | 'shop'
  | 'shopSimple'
  | 'shopSimpleLook'
  | 'boss'
  | 'routes'
  | 'onbRow'
  | 'onbPrepCross'
  | 'onbCross';

const queue: TutorialStep[] = [];
let current: HTMLElement | null = null;
let ring: HTMLElement | null = null;
let thread: SVGSVGElement | null = null;
let waitToast = 0;
/** Подсказки, которые ждут, пока закроется окно поверх экрана: окно откладывает их, а не теряет (GL.6). */
const deferred: TutorialStep[] = [];
let coachApp: App | null = null;

/** Открыто окно; закрывающееся (ещё 180 мс в DOM) не в счёт. */
const modalOpen = (): boolean => !!document.querySelector('.modal-backdrop:not(.closing)');

function defer(step: TutorialStep): void {
  if (!deferred.includes(step)) deferred.push(step);
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Где на ночи небо и рука (CSS px): плашка встаёт в просвет между ними, нить ведёт к цели. */
export interface CoachDock {
  handTop: number;
  boardBottom: number;
  board: Box;
  hand: Box;
  cellRect?: (cell: number) => Box | null;
}
let dock: (() => CoachDock | null) | null = null;
let coachCell: number | null = null;

/** Экран ночи сообщает, где рука и небо; без него — Обсерватория и карта главы. */
export function setCoachDock(fn: (() => CoachDock | null) | null): void {
  dock = fn;
}

const box = (sel: string): Box | null => {
  const el = document.querySelector(sel);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
};

/** Общая рамка нескольких элементов: звёзды развилки обводятся одной рамкой с подписями. */
const unionBox = (sel: string): Box | null => {
  const rs = [...document.querySelectorAll(sel)].map((el) => el.getBoundingClientRect()).filter((r) => r.width);
  if (!rs.length) return null;
  const x = Math.min(...rs.map((r) => r.left));
  const y = Math.min(...rs.map((r) => r.top));
  // Подпись под звездой висит ниже её кружка — рамка захватывает и её
  const lbl = [...document.querySelectorAll(`${sel} .sm-lbl`)].map((el) => el.getBoundingClientRect().bottom);
  const bottom = Math.max(...rs.map((r) => r.bottom), ...lbl);
  return { x, y, w: Math.max(...rs.map((r) => r.right)) - x, h: bottom - y };
};

/** Цель подсказки: о чём она говорит — то и обводим рамкой, к тому ведём нить. */
function targetOf(step: TutorialStep): Box | null {
  const d = dock?.();
  switch (step) {
    case 'place': return d?.hand ?? null;
    case 'fillLine':
    case 'cross': return d?.board ?? null;
    case 'target': return box('.hud-score-wrap');
    case 'combos': return box('.hud .icon-btn.q');
    case 'burn': return box('.burn-btn');
    case 'shop': return box('.owned-omens');
    case 'shopSimple':
    case 'shopSimpleLook': return box('[data-shop="omens"] .ware-list') ?? box('[data-shop="omens"]');
    case 'boss': return box('.map-node.eclipse .map-star') ?? box('.map-node.eclipse');
    case 'routes': return unionBox('.sm-star.open');
    case 'onbRow':
    case 'onbPrepCross':
    case 'onbCross': return d?.cellRect?.(coachCell ?? (step === 'onbCross' ? 3 : 15)) ?? d?.board ?? null;
  }
}

/**
 * Подсказка первых забегов — «Нить» (RD.12, выбор Дениса): тёмная плашка с латунной кромкой
 * и тихим «Понятно», цель — в дышащей золотой рамке, от плашки к цели бежит золотая нить.
 * Экран не затемняется, плашка цель не закрывает. Один раз за всё время, в первых забегах.
 * Пока открыто окно, подсказки не показываются: окно важнее.
 */
export function coach(app: App, step: TutorialStep, cell?: number): void {
  // Развилки (ON.1) открываются позже; онбординг-шаги и 1-я Обсерватория управляются своими экранами
  const isOnb = step.startsWith('onb');
  const firstRuns = step !== 'routes' && step !== 'shopSimple' && step !== 'shopSimpleLook' && !isOnb;
  if (app.run?.tutorial || (firstRuns && (app.profile.tutorialFinished || app.profile.runs >= 3)) || (!isOnb && app.profile.tutorial.includes(step))) return;
  if (current?.dataset.step === step && (!isOnb || cell === undefined || cell === coachCell)) return;
  if (cell !== undefined) coachCell = cell;
  if (isOnb && current) dismissCoach();
  coachApp = app;
  // Окно поверх экрана: подсказка подождёт его закрытия. Раньше она терялась — в Обсерватории
  // её прятало закрывающееся окно итогов и следом дар ночи, и видна она была только со 2-го захода
  if (modalOpen()) {
    defer(step);
    return;
  }
  // Тост или баннер открытия (достижение, созвездие, миф): плашка ждёт своей очереди, чтобы глаза не разбегались
  const bannerBusy = !!document.querySelector('#ui .toast:not(.out), #ui .discovery:not(.out)') || hasPendingInfoToast();
  if (!current && bannerBusy) {
    if (!queue.includes(step)) queue.push(step);
    clearTimeout(waitToast);
    // Вся очередь заново и по порядку: первая встанет (или снова подождёт), остальные — за ней
    waitToast = window.setTimeout(() => queue.splice(0).forEach((s) => coach(app, s)), 300);
    return;
  }
  if (current) {
    if (!queue.includes(step)) queue.push(step);
    return;
  }
  const ok = h('button.coach-ok', { type: 'button' }, t('tutorial.gotIt'));
  ok.addEventListener('click', () => dismiss(app, step));
  const el = h('div.coach', { attrs: { role: 'status', 'aria-live': 'polite' } }, [withMentor(h('div.coach-text', null, actionText(t(`tutorial.${step}`)))), ok]);
  el.dataset.step = step;
  ring = h('div.coach-ring', { attrs: { 'aria-hidden': 'true' } });
  thread = document.createElementNS(SVG, 'svg');
  thread.setAttribute('class', 'coach-thread');
  thread.setAttribute('aria-hidden', 'true');
  document.getElementById('ui')!.append(ring, thread, el);
  current = el;
  // Развилку игрок может выбрать, не нажав «Понятно», — подсказка всё равно была показана
  if (step === 'routes') {
    app.profile.tutorial.push(step);
    saveProfile(app.profile);
  }
  layoutCoach();
  // Экран мог ещё раскладываться (шрифты, карта главы) — уточняем место чуть позже
  setTimeout(layoutCoach, 450);
}

const SVG = 'http://www.w3.org/2000/svg';

/** Место плашки, рамка и нить — пересчитываются при повороте и смене размера. */
export function layoutCoach(): void {
  const el = current;
  if (!el || !ring || !thread) return;
  const step = el.dataset.step as TutorialStep;
  const target = targetOf(step);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const landscape = document.body.classList.contains('landscape');
  const d = dock?.();
  el.style.top = '';
  el.style.bottom = '';
  el.style.left = '';
  el.style.width = '';
  el.style.transform = '';
  const h = el.offsetHeight;
  const hit = (top: number) => !!target && top < target.y + target.h + 6 && top + h > target.y - 6;
  const overlaps = (ax: number, ay: number, aw: number, ah: number, r: Box | null, pad = 6) =>
    !!r && ax < r.x + r.w + pad && ax + aw > r.x - pad && ay < r.y + r.h + pad && ay + ah > r.y - pad;
  let top = 0;
  if (landscape && d) {
    // Ландшафт: левая колонка под рамой HUD (не под всей .hud с созвездиями) и не ниже кнопок
    const hud = box('.hud-frame') ?? box('.hud');
    const rawTop = (hud ? hud.y + hud.h : 60) + 10;
    const acts = box('.actions');
    const maxBottom = acts ? acts.y - 8 : vh - 10;
    top = Math.max(safeInset('top') + 8, Math.min(rawTop, maxBottom - h));
  } else if (d) {
    const hud = box('.hud');
    const frame = box('.hud-frame') ?? hud;
    const acts = box('.actions');
    const gap = d.handTop - h - 10;
    const belowHud = Math.max((hud ? hud.y + hud.h : 0) + 6, d.board.y + 4);
    const maxBottom = Math.min(d.handTop, acts ? acts.y : d.handTop) - 8;
    const aboveHand = maxBottom - h;
    const frameBottom = frame ? frame.y + frame.h + 6 : safeInset('top') + 4;
    // Сначала зазор под доской; на тесном портрете не накрываем табло .hud-frame, пока есть место на поле вдали от цели
    if (gap >= d.boardBottom + 4 && !hit(gap)) top = gap;
    else if (belowHud + h <= maxBottom && !hit(belowHud)) top = belowHud;
    else if (aboveHand >= frameBottom && !hit(aboveHand)) top = aboveHand;
    else if (target && hud && target.y < hud.y + hud.h) top = belowHud;
    else top = Math.max(safeInset('top') + 4, hud ? hud.y + hud.h - h : 8);
  } else if (step === 'routes' && target) {
    // Развилка: плашка по центру над её звёздами (на ПК и в ландшафте карта не посередине
    // окна), а нет места сверху — под ними. Панель выбора сбоку она не закрывает
    const side = box('.sm-side');
    const right = side && side.x > target.x + target.w ? side.x - 12 : vw - 8;
    const w = Math.min(360, vw - 32, right - 8);
    const cx = Math.min(Math.max(target.x + target.w / 2, 8 + w / 2), right - w / 2);
    el.style.width = `${Math.round(w)}px`;
    el.style.left = `${Math.round(cx)}px`;
    el.style.transform = 'translateX(-50%)';
    const head = box('.map-top');
    const lo = (head ? head.y + head.h : safeInset('top')) + 8;
    const above = target.y - el.offsetHeight - 18;
    top = above >= lo ? above : target.y + target.h + 18;
  } else {
    // Обсерватория и карта главы: подальше от цели и в 2-колоночной лавке не перекрываем соседнюю колонку товаров
    const head = box('.shop-top, .map-top');
    const foot = box('.shop-actions, .map-dock');
    const omens = box('[data-shop="omens"]');
    const items = box('[data-shop="items"]');
    const twoColShop = !!(box('.shop') && omens && items && items.x > omens.x + omens.w - 20);
    if (twoColShop) {
      const owned = box('.shop-owned');
      const btns = unionBox('.shop-actions .btn') ?? foot;
      const goodsBottom = Math.max(omens.y + omens.h, items.y + items.h);
      const safeBot = vh - safeInset('bottom') - 6;
      let placed = false;
      // 1) Свободное пространство слева от кнопок Обсерватории (ПК / Пикабу — не закрывает ни полки, ни Знамения)
      const leftBase = Math.max(14, omens.x);
      if (btns && btns.x - leftBase - 18 >= 260) {
        const wSide = Math.min(360, btns.x - leftBase - 18);
        el.style.width = `${Math.round(wSide)}px`;
        const hSide = el.offsetHeight;
        const leftSide = Math.max(leftBase, btns.x - wSide - 18);
        const minTop = (owned ? owned.y + owned.h : goodsBottom) + 6;
        const maxTop = safeBot - hSide;
        const candTop = Math.min(Math.max(goodsBottom + 8, minTop), Math.max(goodsBottom + 8, maxTop));
        if (
          candTop + hSide <= safeBot
          && !overlaps(leftSide, candTop, wSide, hSide, omens)
          && !overlaps(leftSide, candTop, wSide, hSide, items)
          && !overlaps(leftSide, candTop, wSide, hSide, btns)
          && !overlaps(leftSide, candTop, wSide, hSide, target)
        ) {
          el.style.left = `${Math.round(leftSide)}px`;
          el.style.transform = 'none';
          top = candTop;
          placed = true;
        }
      }
      const wWide = Math.min(480, vw - 24);
      if (!placed) {
        el.style.width = `${Math.round(wWide)}px`;
        const hWide = el.offsetHeight;
        const belowFoot = btns ? btns.y + btns.h + 10 : vh;
        // 2) Под нижней панелью кнопок, если помещается над нижним краем
        if (btns && belowFoot + hWide <= safeBot) {
          el.style.left = `${Math.round((vw - wWide) / 2)}px`;
          el.style.transform = 'none';
          top = belowFoot;
          placed = true;
        }
        // 3) В зазоре между верхними полками товаров и кнопками (ландшафт телефона)
        if (!placed && btns && btns.y - goodsBottom >= hWide + 8) {
          el.style.left = `${Math.round((vw - wWide) / 2)}px`;
          el.style.transform = 'none';
          top = Math.round((goodsBottom + btns.y - hWide) / 2);
          placed = true;
        }
      }
      if (!placed) {
        el.style.width = '';
        top = foot ? foot.y - el.offsetHeight - 12 : Math.max(safeInset('top') + 10, goodsBottom + 8);
      }
    } else {
      // В Обсерватории сверху товары — плашка сначала пробует место над кнопками
      const low = step !== 'shop' && !!target && target.y + target.h / 2 > vh / 2;
      top = low ? (head ? head.y + head.h + 10 : safeInset('top') + 10) : (foot ? foot.y - h - 12 : vh - h - 16 - safeInset('bottom'));
      if (hit(top)) top = low ? (foot ? foot.y - h - 12 : vh - h - 16) : (head ? head.y + head.h + 10 : 10);
      // Низкий экран (телефон в ландшафте на карте главы): цель посередине, уводим плашку вбок
      if (target && hit(top)) {
        const w = el.offsetWidth;
        const left = target.x + target.w / 2 > vw / 2 ? target.x - w - 18 : target.x + target.w + 18;
        if (left >= 8 && left + w <= vw - 8) {
          el.style.left = `${Math.round(left)}px`;
          el.style.transform = 'none';
          const lo = head ? head.y + head.h + 10 : safeInset('top') + 10;
          const hi = (foot ? foot.y - 12 : vh - 16) - h;
          top = Math.min(Math.max(target.y + target.h / 2 - h / 2, lo), Math.max(lo, hi));
        }
      }
    }
  }
  el.style.top = `${Math.round(top)}px`;
  el.style.bottom = 'auto';
  if (!target) {
    ring.classList.remove('on');
    thread.replaceChildren();
    return;
  }
  const pad = step === 'combos' || step === 'boss' ? 4 : 6;
  Object.assign(ring.style, { left: `${target.x - pad}px`, top: `${target.y - pad}px`, width: `${target.w + pad * 2}px`, height: `${target.h + pad * 2}px` });
  ring.classList.toggle('round', step === 'combos' || step === 'boss');
  ring.classList.add('on');
  const b = el.getBoundingClientRect();
  const t0 = { x: target.x - pad, y: target.y - pad, w: target.w + pad * 2, h: target.h + pad * 2 };
  let path: string;
  let end: { x: number; y: number };
  if (b.right < t0.x) {
    const sy = b.top + b.height / 2;
    end = { x: t0.x - 2, y: t0.y + t0.h / 2 };
    path = `M${b.right} ${sy} C ${b.right + 60} ${sy}, ${end.x - 60} ${end.y}, ${end.x} ${end.y}`;
  } else if (b.left > t0.x + t0.w) {
    const sy = b.top + b.height / 2;
    end = { x: t0.x + t0.w + 2, y: t0.y + t0.h / 2 };
    path = `M${b.left} ${sy} C ${b.left - 60} ${sy}, ${end.x + 60} ${end.y}, ${end.x} ${end.y}`;
  } else {
    const below = b.top >= t0.y + t0.h;
    const sx = b.left + b.width / 2;
    const sy = below ? b.top : b.bottom;
    end = { x: Math.min(Math.max(sx, t0.x + 14), t0.x + t0.w - 14), y: below ? t0.y + t0.h + 2 : t0.y - 2 };
    const mid = (sy + end.y) / 2;
    path = `M${sx} ${sy} C ${sx} ${mid}, ${end.x} ${mid}, ${end.x} ${end.y}`;
  }
  thread.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', path);
  const dot = document.createElementNS(SVG, 'circle');
  dot.setAttribute('cx', String(end.x));
  dot.setAttribute('cy', String(end.y));
  dot.setAttribute('r', '3.5');
  thread.replaceChildren(p, dot);
}
window.addEventListener('resize', () => requestAnimationFrame(layoutCoach));

/** Safe area в px: `--safe-top` — это env()/calc(var()), строкой не прочесть — меряем. */
function safeInset(side: 'top' | 'bottom'): number {
  const probe = h('div', { style: `position: fixed; visibility: hidden; pointer-events: none; height: var(--safe-${side}, 0px)` });
  document.body.append(probe);
  const px = probe.getBoundingClientRect().height;
  probe.remove();
  return px;
}

/** Подсказка устарела (игрок уже сделал то, о чём она) — убрать из очереди. */
export function dropCoach(...steps: TutorialStep[]): void {
  for (const s of steps) {
    const i = queue.indexOf(s);
    if (i >= 0) queue.splice(i, 1);
    const d = deferred.indexOf(s);
    if (d >= 0) deferred.splice(d, 1);
  }
}

/** Автоматически закрыть текущую подсказку после действия игрока (ONB.3). */
export function dismissCoach(...steps: TutorialStep[]): void {
  if (steps.length) dropCoach(...steps);
  if (!current) return;
  const active = current.dataset.step as TutorialStep;
  if (steps.length && !steps.includes(active)) return;
  if (coachApp && !active.startsWith('onb') && !coachApp.profile.tutorial.includes(active)) {
    coachApp.profile.tutorial.push(active);
    saveProfile(coachApp.profile);
  }
  const parts = [current, ring, thread];
  parts.forEach((p) => p?.classList.add('out'));
  setTimeout(() => parts.forEach((p) => p?.remove()), 200);
  current = null;
  ring = null;
  thread = null;
  const next = queue.shift();
  if (next && coachApp) setTimeout(() => coach(coachApp!, next), 250);
}

// Открылось окно — плашку убираем, чтобы она не висела поверх него, и показываем её снова,
// когда окно закроется: неотвеченная подсказка и очередь ждут (GL.6)
document.addEventListener('starweave:modal', () => {
  const waiting = [...(current ? [current.dataset.step as TutorialStep] : []), ...queue];
  clearCoach();
  waiting.forEach(defer);
});
document.addEventListener('starweave:modal-closed', () => {
  if (modalOpen() || !coachApp || !deferred.length) return;
  const app = coachApp;
  deferred.splice(0).forEach((step) => coach(app, step));
});

function dismiss(app: App, step: TutorialStep): void {
  if (!app.profile.tutorial.includes(step)) app.profile.tutorial.push(step);
  saveProfile(app.profile);
  current?.classList.add('out');
  const parts = [current, ring, thread];
  parts.forEach((p) => p?.classList.add('out'));
  setTimeout(() => parts.forEach((p) => p?.remove()), 200);
  current = null;
  ring = null;
  thread = null;
  const next = queue.shift();
  if (next) setTimeout(() => coach(app, next), 250);
}

export function clearCoach(): void {
  clearTimeout(waitToast);
  current?.remove();
  ring?.remove();
  thread?.remove();
  current = null;
  ring = null;
  thread = null;
  queue.length = 0;
  deferred.length = 0;
}

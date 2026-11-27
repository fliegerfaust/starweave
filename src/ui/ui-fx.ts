import type { App } from '@/game/app';
import { t } from '@/i18n';
import { h } from './dom';
import { sceneRibbon } from './scene-window';
import { button, toast } from './widgets';

/**
 * AAA шейдерные и тактильные анимации интерфейса (FX.6):
 * Использует настоящий WebGL2-слой `GlFx` поверх окон (`setOverlay(true)`) для вспышек,
 * комет Лучей, ударных колец и сцены раскрытия наград, с мягким CSS-фоллбэком без WebGL2
 * и полным уважением `reduceMotion` / `.calm`.
 */

export type UiPoint = { x: number; y: number };

const isCalm = (app: App): boolean =>
  app.settings.reduceMotion
  || document.documentElement.classList.contains('calm')
  || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Координаты центра элемента на экране до возможной перерисовки DOM. */
export function pointOf(el: HTMLElement | null | undefined): UiPoint | null {
  if (!el || !el.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function resolvePoint(target: HTMLElement | UiPoint | null | undefined): UiPoint {
  if (!target) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  if ('x' in target) return target;
  return pointOf(target) ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

function getGl(app: App) {
  const gl = app.svc.world.res.gl;
  if (!gl || !gl.ensureReady()) return null;
  gl.setOverlay(true);
  gl.setLook('nova');
  return gl;
}

/** Короткий CSS-импульс на случай выключенного WebGL2 (никаких тяжёлых фильтров). */
function fallbackPulse(pt: UiPoint, color = '#f6c25b', size = 64): void {
  const host = document.getElementById('ui') ?? document.body;
  const ring = h('i.fx-ui-ring', {
    style: `left:${Math.round(pt.x)}px;top:${Math.round(pt.y)}px;--sz:${size}px;--c:${color}`,
    attrs: { 'aria-hidden': 'true' },
  });
  host.append(ring);
  window.setTimeout(() => ring.remove(), 480);
}

const OWN_FX_SELECTOR = '.atl-pick, .atl-cat, .atl-item, .sp-tab, .sp-cell, .sp-milestone, .sp-rays-help-btn, .sp-qbtn, .sp-qswap, .sp-arrow, .menu-path, .shop-rw-reroll, .gift-reroll, .stage-replay, .claim-ok';
const GLOBAL_FX_SELECTOR = '.btn, .menu-link, .lib-row, .seg, .icon-btn, .st-link, .st-tg, .st-seg button';

/**
 * Глобальный тактильный отклик интерфейса (FX.7):
 * Мягкая звёздная WebGL2-искра на нажатиях базовых кнопок и ссылок по всей игре
 * без двойного срабатывания на элементах со своим эффектом.
 */
export function installGlobalUiFx(app: App, root: HTMLElement): void {
  root.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.closest(OWN_FX_SELECTOR)) return;
    const btn = target.closest<HTMLElement>(GLOBAL_FX_SELECTOR);
    if (!btn || (btn as HTMLButtonElement).disabled) return;
    uiTapBurst(app, btn, { radius: 34, sparks: 10, haptic: 'tap' });
  }, { capture: true, passive: true });
}

/**
 * Тактильная звёздная искра на значимом клике (вкладка, выбор набора, примерка, кнопка действия).
 */
export function uiTapBurst(
  app: App,
  target: HTMLElement | UiPoint | null,
  opts: { color?: string; radius?: number; sparks?: number; haptic?: 'tap' | 'select' | 'ignite' } = {},
): void {
  app.svc.haptics.play(opts.haptic ?? 'select');
  if (isCalm(app) || !target) return;
  const pt = resolvePoint(target);
  const color = opts.color ?? '#f6c25b';
  const radius = opts.radius ?? 46;
  const gl = getGl(app);
  if (gl) {
    gl.glint(pt, radius, color, 0.34, 0.72);
    gl.sparks(pt, { x: 16, y: 16 }, opts.sparks ?? 16, color, 0.5, 4.2, 0.6);
  } else {
    fallbackPulse(pt, color, radius);
  }
}

export interface CrossGeometry {
  x: number;
  y: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  radius: number;
}

/**
 * Настоящий WebGL2-удар Вспышки Креста поверх сцены Примерочной точно по осям карты ×2.
 */
export function uiCrossImpact(
  app: App,
  stageEl: HTMLElement | null,
  primary: string,
  secondary: string,
  geom?: CrossGeometry | null,
): void {
  app.svc.haptics.play('cross');
  if (isCalm(app) || (!stageEl && !geom)) return;
  let cx: number;
  let cy: number;
  let hLine: UiPoint[];
  let vLine: UiPoint[];
  let reach: number;
  if (geom) {
    cx = geom.x;
    cy = geom.y;
    hLine = [{ x: geom.left, y: cy }, { x: geom.right, y: cy }];
    vLine = [{ x: cx, y: geom.top }, { x: cx, y: geom.bottom }];
    reach = geom.radius;
  } else {
    const r = stageEl!.getBoundingClientRect();
    if (!r.width || !r.height) return;
    cx = r.left + r.width / 2;
    cy = r.top + r.height * 0.42;
    reach = Math.min(r.width, r.height) * 0.42;
    hLine = [{ x: cx - reach, y: cy }, { x: cx + reach, y: cy }];
    vLine = [{ x: cx, y: cy - reach * 0.88 }, { x: cx, y: cy + reach * 0.88 }];
  }
  const gl = getGl(app);
  if (gl) {
    const t1 = gl.thread(hLine, primary, 0.24, 14);
    const t2 = gl.thread(vLine, secondary, 0.24, 14);
    window.setTimeout(() => {
      t1.fade(0.42);
      t2.fade(0.42);
    }, 340);
    gl.ring({ x: cx, y: cy }, reach * 1.12, primary, 0.68, 0.92);
    gl.ring({ x: cx, y: cy }, reach * 0.8, secondary, 0.55, 0.75);
    gl.glint({ x: cx, y: cy }, reach * 1.0, '#ffffff', 0.45, 1.05);
    gl.sparks({ x: cx, y: cy }, { x: reach * 0.28, y: reach * 0.28 }, 46, primary, 0.95, 5, 1.05);
    gl.sparks({ x: cx, y: cy }, { x: reach * 0.28, y: reach * 0.28 }, 34, secondary, 0.88, 4.6, 0.95);
  } else {
    fallbackPulse({ x: cx, y: cy }, primary, Math.round(reach * 1.4));
  }
}

/**
 * Вспышка при надевании косметики в Примерочной.
 */
export function uiWearBurst(app: App, stageEl: HTMLElement | null): void {
  app.svc.audio.bell(5);
  app.svc.haptics.play('select');
  if (isCalm(app) || !stageEl) return;
  const pt = resolvePoint(stageEl);
  const gl = getGl(app);
  if (gl) {
    gl.ring(pt, 120, '#ffe6a8', 0.62, 0.88);
    gl.glint(pt, 96, '#ffe6a8', 0.42, 0.9);
    gl.sparks(pt, { x: 46, y: 36 }, 38, '#f6c25b', 0.85, 4.8, 0.95);
  } else {
    fallbackPulse(pt, '#ffe6a8', 110);
  }
}

/**
 * Волна звёздной пыли при бесплатном обновлении прилавка Обсерватории или карт Дара ночи.
 */
export function uiRerollWave(app: App, areaEl: HTMLElement | null): void {
  app.svc.haptics.play('ignite');
  if (isCalm(app) || !areaEl) return;
  const r = areaEl.getBoundingClientRect();
  const pt = { x: r.left + r.width / 2, y: r.top + Math.min(r.height * 0.45, 160) };
  const gl = getGl(app);
  if (gl) {
    gl.ring(pt, Math.min(200, r.width * 0.45), '#7fe0ff', 0.65, 0.85);
    gl.glint(pt, 88, '#ffe6a8', 0.38, 0.85);
    gl.sparks(pt, { x: Math.min(130, r.width * 0.36), y: 40 }, 42, '#ffe6a8', 0.85, 4.5, 0.85);
  } else {
    fallbackPulse(pt, '#7fe0ff', 130);
  }
}

/**
 * Живой перелёт Звёздных лучей (WebGL2-кометы) от задания / серии к полосе прогресса Звёздного пути.
 */
export function uiRaysFlight(
  app: App,
  fromEl: HTMLElement | UiPoint | null,
  toBarEl: HTMLElement | null,
  opts: { rays?: number; leveledUp?: boolean } = {},
): void {
  app.svc.haptics.play('count');
  if (isCalm(app) || !toBarEl) return;
  const from = resolvePoint(fromEl);
  const br = toBarEl.getBoundingClientRect();
  const fill = toBarEl.querySelector<HTMLElement>('i');
  const fillW = fill ? fill.getBoundingClientRect().width : br.width * 0.5;
  const to = { x: br.left + Math.max(16, Math.min(br.width - 8, fillW)), y: br.top + br.height / 2 };
  const count = Math.min(5, Math.max(3, Math.ceil((opts.rays ?? 40) / 22)));
  const gl = getGl(app);
  if (gl) {
    for (let i = 0; i < count; i++) {
      const delay = i * 70;
      const jitter = { x: from.x + (i - (count - 1) / 2) * 14, y: from.y + (i % 2 ? -6 : 6) };
      window.setTimeout(() => {
        const g = getGl(app);
        if (!g) return;
        g.comet(jitter, to, i % 2 === 0 ? '#ffe6a8' : '#f6c25b', 0.34, 16);
      }, delay);
      window.setTimeout(() => {
        const g = getGl(app);
        if (!g) return;
        g.glint(to, 48, '#ffe6a8', 0.32, 0.85);
        g.sparks(to, { x: 24, y: 8 }, 16, '#ffe6a8', 0.58, 4.2, 0.7);
        app.svc.audio.count(i + 2, 'gold');
        toBarEl.classList.remove('fx-bar-hit');
        void toBarEl.offsetWidth;
        toBarEl.classList.add('fx-bar-hit');
      }, delay + 310);
    }
    if (opts.leveledUp) {
      window.setTimeout(() => {
        const g = getGl(app);
        if (!g) return;
        g.ring(to, 130, '#ffe6a8', 0.78, 1);
        g.sparks(to, { x: 48, y: 16 }, 56, '#f6c25b', 1.05, 5, 1.15);
        app.svc.audio.bell(7);
        app.svc.haptics.play('success');
      }, count * 70 + 340);
    }
  } else {
    fallbackPulse(to, '#ffe6a8', 90);
  }
}

/**
 * Праздничная вспышка на полосе Лучей в итогах забега при докрутке.
 */
export function uiOverRaysSpark(app: App, barEl: HTMLElement | null): void {
  if (isCalm(app) || !barEl) return;
  const br = barEl.getBoundingClientRect();
  if (!br.width) return;
  const fill = barEl.querySelector<HTMLElement>('i');
  const fw = fill ? fill.getBoundingClientRect().width : br.width * 0.5;
  const pt = { x: br.left + Math.max(18, Math.min(br.width - 10, fw)), y: br.top + br.height / 2 };
  const gl = getGl(app);
  if (gl) {
    gl.glint(pt, 62, '#ffe6a8', 0.45, 0.9);
    gl.sparks(pt, { x: 28, y: 10 }, 28, '#f6c25b', 0.78, 4.5, 0.8);
  }
}

export interface ClaimCeremonyOptions {
  kicker: string;
  title: string;
  sub?: string;
  thumbs: HTMLElement[];
  fromEl?: HTMLElement | UiPoint | null;
  major?: boolean;
}

/**
 * AAA-сцена раскрытия полученной награды / купленного набора (FX.6):
 * Комета из кнопки → вспышка сверхновой WebGL2 в центре → торжественное появление трофея
 * с латунным ореолом, лентой названия и закрытием в один тап.
 * При `reduceMotion` или в автоматических тестах (`navigator.webdriver`) не блокирует экран.
 */
export function playClaimCeremony(app: App, opts: ClaimCeremonyOptions): Promise<void> {
  if (isCalm(app) || navigator.webdriver) {
    toast(opts.title, 'info');
    return Promise.resolve();
  }
  const center: UiPoint = { x: window.innerWidth / 2, y: window.innerHeight * 0.44 };
  const from = opts.fromEl ? resolvePoint(opts.fromEl) : center;
  const gl = getGl(app);

  app.svc.haptics.play('ignite');
  if (gl && opts.fromEl) {
    gl.ring(from, 76, '#f6c25b', 0.45, 0.85);
    gl.comet(from, center, '#ffe6a8', 0.28, 20);
  }

  const shownThumbs = opts.thumbs.slice(0, 4);
  const trophyBox = h(`div.claim-trophies${shownThumbs.length > 1 ? '.multi' : ''}`, null, [
    h('i.claim-halo', { attrs: { 'aria-hidden': 'true' } }),
    h('div.claim-items', null, shownThumbs),
  ]);

  let resolve!: () => void;
  const done = new Promise<void>((r) => (resolve = r));
  let closed = false;

  const finish = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    layer.classList.add('out');
    window.setTimeout(() => {
      layer.remove();
      resolve();
    }, 200);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      finish();
    }
  };

  const okBtn = button(t('sp.claimContinue'), finish, { className: 'claim-ok' });
  const card = h('div.claim-card', null, [
    trophyBox,
    sceneRibbon(opts.kicker, opts.title),
    opts.sub ? h('p.claim-sub', null, opts.sub) : null,
    okBtn,
  ]);
  const layer = h('div.claim-scene', {
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title },
  }, card);

  layer.addEventListener('click', (e) => {
    if (e.target === layer) finish();
  });
  window.addEventListener('keydown', onKey);

  const host = document.getElementById('ui') ?? document.body;
  host.append(layer);
  const burstCenter = pointOf(trophyBox) ?? center;

  window.setTimeout(() => {
    if (closed) return;
    const g = getGl(app);
    if (g) {
      g.setLook('nova');
      const r = opts.major ? 225 : 185;
      g.finale(burstCenter, r, '#f6c25b', opts.major ? 1 : 0.82);
      g.ring(burstCenter, r * 0.92, '#ffe6a8', 0.85, 0.95);
      g.sparks(burstCenter, { x: 40, y: 40 }, opts.major ? 105 : 70, '#ffe6a8', 1.3, 5.2, 1.3);
      g.sparks(burstCenter, { x: 34, y: 34 }, opts.major ? 56 : 36, '#7fe0ff', 1.15, 4.6, 1.1);
    } else {
      fallbackPulse(burstCenter, '#ffe6a8', 180);
    }
    if (opts.major) app.svc.audio.win();
    else app.svc.audio.bell(6);
    app.svc.haptics.play('success');
    layer.classList.add('on');
    okBtn.focus({ preventScroll: true });
  }, opts.fromEl ? 150 : 20);

  return done;
}

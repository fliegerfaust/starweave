import { clearCardCache } from '@/art/card';
import { simulateCanvasLoss, watchCanvasLife } from '@/engine/canvas-life';
import { clearSigilCache } from '@/art/sigil';
import type { RunState } from '@/core/types';
import { Synth } from '@/engine/audio';
import { Haptics } from '@/engine/haptics';
import { World } from '@/engine/ecs';
import { PointerInput } from '@/engine/input';
import { Renderer } from '@/engine/renderer';
import { Tweener } from '@/engine/tween';
import { setLang } from '@/i18n';
import { loadProfile, type Profile } from '@/meta/profile';
import { SPEEDS, loadSettings, saveSettings, type Settings } from '@/meta/settings';
import { restoreFromCloud } from '@/meta/cloud-restore';
import { KEYS, storage } from '@/meta/storage';
import { h } from '@/ui/dom';
import { hasOpenWindow, setUiSound } from '@/ui/widgets';
import { installGlobalUiFx } from '@/ui/ui-fx';
import { Drawable, Layer, Lifetime, Particle, Transform, transform } from './components';
import type { ImpactKind, Resources, Services } from './context';
import type { FxLevel } from './night/fx-guard';
import { GlFx } from './night/gl-fx';
import { isLandscape } from './layout';
import { Starfield } from './starfield';
import { parseStartParam, type Challenge } from './challenge';
import { initAnalytics, measureFps, track } from '@/analytics';
import { resolveFeatures, type Features, type Platform } from '@/platform';
import { cameraSystem } from './systems/camera';
import { particleSystem } from './systems/particles';
import { renderSystem } from './systems/render';
import { sendHallSnapshot } from '@/meta/hall-sync';
import { Monetization } from './monetization';
import { handleBack } from './back';
import { warmEffects } from './fx';
import { Router } from './router';
import { RunController } from './run-controller';

export type { Screen } from './router';

/**
 * Корень игры: собирает движок и сервисы, держит настройки и профиль. Остальное — у частей:
 * `router` — экраны, `runs` — забег, сохранения и обучение, `money` — покупки и реклама.
 */
/** `?impact=cosmos` — космический удар из витрины IM.1. */
function impactFromUrl(): ImpactKind {
  return new URLSearchParams(location.search).get('impact') === 'cosmos' ? 'cosmos' : 'none';
}

/** Через столько запусков выключенный слой пробуем снова. */
const FX_RETRY_RUNS = 3;

export class App {
  /** Браузер не дал WebGL2: настройка эффектов не нужна. */
  fxSupported = true;
  private fxWasOff = false;
  readonly svc: Services;
  settings: Settings;
  profile: Profile;
  readonly router: Router;
  readonly runs: RunController;
  readonly money: Monetization;
  /** Переключатели нового поведения площадки (0.7.4); в разработке — ещё и `?ff=`. */
  readonly features: Features;
  private last = performance.now();

  constructor(readonly platform: Platform) {
    this.settings = loadSettings();
    // «Меньше тряски» гасит и анимации интерфейса, а не только тряску поля
    document.documentElement.classList.toggle('calm', this.settings.reduceMotion);
    document.documentElement.classList.toggle('large-text', this.settings.largeText);
    // Язык площадки важнее языка браузера, пока игрок сам его не выбрал
    if (!storage.get(KEYS.settings) && platform.language()) this.settings.lang = platform.language()!;
    setLang(this.settings.lang);
    this.profile = loadProfile();
    // В разработке поверх площадки: VITE_FF (e2e берут старое поведение — `none`), затем `?ff=`
    const ff = [import.meta.env.VITE_FF, new URLSearchParams(location.search).get('ff')].filter(Boolean).join(',');
    this.features = resolveFeatures(platform.features, import.meta.env.DEV ? ff : null);
    const stage = document.getElementById('stage')!;
    const renderer = new Renderer(stage);
    const tweens = new Tweener();
    const res: Resources = {
      renderer,
      tweens,
      camera: { shakeX: 0, shakeY: 0, trauma: 0, zoom: 0, focusX: 0, focusY: 0 },
      time: 0,
      speed: SPEEDS[this.settings.speed] ?? 1,
      reduceMotion: this.settings.reduceMotion,
      dpr: renderer.dpr,
      hold: 0,
      gl: null,
      impact: this.features.cosmicFx || (import.meta.env.DEV && impactFromUrl() === 'cosmos') ? 'cosmos' : 'none',
      crossEffect: { primary: '#ffe6a8', secondary: '#7fe0ff' },
    };
    renderer.onResize(() => res.gl?.resize(renderer.width, renderer.height, renderer.dpr));
    if (res.impact !== 'none') {
      this.retryFx();
      if (this.settings.cosmicFx && (platform.fixedFx || this.settings.fxLevel < 2)) this.startFx(res, stage);
    }
    const world = new World(res);
    world.addSystem(particleSystem).addSystem(cameraSystem).addSystem(renderSystem);
    const starfield = new Starfield();
    starfield.resize(renderer.width, renderer.height, renderer.dpr);
    const updateOrientation = () => document.body.classList.toggle('landscape', isLandscape(renderer.width, renderer.height));
    updateOrientation();
    renderer.onResize(() => {
      updateOrientation();
      starfield.resize(renderer.width, renderer.height, renderer.dpr);
      if (res.dpr !== renderer.dpr) {
        res.dpr = renderer.dpr;
        clearCardCache();
        clearSigilCache();
      }
    });
    const bg = world.create();
    world.add(bg, Transform, transform(0, 0));
    world.add(bg, Drawable, { layer: Layer.Background, z: 0, visible: true, draw: (ctx) => starfield.draw(ctx, res.time) });

    const audio = new Synth();
    // Звучание «Обсерватория» (CQ.7) — только где включено `music`
    audio.voice = this.features.music;
    audio.lite = platform.id === 'android';
    audio.setVolumes(this.settings.sfx, this.settings.music);
    const input = new PointerInput(stage);
    const haptics = new Haptics();
    haptics.enabled = this.settings.haptics;
    renderer.adaptive = this.settings.quality !== 'max';
    this.svc = { world, renderer, tweens, audio, input, starfield, haptics };
    this.money = new Monetization(this);
    this.money.applyCosmetics();

    setUiSound((s) => {
      audio.unlock();
      if (s === 'click') {
        audio.click();
        haptics.play('tap');
      }
      else if (s === 'deny') audio.deny();
      else audio.hover();
    });
    const unlockAudio = () => {
      audio.unlock();
      audio.startMusic();
    };
    window.addEventListener('pointerdown', unlockAudio, { once: false, passive: true });

    const root = h('div.screen-root');
    const uiRoot = document.getElementById('ui')!;
    uiRoot.append(root);
    installGlobalUiFx(this, uiRoot);
    this.router = new Router(this, root);
    this.runs = new RunController(this);
  }

  /** Вызов из ссылки, которым открыли игру: меню покажет его один раз. */
  pendingChallenge: Challenge | null = null;

  /** Текущий забег (владеет им `runs`). */
  get run(): RunState | null {
    return this.runs.run;
  }

  /** Просадка могла быть случайной: каждый третий запуск даём устройству облегчённый слой. */
  private retryFx(): void {
    if (this.settings.fxLevel < 2) return;
    const runs = this.settings.fxOffRuns + 1;
    this.settings = { ...this.settings, fxOffRuns: runs >= FX_RETRY_RUNS ? 0 : runs, fxLevel: runs >= FX_RETRY_RUNS ? 1 : 2 };
    saveSettings(this.settings);
  }

  /** Поднимает слой шейдеров; решения сторожа кадров запоминаются за этим устройством. */
  private startFx(res: Resources, host: HTMLElement): void {
    const { renderer } = res;
    const { fixedFx } = this.platform;
    const level = fixedFx ? (this.settings.fxLevel === 1 ? 1 : 0) : this.settings.fxLevel;
    res.gl = GlFx.create(host, level, (state, value) => {
      if (state === 'lite' || state === 'off') {
        this.settings = { ...this.settings, fxLevel: value as FxLevel };
        saveSettings(this.settings);
      }
      track('fx_layer', { state, ms: state === 'ready' ? value : 0 });
    }, fixedFx);
    if (!res.gl) {
      this.fxSupported = false;
      track('fx_layer', { state: 'none', ms: 0 });
      return;
    }
    res.gl.resize(renderer.width, renderer.height, renderer.dpr);
  }

  /** Один шаг симуляции: твины, небо, системы ECS. */
  tick(dt: number): void {
    const res = this.svc.world.res;
    // Момент удара: время почти стоит, кадры идут, картинка держится на пике
    let step = dt;
    if (res.hold > 0) {
      res.hold = Math.max(0, res.hold - dt);
      step = dt * 0.05;
    }
    res.time += step;
    this.svc.tweens.update(step);
    this.svc.starfield.update(step);
    this.svc.world.update(step);
    const cam = res.camera;
    res.gl?.update(step, dt, cam.shakeX - cam.focusX * cam.zoom, cam.shakeY - cam.focusY * cam.zoom, 1 + cam.zoom);
  }

  /** Отладка: прокрутить время вперёд (вкладка в фоне почти не получает кадров). */
  advance(seconds: number): void {
    for (let t = 0; t < seconds; t += 1 / 60) this.tick(1 / 60);
  }

  /** Когда игрок последний раз касался экрана или клавиш (мс, `performance.now`). */
  private lastInputAt = performance.now();

  /**
   * Покой: ничего не летит и не трясётся, игрок не трогает экран пару секунд. Тогда
   * мерцание неба рисуется через кадр (30 FPS) — телефон меньше греется в меню и на
   * паузе. Любое касание или анимация возвращает полные 60.
   */
  private idle(now: number): boolean {
    const { world, tweens, starfield } = this.svc;
    if (now - this.lastInputAt < 2000 || tweens.active > 0 || !starfield.calm) return false;
    if (world.res.camera.trauma > 0 || world.res.gl?.busy) return false;
    return world.query(Particle).length === 0 && world.query(Lifetime).length === 0;
  }

  start(): void {
    const touch = () => (this.lastInputAt = performance.now());
    for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const) window.addEventListener(type, touch, { passive: true, capture: true });
    let skipped = false;
    const frame = (now: number) => {
      requestAnimationFrame(frame);
      // В покое пропускаем каждый второй кадр; dt копится, мерцание идёт с той же скоростью.
      // Под открытым окном неба почти не видно: в покое не рисуем совсем, иначе каждый кадр
      // заново собирается вся страница, и слабый телефон падает до 25 кадров (APK.10)
      const idle = this.idle(now);
      const gl = this.svc.world.res.gl;
      if (gl) {
        gl.calm = idle;
        gl.rush = !!this.platform.booting;
      }
      if (idle && (!skipped || hasOpenWindow())) {
        skipped = true;
        return;
      }
      skipped = false;
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      const start = performance.now();
      this.tick(dt);
      this.svc.renderer.observeFrame((performance.now() - start) / 1000);
    };
    requestAnimationFrame(frame);
    // Новичок на площадке с `quickStart` попадает сразу в ночь, остальные — в меню
    // Пришёл не впервые — профиль создан в прошлый запуск (Пикабу покажет рекламу при загрузке)
    const p = this.profile;
    const returning = p.firstSeen ? p.firstSeen < performance.timeOrigin : p.runs > 0 || p.tutorialDone;
    void (this.runs.firstLaunch() ? Promise.resolve() : this.router.goMenu()).then(() => this.platform.ready(returning));
    void this.money.refreshPurchases();
    void this.money.loadAdConfig();
  }

  // ─── Настройки ──────────────────────────────────────────────────────────

  /** Игрок снова включил эффекты: даём устройству новый шанс с полным качеством. */
  private applyFx(next: Settings): void {
    const res = this.svc.world.res;
    if (res.impact === 'none') return;
    if (res.gl) res.gl.enabled = next.cosmicFx;
    const stopped = res.gl ? res.gl.level === 2 && next.fxLevel === 0 : next.fxLevel === 0 && this.fxSupported;
    if (!next.cosmicFx || !(this.fxWasOff || stopped)) return;
    next.fxLevel = 0;
    saveSettings(next);
    if (res.gl) res.gl.reset();
    else this.startFx(res, document.getElementById('stage')!);
  }

  applySettings(next: Settings): void {
    const langChanged = next.lang !== this.settings.lang;
    this.fxWasOff = !this.settings.cosmicFx;
    this.settings = next;
    saveSettings(next);
    setLang(next.lang);
    this.svc.audio.setVolumes(next.sfx, next.music);
    this.svc.world.res.speed = SPEEDS[next.speed] ?? 1;
    this.svc.world.res.reduceMotion = next.reduceMotion;
    this.applyFx(next);
    document.documentElement.classList.toggle('calm', next.reduceMotion);
    document.documentElement.classList.toggle('large-text', next.largeText);
    this.svc.haptics.enabled = next.haptics;
    const adaptive = next.quality !== 'max';
    if (adaptive !== this.svc.renderer.adaptive) {
      this.svc.renderer.adaptive = adaptive;
      if (!adaptive) this.svc.renderer.resetQuality();
    }
    if (langChanged) clearSigilCache();
    this.money.applyCosmetics();
  }
}

export async function startGame(platform: Platform): Promise<App> {
  initAnalytics(platform.id);
  // Холсты, выброшенные браузером в фоне, перерисовываются при возврате (BG.1)
  watchCanvasLife((canvases, by) => track('canvas_restore', { canvases, by }));
  await restoreFromCloud(platform);
  const app = new App(platform);
  // Доступ к игре из консоли — только для разработки и e2e (SEC.7)
  if (import.meta.env.DEV) {
    (window as unknown as { starweave: App }).starweave = app;
    (window as unknown as { simulateCanvasLoss: (silent?: boolean) => number }).simulateCanvasLoss = simulateCanvasLoss;
  }
  // Ссылка с вызовом друга или с меткой рекламного источника (`startapp=src_<канал>`)
  const start = parseStartParam(platform.startParam?.());
  app.pendingChallenge = start.challenge ?? null;
  track('app_open', {
    platform: platform.id,
    lang: app.settings.lang,
    returning: app.profile.runs > 0 || app.profile.tutorialDone,
    ...(start.source ? { source: start.source } : {}),
    ...(start.challenge ? { challenge: true } : {}),
  });
  // Заставку держим, пока собираются шейдеры и раздаются первые карты: это самые тяжёлые секунды
  platform.onWarm?.(() => !app.svc.world.res.gl?.building && (!app.run?.tutorial || !!document.querySelector('.tut-bubble.on')) && !!document.querySelector('.screen-root *'));
  app.start();
  if (platform.booting) warmEffects(app.svc.world, app.svc.renderer.width, app.svc.renderer.height);
  platform.onBack?.(() => handleBack(app));
  // Снимок для долей «Зала славы»: у давних игроков он уходит с первого же запуска
  sendHallSnapshot(app.profile);
  // FPS меряем, когда игрок уже в игре, а не на загрузке
  window.setTimeout(() => measureFps(5), 30_000);
  return app;
}

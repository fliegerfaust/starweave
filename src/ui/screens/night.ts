import { currentChoice, type Choice } from '@/core/choices';
import { assertNever } from '@/core/errors';
import { canDoubleReward, canRevive } from '@/core/run';
import { canExtraBurn } from '@/core/night';
import { misorderedOmens } from '@/core/omen-order';
import { COMBO_IDS, type GameEvent, type NightState, type RunState } from '@/core/types';
import type { App, Screen } from '@/game/app';
import { NightScene } from '@/game/night/scene';
import { challengeOf, challengeScore, compareToChallenge, encodeChallenge } from '@/game/challenge';
import { ROUTES_UNLOCK } from '@/core/content/pools';
import { COLLECTIBLE_COMBOS, dailyNumber, isUnlocked } from '@/meta/profile';
import { findsSince } from '@/meta/collection';
import { unclaimedQuestsCount } from '@/meta/quests';
import { hasStarPass, starPathProgress, unclaimedStarPathCount } from '@/meta/star-path';
import { canClaimStreakToday } from '@/meta/streak';
import { track } from '@/analytics';
import { named, num, t } from '@/i18n';
import { h } from '../dom';
import { Hud } from '../hud';
import { showChoice } from '../choice';
import { showTrophyScene } from '../trophy-scene';
import { announceDiscovery, clearDiscovery, whenDiscoveryDone } from '../discovery';
import { clearCoach, coach, dismissCoach, dropCoach, setCoachDock } from '../tutorial';
import { button, confirmDialog, modal, toast, type ModalHandle, withCoin } from '../widgets';
import { shareText } from '../share';
import { showCollection, showCombos, showDeck, showHelp, showSettings } from './common';
import { findMark } from '../find-shelf';
import { icon } from '../icons';
import { featuredStarPathReward, rewardLabel, rewardThumb } from '../reward-thumb';
import { uiOverRaysSpark } from '../ui-fx';
import { hasJourney, journeyCard } from '../journey';
import { chapterChain, lightButton, sceneRibbon, sceneRows, sceneTally, sceneWindow, statsTable } from '../scene-window';

/** Подсказка подготовки к Кресту в 1-й ночи: только если в правом столбце 2 карты и соседний ряд ждёт 1 карту в угол. */
function onboardingPrepCell(n: NightState): number {
  const empty = (c: number) => !n.grid[c] && !n.sealed[c];
  const colFilled = [3, 7, 11, 15].filter((c) => !!n.grid[c] && !n.sealed[c]).length;
  if (colFilled !== 2) return -1;
  if ([0, 1, 2].every((c) => !!n.grid[c]) && empty(3)) return [15, 11, 7].find(empty) ?? -1;
  if ([12, 13, 14].every((c) => !!n.grid[c]) && empty(15)) return [3, 7, 11].find(empty) ?? -1;
  return -1;
}

/** Ночь: HUD + сцена на канвасе + оверлеи награды и конца забега. */
export class NightScreen implements Screen {
  private hud!: Hud;
  private scene: NightScene | null = null;
  private overlay: ModalHandle | null = null;
  private onbCrossDone = false;
  private onbPrepShown = false;
  private onbCrossShown = false;

  constructor(
    private readonly app: App,
    private readonly run: RunState,
  ) {}

  mount(root: HTMLElement): void {
    this.onbCrossDone = false;
    this.onbPrepShown = false;
    this.onbCrossShown = false;
    this.hud = new Hud({
      onMenu: () => this.pause(),
      onGuide: (focus) => this.guide(focus),
      onBurn: () => this.burn(),
      onDeck: () => showDeck(this.run),
    });
    this.hud.mount(root);
    this.hud.sync(this.run);
    // Новичку «?» мягко пульсирует, пока он её не нажмёт: там все созвездия
    const p = this.app.profile;
    const onbFirst = !!this.run.night?.onboarding;
    this.hud.setGuideAttention(!this.run.tutorial && !onbFirst && p.runs < 3 && !p.tutorial.includes('guideSeen'));
    this.hud.setOnboardingMode(onbFirst, onbFirst && this.run.omens.length === 0);
    this.hud.setBurnEnabled(false);

    if (this.run.night) {
      this.scene = new NightScene(this.app.svc, this.run, this.hud, {
        act: (a) => {
          const events = this.app.runs.act(a);
          if (events) {
            if (!this.run.night || this.run.night.result !== 'playing') clearCoach();
            else if (this.run.night.onboarding) dismissCoach('onbRow', 'onbPrepCross', 'onbCross');
          }
          return events;
        },
        onSettled: (events) => this.settled(events),
        onSelect: (i) => {
          this.hud.setBurnEnabled(i !== null && (this.run.night?.burnsLeft ?? 0) > 0);
          const n = this.run.night;
          this.hud.setCardInfo(i !== null && n ? (n.hand[i] ?? null) : null, n?.rules.hideRanks, this.scene?.selectedRect() ?? null);
        },
        wide: this.app.features.wideDesktop,
        flare: this.app.features.brightFlare,
        sparks: !!this.run.onboarding || p.runs < 3,
      });
      this.scene.build();
      const scene = this.scene;
      setCoachDock(() => {
        if (this.scene !== scene) return null;
        const hand = scene.handAreaRect();
        const board = scene.layout.board;
        return { handTop: hand.y, boardBottom: board.y + board.h, board, hand, cellRect: (c) => scene.cellRect(c) };
      });
      this.app.runs.tutorial?.emit({ type: 'night', scene: this.scene, hud: this.hud });
      const n = this.run.night;
      const fresh = n.placements === 0 && n.burnsLeft === n.rules.burns && n.result === 'playing';
      if (fresh) {
        const scene = this.scene;
        void scene.dealIn().then(() => {
          // Пока карты летели, экран могли закрыть (забег брошен, фаза сменилась): ночи уже нет
          if (scene.isDestroyed || !this.run.night) return;
          this.app.runs.tutorial?.emit({ type: 'dealt' });
          if (!this.run.tutorial) this.introHints();
        });
      }
    }
    this.syncBonusBurn();
    this.checkPhase();
  }

  unmount(): void {
    this.scene?.destroy();
    this.scene = null;
    this.hud.unmount();
    this.overlay?.close();
    clearCoach();
    clearDiscovery();
    setCoachDock(null);
  }

  private introHints(): void {
    const n = this.run.night!;
    if (n.onboarding) {
      const p = this.app.profile;
      for (const s of ['place', 'fillLine', 'target', 'combos'] as const) {
        if (!p.tutorial.includes(s)) p.tutorial.push(s);
      }
      this.app.runs.persistProfile();
      coach(this.app, 'onbRow', 15);
      return;
    }
    if (this.run.onboarding && this.run.ante === 1 && this.run.stats.nightsWon === 1) {
      // На 2-й ночи онбординга не перебиваем выбранное Знамение: Сжигание подскажем после 2-го хода
      return;
    }
    if (n.gentle) toast(t('night.gentle', { n: n.movesLeft }));
    // Затмение-противник (GO.4) само называет себя и правило на небе — тост, только если сцены цели нет
    else if (n.bossId && !this.scene?.goalSky) toast(named('boss', n.bossId).desc);
    else {
      // Первые созвездия: напомнить про порядок Знамений тем, кто пропустил обучение
      const wrong = this.run.ante <= 2 ? misorderedOmens(this.run.omens) : null;
      if (wrong) toast(t('night.orderWarn', { x: named('omen', wrong.xmult).name, a: named('omen', wrong.additive).name }), 'warn');
    }
    coach(this.app, 'place');
    coach(this.app, 'target');
    this.routesOpened();
  }

  /**
   * ON.1: Развилки открылись (дошёл до 3-й главы), а в этом забеге их ещё нет — в первую ночь
   * главы праздник открытия: со следующего забега путь выбираешь сам. Один раз за всё время.
   */
  private routesOpened(): void {
    const p = this.app.profile;
    if (this.run.unlocks.routes || !isUnlocked(ROUTES_UNLOCK, p) || p.tutorial.includes('routesOpened') || p.tutorial.includes('routes')) return;
    p.tutorial.push('routesOpened');
    this.app.runs.persistProfile();
    announceDiscovery([{ kind: 'routes' }], () => this.app.svc.audio.win());
  }

  /** «?»: посреди ночи нужнее всего созвездия; подпись о глифе ведёт в справочник. */
  private guide(focus?: string): void {
    if (focus) showHelp({ focus, levels: this.run.comboLevels, found: this.app.profile.combosFound, profile: this.app.profile });
    else showCombos(this.run, this.app.profile.combosFound, true);
    const p = this.app.profile;
    if (!p.tutorial.includes('guideSeen')) {
      p.tutorial.push('guideSeen');
      this.app.runs.persistProfile();
    }
    this.hud.setGuideAttention(false);
  }

  private syncBonusBurn(): void {
    const can = canExtraBurn(this.run) && this.app.money.canClaimRewarded;
    this.hud.setBonusBurn(can, this.app.money.tickets);
  }

  private burn(): void {
    if (!this.scene) return;
    if ((this.run.night?.burnsLeft ?? 0) <= 0) {
      if (canExtraBurn(this.run) && this.app.money.canClaimRewarded) {
        void this.app.runs.extraBurn().then((evs) => {
          if (!evs || !this.scene) return;
          this.hud.setMoves(this.run.night!.movesLeft, this.run.night!.burnsLeft);
          this.app.svc.audio.bell(4);
          this.syncBonusBurn();
          toast(t('atlas.rwExtraBurn'));
        });
        return;
      }
      toast(t('night.noBurns'), 'warn');
      return;
    }
    if (this.scene.selected === null) {
      toast(t('night.burnHint'));
      return;
    }
    void this.scene.burnSelected();
  }

  private settled(events: GameEvent[]): void {
    this.app.runs.tutorial?.emit({ type: 'settled', events });
    this.announceMove(events);
    this.discover();
    this.syncBonusBurn();
    const n = this.run.night;
    const crossed = events.some((e) => e.t === 'ignite' && e.score.lines.length >= 2);
    if (n?.onboarding && crossed) {
      this.onbCrossDone = true;
      if (!this.app.profile.tutorial.includes('cross')) {
        this.app.profile.tutorial.push('cross');
        this.app.runs.persistProfile();
      }
    }
    if (n && n.result === 'playing') {
      if (n.onboarding) {
        dismissCoach('onbRow', 'onbPrepCross', 'onbCross');
        if (!this.onbCrossDone) {
          const crossIdx = this.scene?.cells.findIndex((c) => c.closes >= 2) ?? -1;
          if (crossIdx >= 0 && !this.onbCrossShown) {
            this.onbCrossShown = true;
            coach(this.app, 'onbCross', crossIdx);
          } else if (!this.onbPrepShown && !this.onbCrossShown && n.ignitions >= 1) {
            const prepIdx = onboardingPrepCell(n);
            if (prepIdx >= 0) {
              this.onbPrepShown = true;
              coach(this.app, 'onbPrepCross', prepIdx);
            }
          }
        }
      } else if (this.run.onboarding && this.run.ante === 1 && this.run.stats.nightsWon === 1) {
        if (events.some((e) => e.t === 'burn')) dismissCoach('burn');
        else if (n.placements >= 2 && n.burnsLeft > 0) coach(this.app, 'burn');
      } else {
        if (events.some((e) => e.t === 'ignite')) {
          // Линия уже вспыхнула — «заполни ряд» больше не нужна
          dropCoach('fillLine');
          coach(this.app, 'combos');
          if (n.ignitions >= 2) coach(this.app, 'cross');
        } else if (n.placements >= 2) coach(this.app, 'fillLine');
        if (n.placements >= 7) coach(this.app, 'burn');
      }
      if (n.movesLeft === 1) toast(t('night.lastMove'));
    } else {
      // Ночь закончилась — подсказки про ход больше ни к чему
      clearCoach();
      // Итоговое окно — после праздника «Новое созвездие», а не поверх него
      void whenDiscoveryDone().then(() => {
        if (this.scene && !this.scene.isDestroyed) this.checkPhase();
      });
      return;
    }
    this.checkPhase();
  }

  /** Скринридеру — итог хода: что вспыхнуло, сколько очков, сколько осталось. */
  private announceMove(events: GameEvent[]): void {
    const n = this.run.night;
    if (!n) return;
    const ignite = events.find((e) => e.t === 'ignite');
    const head = ignite && ignite.t === 'ignite'
      ? t('a11y.ignite', { combos: ignite.score.lines.map((l) => t(`combo.${l.combo}`)).join(' + '), total: num(ignite.score.total) })
      : '';
    this.hud.announce(`${head} ${t('a11y.status', { score: num(n.score), target: num(n.target), moves: n.movesLeft })}`.trim());
  }

  /**
   * Коллекция: впервые собранное созвездие и первый крест — маленький праздник. Записал
   * находку контроллер забега (`meta/progress.ts`), экран только празднует её.
   */
  private discover(): void {
    const found = this.app.runs.takeDiscovery();
    if (!found) return;
    const p = this.app.profile;
    for (const id of found.combos) {
      const count = p.combosFound!.length - found.combos.length + found.combos.indexOf(id) + 1;
      track('combo_found', { combo: id, count, ante: this.run.ante, ...(this.app.runs.tutorial ? { tutorial: true } : {}) });
    }
    for (const id of found.myths) {
      const count = (p.mythsFound?.length ?? 0) - found.myths.length + found.myths.indexOf(id) + 1;
      track('myth_found', { myth: id, count, ante: this.run.ante });
    }
    if (found.cross) {
      track('combo_found', { combo: 'cross', count: p.combosFound!.length, ante: this.run.ante, ...(this.app.runs.tutorial ? { tutorial: true } : {}) });
    }
    // Не больше одного баннера за ход (приоритет Миф > Крест > сильнейшее комбо): на 1-м ходе видна Тройка, а на финальном Кресте нет цепочки из 3 плашек
    const banners: Parameters<typeof announceDiscovery>[0] = [];
    if (found.myths.length) {
      banners.push({ kind: 'myth', id: found.myths[0]!, count: p.mythsFound?.length ?? 1 });
    } else if (found.cross) {
      banners.push({ kind: 'cross' });
    } else if (found.combos.length) {
      const best = [...found.combos].sort((a, b) => COMBO_IDS.indexOf(b) - COMBO_IDS.indexOf(a))[0]!;
      banners.push({ kind: 'combo', id: best, count: p.combosFound!.length });
    }
    if (banners.length) {
      const won = this.run.night?.result === 'won';
      announceDiscovery(banners, won ? undefined : () => this.app.svc.audio.win(), (focus, done) => {
        track('collection_hook', { from: 'banner', kind: 'myth', n: 1 });
        showCollection(this.app.profile, focus, done);
      });
    }
    const completed = found.combos.length > 0 && p.combosFound!.length === COLLECTIBLE_COMBOS.length;
    if (completed) toast(t('discovery.all'));
  }

  private checkPhase(): void {
    if (this.overlay) return;
    switch (this.run.phase) {
      case 'reward':
        return this.showReward();
      case 'gameOver':
        return this.showGameOver();
      case 'victory':
        return this.showVictory();
      case 'map':
      case 'night':
      case 'shop':
        return;
      default:
        return assertNever(this.run.phase, 'phase');
    }
  }

  // ─── Пауза ──────────────────────────────────────────────────────────────

  back(): void {
    this.pause();
  }

  /** Пауза — нижний лист (в ландшафте — панель слева): где ты, «Продолжить» и служебное. */
  private pause(): void {
    const n = this.run.night;
    const m = modal(
      [
        n ? h('p.pause-where', null, [
          `${t('night.constellation', { n: this.run.ante })}, ${t(`night.${n.kind}`)}   `,
          h('b', null, num(n.score)),
          ` ${t('over.of', { target: num(n.target) })}   ${t('map.moves')} ${n.movesLeft}`,
        ]) : null,
        h('div.pause-acts', null, [
          button(t('pause.resume'), () => m.close()),
          h('div.scene-lights', null, [
            lightButton('guide', t('pause.help'), () => showHelp({ levels: this.run.comboLevels, found: this.app.profile.combosFound, profile: this.app.profile })),
            lightButton('settings', t('settings.title'), () => showSettings(this.app, () => this.hud.sync(this.run, { score: false }))),
          ]),
          h('div.scene-lights', null, lightButton('flag', t('pause.abandon'), () => confirmDialog(t('pause.abandonConfirm'), () => {
            m.close();
            this.app.runs.abandonRun();
          }, 'danger', { yes: t('pause.abandon'), no: t('pause.keepPlaying') }), true)),
        ]),
      ],
      { title: t('pause.title'), sheet: true, className: 'pause' },
    );
  }

  // ─── Итоги: «Сцена» ─────────────────────────────────────────────────────

  private showReward(): void {
    const reward = this.run.reward!;
    const night = this.run.night!;
    const rows: [string, number][] = [
      [t('reward.base'), reward.base],
      [t('reward.moves'), reward.moves],
      [t('reward.burns'), reward.burns],
      [t('reward.interest'), reward.interest],
    ];
    const shown = rows.filter(([, value], i) => value > 0 || i === 0);
    shown.forEach((_, i) => window.setTimeout(() => this.app.svc.audio.coin(), 200 + i * 120));
    const chips = night.onboarding ? null : sceneRows(shown.map(([label, value]) => [label, `+${value}`]), { gold: true, total: [t('reward.total'), `+${reward.total}`] });
    // Авторский момент: золото набегает до итога (в «Меньше движения» — сразу итог)
    const count = h('span', null, `+${reward.total}`);
    const calm = this.app.settings.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!calm && reward.total > 1) {
      let n = 0;
      count.textContent = '+0';
      const step = Math.max(40, Math.min(90, 700 / reward.total));
      const tick = () => {
        n += 1;
        count.textContent = `+${n}`;
        if (n < reward.total && count.isConnected) window.setTimeout(tick, step);
      };
      window.setTimeout(tick, 420);
    }
    const scene = sceneWindow({
      className: 'reward',
      label: t('reward.title'),
      mid: [
        sceneRibbon(t('reward.title'), t('reward.sub', { night: t(`night.${night.kind}`), score: num(night.score), target: num(night.target) })),
        h('div.scene-gold', null, [h('span.coin'), count]),
        chips,
      ],
      acts: [
        button(withCoin(t('reward.collect', { n: reward.total })), () => {
          this.overlay?.close();
          this.overlay = null;
          this.app.runs.collectReward(true);
          const choice = currentChoice(this.run);
          if (choice?.kind === 'trophy') this.showTrophy(choice);
          else if (choice?.kind === 'starterOmen') this.showStarterOmen();
        }),
        this.app.money.canClaimRewarded && canDoubleReward(this.run)
          ? this.adButton(t('ads.double'), async () => {
              if (await this.app.runs.doubleReward()) {
                this.overlay?.close();
                this.overlay = null;
                this.showReward();
                return true;
              }
              return false;
            })
          : null,
      ],
    });
    this.overlay = scene;
    this.app.runs.tutorial?.emit({ type: 'reward', panel: scene.acts });
  }

  /** «Небо сдаётся» (TR.2): выбор после Затмения прямо на небе ночи, под рамой. */
  private showTrophy(choice: Extract<Choice, { kind: 'trophy' }>): void {
    // Ночи в забеге уже нет (награда забрана), но небо ещё на экране — сцена встаёт на него
    const sky = (): DOMRect | null => {
      const b = this.scene?.layout.board;
      return b ? new DOMRect(b.x, b.y, b.w, b.h) : null;
    };
    const buttons = (): DOMRect | null => {
      const r = this.hud.actions.getBoundingClientRect();
      return r.width ? r : null;
    };
    showTrophyScene(this.run, choice, {
      field: sky(),
      foot: buttons(),
      // Сцена ночи подписана на окно раньше и успевает пересчитать небо
      follow: (move) => this.app.svc.renderer.onResize(() => move(sky(), buttons())),
      root: this.hud.el.parentElement,
      from: this.hud.bossSigilEl(),
      take: (index, replace) => {
        const ok = this.app.runs.shopAction({ c: 'choose', index, ...(replace !== undefined ? { replace } : {}) });
        if (ok) {
          this.hud.syncBelt(this.run);
          const offer = choice.options[index]!;
          track('trophy_take', { kind: offer.k, id: offer.id, ante: this.run.ante });
        }
        return ok;
      },
      landing: (offer) => this.hud.beltSlot(offer.k, offer.id),
      done: () => this.app.runs.afterTrophy(),
    });
  }

  /** Выбор 1 из 3 стартовых Знамений сразу после 1-й ночи онбординга. */
  private showStarterOmen(): void {
    this.overlay = showChoice(this.app, this.run, {
      take: (index, _id, close) => {
        close();
        this.overlay = null;
        this.app.runs.chooseStarterOmen(index);
      },
      skip: () => {},
    });
  }

  private showGameOver(): void {
    const run = this.run;
    if (run.night?.onboarding) {
      this.overlay = sceneWindow({
        className: 'over',
        label: t('over.lostTitle'),
        mid: [sceneRibbon(t('over.lostTitle'), t('tut.onbLost'), true)],
        acts: [
          button(t('tut.onbRetry'), () => {
            this.overlay?.close();
            this.overlay = null;
            this.app.runs.retryOnboardingNight();
          }),
        ],
      });
      return;
    }
    if (run.tutorial) {
      // Учебную ночь можно переиграть или пропустить — настоящий забег не трогаем
      this.overlay = sceneWindow({
        className: 'over',
        label: t('over.lostTitle'),
        mid: [sceneRibbon(t('over.lostTitle'), t('tut.lost'), true)],
        acts: [
          button(t('tut.retry'), () => this.app.runs.startTutorial('retry')),
          h('div.scene-lights', null, lightButton('flag', t('tut.skip'), () => this.app.runs.skipTutorial(), true)),
        ],
      });
      return;
    }
    const night = run.night;
    const reached = t('over.reached', { ante: run.ante, night: t(`night.${night?.kind ?? 'dusk'}`) });
    const isRecord = run.stats.bestPlacement > this.app.runs.bestBefore && run.stats.bestPlacement > 0;
    const revive = canRevive(run) && (this.app.money.legacyFreeRevive || this.app.money.canClaimRewarded);
    const again = () => {
      this.overlay?.close();
      this.app.runs.restartAfterLoss(run.skyId);
    };
    // Тот же расклад: те же карты в том же порядке — понять, где можно было сыграть лучше.
    // Вызов дня и так один на всех, у него своё «ещё раз» из архива
    const same = run.daily
      ? null
      : button(h('span.btn-row', null, [icon('same'), t('over.sameDeal')]), () => {
          this.overlay?.close();
          this.app.runs.restartAfterLoss(run.skyId, run.stake ?? 0, run.seed);
        }, { variant: 'secondary' });
    const share = run.daily ? button(h('span.btn-row', null, [icon('share'), t('over.share')]), () => this.share(), { variant: 'secondary' }) : null;
    // Главная — «Второй шанс», если он есть (решение Дениса); иначе «Ещё забег»
    const primary = revive
      ? this.adButton(t('ads.revive'), () => this.app.runs.revive(), 'primary')
      : button(h('span.btn-row', null, [icon('again'), t('over.again')]), again);
    const pair = [revive ? button(h('span.btn-row', null, [icon('again'), t('over.again')]), again, { variant: 'secondary' }) : null, same ?? share].filter(Boolean) as HTMLElement[];
    const path = hasJourney(run) ? journeyCard(run, run.daily ? null : () => this.sendChallenge(false)) : null;
    this.overlay = sceneWindow({
      className: `over${path ? ' with-path' : ''}`,
      label: t('over.lostTitle'),
      mid: [
        sceneRibbon(t('over.lostTitle'), run.daily ? `${t('menu.daily')} · ${reached}` : reached, true),
        path,
        night ? sceneTally(night.score, night.target) : null,
        this.progressRow(),
        isRecord ? sceneRows([[t('over.record'), num(run.stats.bestPlacement)]], { gold: true }) : null,
        this.findsRow(),
        this.challengeVersus(false),
        h('p.scene-tip', null, [icon('bulb'), h('span', null, lostTip(run))]),
        this.compactStats(run),
        statsTable(run),
      ],
      acts: [
        primary,
        pair.length ? h(`div.scene-pair${pair.length === 1 ? '.one' : ''}`, null, pair) : null,
        h('div.scene-lights', null, [
          run.daily ? null : this.challengeLight(false),
          lightButton('home', t('over.menu'), () => this.app.runs.abandonRun(), true),
        ]),
      ],
    });
    this.placePath(path);
  }

  /** На ПК открытка «Мой путь» — отдельной колонкой слева от итогов (крупно и читаемо). */
  private placePath(path: HTMLElement | null): void {
    if (!path || !this.overlay || !matchMedia('(min-width: 900px) and (min-height: 600px)').matches) return;
    this.overlay.el.querySelector('.scene-inner')?.prepend(path);
  }

  private showVictory(): void {
    const run = this.run;
    const stake = run.stake ?? 0;
    const path = hasJourney(run) ? journeyCard(run, run.daily ? null : () => this.sendChallenge(true)) : null;
    this.overlay = sceneWindow({
      className: `over victory${path ? ' with-path' : ''}`,
      label: t('over.winTitle'),
      mid: [
        path ? null : chapterChain(),
        sceneRibbon(t('over.winTitle'), t('over.winSub', { sky: named('sky', run.skyId).name, stake: stake ? t('map.stake', { n: stake }) : t('menu.stakeNormal') })),
        path,
        this.progressRow(),
        run.stats.bestPlacement > this.app.runs.bestBefore ? sceneRows([[t('over.record'), num(run.stats.bestPlacement)]], { gold: true }) : null,
        this.findsRow(),
        this.challengeVersus(true),
        this.compactStats(run),
        statsTable(run),
      ],
      acts: [
        // Главное после победы — следующий забег
        button(h('span.btn-row', null, [icon('again'), t('over.again')]), () => {
          this.overlay?.close();
          this.app.runs.startRun(run.skyId, false, stake);
        }),
        button(h('span.btn-row', null, [icon('infinity'), t('over.endless')]), () => {
          this.overlay?.close();
          this.overlay = null;
          this.app.runs.continueEndless();
        }, { variant: 'secondary', sub: t('over.endlessSub') }),
        h('div.scene-lights', null, [
          run.daily ? lightButton('share', t('over.share'), () => this.share()) : this.challengeLight(true),
          lightButton('home', t('over.menu'), () => this.app.runs.abandonRun(), true),
        ]),
      ],
    });
    this.placePath(path);
  }

  /** Что открылось в Коллекции за этот забег (CL.3). */
  private runFinds() {
    const before = this.run.foundBefore;
    return before ? findsSince(this.app.profile, before) : [];
  }

  /** Коллекция поверх итогов — на самой ценной находке забега. */
  private openFinds(finds: ReturnType<NightScreen['runFinds']>): void {
    const f = finds[0]!;
    track('collection_hook', { from: 'over', kind: f.kind, n: finds.length });
    showCollection(this.app.profile, `${f.kind}-${f.id}`);
  }

  /** Блок прогресса Звёздного пути и заданий в итогах забега (SP.5: знак Луча, докрутка полосы и onClose). */
  private progressRow(): HTMLElement | null {
    if (this.run.tutorial) return null;
    const p = this.app.profile;
    const rays = this.app.runs.runRaysEarned;
    const passOn = hasStarPass(p, this.app.money.purchases.owned);
    const host = h('div.over-progress');
    let animated = false;

    const paint = () => {
      const prog = starPathProgress(p.starPath?.xp ?? 0);
      const pathReady = unclaimedStarPathCount(p, passOn);
      const qReady = unclaimedQuestsCount(p) + (canClaimStreakToday(p) ? 1 : 0);
      if (rays <= 0 && pathReady <= 0 && qReady <= 0 && prog.xp <= 0) {
        host.replaceChildren();
        return;
      }
      const prevProg = starPathProgress(Math.max(0, prog.xp - rays));
      const newPct = Math.round(prog.ratio * 100);
      const startPct = animated || this.app.settings.reduceMotion || rays <= 0
        ? newPct
        : prevProg.level < prog.level
          ? 0
          : Math.round(prevProg.ratio * 100);
      const open = (tab: 'path' | 'quests') => {
        this.app.svc.audio.click();
        void import('./star-path').then(({ showStarPath }) => showStarPath(this.app, tab, paint));
      };

      const fill = h('i', { style: { width: `${startPct}%` } });
      const pathBtn = h('button.over-sp-row', { type: 'button' }, [
        h('span.over-sp-top', null, [
          h('span.over-sp-lbl', null, [icon('ray', 'icon icon-ray'), t('sp.overPath', { lvl: prog.level })]),
          rays > 0
            ? h('b.over-sp-add', null, [icon('ray', 'icon icon-ray'), t('sp.raysShort', { n: rays })])
            : icon('chevron', 'icon over-sp-chev'),
        ]),
        h('span.over-sp-bar', { attrs: { 'aria-hidden': 'true' } }, fill),
      ]);
      pathBtn.addEventListener('click', () => open('path'));

      const rewardRow = pathReady > 0
        ? (() => {
            const feat = featuredStarPathReward(p, passOn);
            const rb = h('button.over-sp-reward', { type: 'button' }, [
              rewardThumb(feat.reward, 32),
              h('span.over-sp-reward-txt', null, [
                h('b', null, t('sp.readyReward', { n: pathReady })),
                h('small', null, rewardLabel(feat.reward)),
              ]),
              h('span.over-sp-claim', null, t('sp.claim')),
            ]);
            rb.addEventListener('click', () => open('path'));
            return rb;
          })()
        : null;

      const questBtn = qReady > 0
        ? (() => {
            const qb = h('button.over-sp-q', { type: 'button' }, [
              h('span', null, [icon('check'), t('sp.overQuests', { n: qReady })]),
              icon('chevron', 'icon over-sp-chev'),
            ]);
            qb.addEventListener('click', () => open('quests'));
            return qb;
          })()
        : null;

      const parts: (HTMLElement | null)[] = [pathBtn, rewardRow, questBtn];
      host.replaceChildren(...parts.filter((x): x is HTMLElement => x !== null));
      if (!animated && startPct !== newPct) {
        animated = true;
        window.setTimeout(() => {
          fill.style.width = `${newPct}%`;
          uiOverRaysSpark(this.app, host.querySelector<HTMLElement>('.over-sp-bar'));
        }, 220);
      }
    };

    paint();
    return host.childElementCount ? host : null;
  }

  /** 1-строчная сводка статов для низких экранов <=700px (iPhone SE, Пикабу 580px, SP.4 2A). */
  private compactStats(run: RunState): HTMLElement {
    return h('div.stats-compact', null, [
      h('span', null, t('sp.overStatNights', { n: run.stats.nightsWon })),
      h('span', null, t('sp.overStatBest', { n: num(run.stats.bestPlacement) })),
      h('span', null, t('sp.overStatGold', { n: num(run.stats.goldEarned) })),
    ]);
  }

  /** Находки забега: «Новое в Коллекции 3», знаки находок и стрелка; касание открывает Коллекцию. */
  private findsRow(): HTMLElement | null {
    const finds = this.runFinds();
    if (!finds.length) return null;
    // Узкий телефон (320 px): знаки мельче и на один меньше, строка не шире экрана
    const narrow = matchMedia('(max-width: 359px)').matches;
    const shown = finds.slice(0, narrow ? 3 : 4);
    const b = h('button.over-finds', { type: 'button', attrs: { 'aria-label': t('over.findsAria', { n: finds.length }) } }, [
      h('span.of-label', null, [t('over.finds'), h('b', null, String(finds.length))]),
      h('span.of-marks', { attrs: { 'aria-hidden': 'true' } }, [
        ...shown.map((f) => h('span.of-mark', null, findMark(f, narrow ? 22 : 28))),
        finds.length > shown.length ? h('span.of-more', null, `+${finds.length - shown.length}`) : null,
      ]),
      icon('chevron'),
    ]);
    b.addEventListener('click', () => this.openFinds(finds));
    return b;
  }

  /** Кнопка «за рекламу / за билет»: блокируется на время ролика, при неудаче — подсказка. */
  private adButton(label: string, action: () => Promise<boolean>, variant: 'primary' | 'secondary' = 'secondary'): HTMLButtonElement {
    const isRevive = label === t('ads.revive');
    const mode = this.app.money.rewardedMode(isRevive);
    const mark = mode === 'adFree' ? null : icon(mode === 'ticket' ? 'ticket' : 'video', 'icon ad-mark');
    const sub = mode === 'adFree'
      ? t('ads.atlasFree')
      : mode === 'ticket'
        ? `${t('atlas.rwTicketOne')} (${this.app.money.tickets})`
        : t('ads.watch');
    const btn = button(h('span.btn-row', null, [mark, label]), async () => {
      btn.disabled = true;
      const ok = await action();
      if (!ok) {
        btn.disabled = false;
        toast(t('ads.failed'), 'warn');
      }
    }, { variant, sub, className: 'ad-btn' });
    return btn;
  }

  /** Забег по вызову друга: кто кого — его итог и свой. */
  private challengeVersus(won: boolean): HTMLElement | null {
    const c = this.run.challenge;
    if (!c) return null;
    const ante = won ? 9 : this.run.ante;
    const best = this.run.stats.bestPlacement;
    const outcome = compareToChallenge(c, ante, best);
    return h(`div.challenge-vs.${outcome > 0 ? 'beat' : outcome < 0 ? 'behind' : 'tie'}`, null, [
      h('div.challenge-vs-title', null, t(outcome > 0 ? 'challenge.beat' : outcome < 0 ? 'challenge.behind' : 'challenge.tie')),
      h('div', null, t('challenge.them', { score: challengeScore(c.ante, c.best) })),
      h('div', null, t('challenge.you', { score: challengeScore(ante, best) })),
    ]);
  }

  /** «Бросить вызов»: ссылка на тот же расклад со своим итогом. В вызове дня — обычное «Поделиться». */
  private challengeLight(won: boolean): HTMLElement | null {
    if (this.run.tutorial || this.app.platform.challenges === false) return null;
    return lightButton('duel', t(this.run.challenge ? 'challenge.answer' : 'challenge.send'), () => this.sendChallenge(won));
  }

  private sendChallenge(won: boolean): void {
    const c = challengeOf(this.run, won);
    const param = encodeChallenge(c);
    const text = t('challenge.shareText', { score: challengeScore(c.ante, c.best) });
    track('challenge_share', { ante: c.ante, best: c.best, won });
    if (this.app.platform.share?.(text, param)) return;
    const url = `${location.origin}${location.pathname}?startapp=${param}`;
    void shareText(text, url);
  }

  private share(): void {
    const run = this.run;
    const text = t('share.text', { date: `#${dailyNumber(run.dailyDate ?? new Date())}`, ante: run.ante, best: num(run.stats.bestPlacement) });
    const stars = '✦'.repeat(Math.min(8, run.ante)) + '·'.repeat(Math.max(0, 8 - run.ante));
    const full = `${text}\n${stars}`;
    if (this.app.platform.share?.(full)) return;
    void shareText(full);
  }
}

/** Совет после поражения: что попробовать в следующий раз — по тому, как прошёл забег. */
function lostTip(run: RunState): string {
  const n = run.night;
  if (n && n.burnsLeft > 0) return t('over.tipBurns', { n: n.burnsLeft });
  if (run.stats.crosses === 0) return t('over.tipCross');
  if (run.omens.length < 2) return t('over.tipOmens');
  return t('over.tipOrder');
}

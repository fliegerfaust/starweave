import { track } from '@/analytics';
import type { App } from '@/game/app';
import { dict, num, t } from '@/i18n';
import { todayKey } from '@/meta/profile';
import {
  ALL_QUESTS_BONUS_RAYS,
  canDoubleQuestToday,
  claimDailyQuest,
  ensureDailyQuests,
  questDef,
  rerollDailyQuest,
  unclaimedQuestsCount,
} from '@/meta/quests';
import {
  claimAllStarPath,
  claimStarPathTier,
  ensureStarPath,
  hasStarPass,
  STAR_PATH_TIERS,
  starPathProgress,
  unclaimedStarPathCount,
  type TierReward,
} from '@/meta/star-path';
import {
  canClaimStreakToday,
  canRestoreStreak,
  claimStreakToday,
  ensureStreak,
  restoreStreak,
  STREAK_REWARDS,
} from '@/meta/streak';
import { h } from '../dom';
import { icon } from '../icons';
import { nextMajorStarPathTier, rewardLabel, rewardThumb } from '../reward-thumb';
import { playClaimCeremony, pointOf, uiRaysFlight, uiTapBurst } from '../ui-fx';
import { button, modal } from '../widgets';

/**
 * Окно «Звёздный путь» (AAA Battle Pass, SP.5):
 * - Шапка: «Сезон 1, 30 уровней», 2 латунные вкладки (Звёздный путь / Задания и серия),
 *   единая шкала Лучей с иконкой Луча, понятным описанием и раскрываемой шпаргалкой «Откуда Лучи?».
 * - Дорожки: постоянные подписи слева на ПК (Бесплатно / Уровень / Пропуск), рисованные миниатюры
 *   в каждой ячейке и прикреплённая справа веха «Крупная цель».
 * - Задания и серия: раздельные чипы Лучей и билетов без средних точек, живая докрутка верхней шкалы.
 */

function untilMidnight(): { h: number; m: number } {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0);
  const mins = Math.max(1, Math.floor((next.getTime() - now.getTime()) / 60_000));
  return { h: Math.floor(mins / 60), m: mins % 60 };
}

export function showStarPath(app: App, initialTab: 'path' | 'quests' = 'path', onClose?: () => void): void {
  const p = app.profile;
  const passActive = () => hasStarPass(p, app.money.purchases.owned);
  const ensured = ensureDailyQuests(p, undefined, passActive());
  if (ensured.autoRays > 0) app.runs.persistProfile();
  ensureStarPath(p);
  ensureStreak(p);

  let tab: 'path' | 'quests' = initialTab;
  let showRaysHelp = false;
  let scrolledOnce = false;
  const root = h('div.sp-root');
  const head = h('div.sp-head');
  const body = h('div.sp-body');
  const foot = h('div.sp-foot');
  root.append(head, body, foot);

  const m = modal([root], {
    title: t('sp.title'),
    className: 'sp-modal',
    onClose: () => onClose?.(),
  });

  const renderHeader = () => {
    const sp = ensureStarPath(p);
    const prog = starPathProgress(sp.xp);
    const active = passActive();
    const pathReady = unclaimedStarPathCount(p, active) > 0;
    const questReady = unclaimedQuestsCount(p) > 0 || canClaimStreakToday(p);

    const makeTab = (id: 'path' | 'quests', label: string, ready: boolean) => {
      const b = h(`button.sp-tab${tab === id ? '.is-on' : ''}${ready ? '.is-ready' : ''}`, {
        type: 'button',
        attrs: { role: 'tab', 'aria-selected': String(tab === id) },
      }, [
        label,
        ready ? h('span.sp-spark', { attrs: { 'aria-hidden': 'true' } }, icon('ray', 'icon icon-ray')) : null,
      ]);
      b.addEventListener('click', () => {
        if (tab === id) return;
        app.svc.audio.click();
        uiTapBurst(app, b, { radius: 42, sparks: 12 });
        tab = id;
        renderAll();
      });
      b.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          tab = tab === 'path' ? 'quests' : 'path';
          renderAll();
          (head.querySelector('.sp-tab[aria-selected="true"]') as HTMLElement | null)?.focus();
        }
      });
      return b;
    };

    const pct = Math.round(prog.ratio * 100);
    const lvlLabel = prog.prestige > 0
      ? `${t('sp.lvlFull', { n: prog.level })} (${t('sp.prestige', { n: prog.prestige })})`
      : t('sp.lvlFull', { n: prog.level });
    const raysLabel = prog.prestige > 0
      ? t('sp.raysProgress', { cur: num(prog.inLevel), need: num(prog.needed) })
      : t('sp.raysToNext', { cur: num(prog.inLevel), need: num(prog.needed), next: prog.level + 1 });

    const helpBtn = h(`button.sp-rays-help-btn${showRaysHelp ? '.on' : ''}`, {
      type: 'button',
      attrs: { 'aria-expanded': String(showRaysHelp) },
    }, [icon('help'), h('span', null, t('sp.raysHelpBtn'))]);
    helpBtn.addEventListener('click', () => {
      app.svc.audio.click();
      uiTapBurst(app, helpBtn, { radius: 40, sparks: 12 });
      showRaysHelp = !showRaysHelp;
      renderHeader();
    });

    const helpCard = showRaysHelp
      ? h('div.sp-rays-card', null, [
          h('div.sp-rays-card-head', null, [
            h('b', null, t('sp.raysHelpTitle')),
            h('span', null, t('sp.raysHelpSub')),
          ]),
          h('div.sp-rays-grid', null, dict().sp.raysSources.map(([src, val]) =>
            h('div.sp-ray-src', null, [h('span', null, src), h('b', null, val)]),
          )),
        ])
      : null;

    head.replaceChildren(
      h('div.sp-sub-row', null, [
        h('span.sp-season', null, t('sp.seasonSub')),
        h('div.sp-tabs', { attrs: { role: 'tablist' } }, [
          makeTab('path', t('sp.tabPath'), pathReady),
          makeTab('quests', t('sp.tabQuests'), questReady),
        ]),
      ]),
      h('div.sp-meter', null, [
        h('div.sp-meter-top', null, [
          h('div.sp-meter-left', null, [
            h('b.sp-lvl', null, lvlLabel),
            h('span.sp-rays', null, [icon('ray', 'icon icon-ray'), raysLabel]),
          ]),
          helpBtn,
        ]),
        h('div.sp-bar', { attrs: { role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' } }, [
          h('i', { style: { width: `${pct}%` } }),
        ]),
        h('div.sp-meter-sub', null, [
          h('span', null, t('sp.raysExplain')),
          active ? h('span.sp-pass-on', null, t('sp.passActive')) : null,
        ]),
        helpCard,
      ]),
    );
  };

  const renderPath = () => {
    const sp = ensureStarPath(p);
    const prog = starPathProgress(sp.xp);
    const active = passActive();

    const makeCell = (level: number, lane: 'free' | 'premium', reward: TierReward) => {
      const bag = lane === 'free' ? sp.claimedFree : sp.claimedPremium;
      const done = bag.includes(level);
      const lockedPass = lane === 'premium' && !active;
      const lockedLvl = level > prog.level;
      const ready = !done && !lockedPass && !lockedLvl;
      const cls = `sp-cell.${lane}${done ? '.is-done' : ready ? '.is-ready' : '.is-lock'}`;
      const label = rewardLabel(reward);
      const thumb = rewardThumb(reward, 40);

      if (ready) {
        const b = h(`button.${cls}`, { type: 'button' }, [
          thumb,
          h('span.sp-cell-txt', null, [
            h('span.sp-cell-lbl', null, label),
            h('span.sp-cell-st', null, t('sp.claim')),
          ]),
        ]);
        b.addEventListener('click', () => {
          const out = claimStarPathTier(p, level, lane, active);
          if (!out.claimed) return;
          track('pass_claim', { level, track: lane, reward: reward.kind });
          if (out.ticketsAdded > 0) track('ticket_earn', { source: `path:${level}:${lane}`, count: out.ticketsAdded, balance: app.money.tickets });
          app.runs.persistProfile(out.ticketsAdded > 0);
          const isMajor = reward.kind === 'sky' || reward.kind === 'bundle' || reward.kind === 'perk';
          void playClaimCeremony(app, {
            kicker: t('sp.rewardClaimedKicker'),
            title: label,
            thumbs: [rewardThumb(reward, 88)],
            fromEl: b,
            major: isMajor,
          });
          renderAll();
        });
        return b;
      }

      const statusEl = done
        ? h('span.sp-cell-st.ok', null, [icon('check'), t('sp.claimed')])
        : lockedPass
          ? h('span.sp-cell-st.dim', null, [icon('lock'), t('sp.passTrack')])
          : h('span.sp-cell-st.dim', null, t('sp.locked', { n: level }));

      return h(`div.${cls}`, null, [
        thumb,
        h('span.sp-cell-txt', null, [
          h('span.sp-cell-lbl', null, label),
          statusEl,
        ]),
      ]);
    };

    const list = h('div.sp-track-list');
    for (const tier of STAR_PATH_TIERS) {
      const reached = tier.level <= prog.level;
      const row = h(`div.sp-tier${reached ? '.is-on' : ''}`, { dataset: { lvl: String(tier.level) } }, [
        makeCell(tier.level, 'free', tier.free),
        h('div.sp-node', null, [h('b', null, String(tier.level))]),
        makeCell(tier.level, 'premium', tier.premium),
      ]);
      list.append(row);
    }

    const laneLabels = h('div.sp-lane-labels', null, [
      h('div.sp-lane-lbl', null, [h('span', null, t('sp.freeTrack')), h('small', null, t('sp.freeTrackSub'))]),
      h('div.sp-lane-lbl.mid', null, t('sp.levelWord')),
      h('div.sp-lane-lbl.prem', null, [h('span', null, t('sp.passTrack')), h('small', null, active ? t('sp.passActiveShort') : t('sp.passTrackSub'))]),
    ]);

    const scrollLeft = h('button.sp-arrow.l', { type: 'button', attrs: { 'aria-label': '←' } }, icon('back'));
    const scrollRight = h('button.sp-arrow.r', { type: 'button', attrs: { 'aria-label': '→' } }, icon('chevron'));
    scrollLeft.addEventListener('click', () => list.scrollBy({ left: -320, behavior: app.settings.reduceMotion ? 'auto' : 'smooth' }));
    scrollRight.addEventListener('click', () => list.scrollBy({ left: 320, behavior: app.settings.reduceMotion ? 'auto' : 'smooth' }));

    const ms = nextMajorStarPathTier(prog.level);
    const milestone = h('button.sp-milestone', { type: 'button' }, [
      rewardThumb(ms.free, 48),
      h('div.sp-ms-txt', null, [
        h('span.sp-ms-kicker', null, t('sp.majorGoal')),
        h('b.sp-ms-name', null, rewardLabel(ms.free)),
        h('small.sp-ms-sub', null, t('sp.lvlFull', { n: ms.level })),
      ]),
    ]);
    const railWrap = h('div.sp-rail-wrap', null, [scrollLeft, list, scrollRight]);
    const scrollToTier = (target: HTMLElement | null | undefined, smooth: boolean) => {
      if (!target) return;
      const behavior: ScrollBehavior = smooth && !app.settings.reduceMotion ? 'smooth' : 'auto';
      if (window.innerWidth >= 720) {
        const left = Math.max(0, target.offsetLeft - (list.clientWidth - target.offsetWidth) / 2);
        list.scrollTo({ left, behavior });
      } else {
        const top = Math.max(0, target.offsetTop - 6);
        railWrap.scrollTo({ top, behavior });
      }
    };

    milestone.addEventListener('click', () => {
      app.svc.audio.click();
      uiTapBurst(app, milestone, { radius: 54, sparks: 18 });
      scrollToTier(list.querySelector<HTMLElement>(`[data-lvl="${ms.level}"]`), true);
    });

    const stage = h('div.sp-bp-stage', null, [
      laneLabels,
      railWrap,
      milestone,
    ]);
    body.replaceChildren(stage);

    const readyTotal = unclaimedStarPathCount(p, active);
    const acts: HTMLElement[] = [];
    if (readyTotal >= 1) {
      const claimAllBtn = button(t('sp.claimAll', { n: readyTotal }), () => {
        const previewRewards: TierReward[] = [];
        for (const tr of STAR_PATH_TIERS) {
          if (tr.level > prog.level) break;
          if (!sp.claimedFree.includes(tr.level)) previewRewards.push(tr.free);
          if (active && !sp.claimedPremium.includes(tr.level)) previewRewards.push(tr.premium);
        }
        const res = claimAllStarPath(p, active);
        if (!res.count) return;
        track('pass_claim', { level: prog.level, track: active ? 'premium' : 'free', reward: `batch:${res.count}` });
        if (res.ticketsAdded > 0) track('ticket_earn', { source: 'path:batch', count: res.ticketsAdded, balance: app.money.tickets });
        app.runs.persistProfile(res.ticketsAdded > 0);
        const thumbs = (previewRewards.length ? previewRewards : [{ kind: 'tickets' as const, count: Math.max(1, res.ticketsAdded) }])
          .slice(0, 4)
          .map((rw) => rewardThumb(rw, 72));
        void playClaimCeremony(app, {
          kicker: t('sp.rewardClaimedKicker'),
          title: t('sp.rewardsBatchTitle', { n: res.count }),
          thumbs,
          fromEl: claimAllBtn,
          major: true,
        });
        renderAll();
      });
      acts.push(claimAllBtn);
    }
    if (!active) {
      const passLabel = prog.level > 0
        ? t('sp.openPassInstant', { n: prog.level })
        : t('sp.openPass');
      acts.push(button(passLabel, () => {
        m.close();
        void app.router.goAtlas('star_path', 'star_pass');
      }, { variant: acts.length ? 'secondary' : 'primary' }));
    }
    foot.replaceChildren(...acts);

    if (!scrolledOnce) {
      scrolledOnce = true;
      requestAnimationFrame(() => {
        const idx = Math.max(0, Math.min(STAR_PATH_TIERS.length - 1, prog.level));
        scrollToTier(list.children[idx] as HTMLElement | undefined, false);
      });
    }
  };

  const renderQuests = () => {
    const active = passActive();
    const { state } = ensureDailyQuests(p, undefined, active);
    const st = ensureStreak(p);
    const streakClaimable = canClaimStreakToday(p);
    const streakRestorable = canRestoreStreak(p);
    const activeDay = Math.max(1, Math.min(7, st.count || 1));

    const streakGrid = h('div.sp-streak-grid', null, STREAK_REWARDS.map((d) => {
      const done = st.lastClaimDate !== '' && (d.day < activeDay || (d.day === activeDay && !streakClaimable && st.count >= d.day));
      const ready = streakClaimable && d.day === activeDay;
      const rewNodes: HTMLElement[] = [];
      if (d.rays) rewNodes.push(h('span.sp-sday-chip', null, [icon('ray', 'icon icon-ray'), `+${d.rays}`]));
      if (d.tickets) rewNodes.push(h('span.sp-sday-chip', null, [icon('ticket'), `+${d.tickets}`]));
      const cls = `sp-sday${done ? '.is-done' : ready ? '.is-ready' : ''}${d.day === 7 ? '.is-top' : ''}`;
      return h(`div.${cls}`, null, [
        h('b', null, t('sp.streakDay', { n: d.day })),
        h('span.sp-sday-rew', null, rewNodes),
        done ? h('span.sp-sday-ic', null, icon('check')) : null,
      ]);
    }));

    const streakActs: HTMLElement[] = [];
    if (streakRestorable) {
      const canUse = (p.adSkipTickets ?? 0) > 0 || app.money.rewardedOffer;
      if (canUse) {
        streakActs.push(button(t('sp.streakRestore', { n: (st.brokenFrom ?? 1) + 1 }), async () => {
          const ok = await claimMetaReward(app, 'streak_restore');
          if (!ok) return;
          restoreStreak(p);
          track('streak_claim', { day: p.streak?.count ?? 1, rays: 0, tickets: 0, restored: true });
          app.runs.persistProfile(true);
          renderAll();
        }, { variant: streakClaimable ? 'secondary' : 'primary' }));
      }
    }
    if (streakClaimable) {
      const claimStreakBtn = button(t('sp.streakClaim', { n: activeDay }), () => {
        const origin = pointOf(claimStreakBtn);
        const beforeLvl = starPathProgress(ensureStarPath(p).xp).level;
        const res = claimStreakToday(p, { passActive: active });
        if (!res.ok) return;
        const afterLvl = starPathProgress(ensureStarPath(p).xp).level;
        track('streak_claim', { day: res.day, rays: res.raysAdded, tickets: res.ticketsAdded });
        if (res.ticketsAdded > 0) track('ticket_earn', { source: `streak:${res.day}`, count: res.ticketsAdded, balance: app.money.tickets });
        app.svc.audio.bell(5);
        app.runs.persistProfile(res.ticketsAdded > 0);
        renderAll();
        const bar = head.querySelector<HTMLElement>('.sp-bar');
        if (res.raysAdded > 0) uiRaysFlight(app, origin, bar, { rays: res.raysAdded, leveledUp: afterLvl > beforeLvl });
        if (res.ticketsAdded > 0) {
          void playClaimCeremony(app, {
            kicker: t('sp.streakDone', { n: res.day }),
            title: rewardLabel({ kind: 'tickets', count: res.ticketsAdded }),
            thumbs: [rewardThumb({ kind: 'tickets', count: res.ticketsAdded }, 84)],
            fromEl: origin,
          });
        }
      });
      streakActs.push(claimStreakBtn);
    }

    const shieldLine = h('p.sp-shield', null, [
      icon('shield'),
      h('span', null, st.shieldUsed ? t('sp.streakShieldUsed') : t('sp.streakShieldReady')),
    ]);

    const qList = h('div.sp-qlist', null, state.quests.map((item, idx) => {
      const def = questDef(item.id);
      if (!def) return null;
      const done = item.progress >= def.target;
      const pct = Math.min(100, Math.round((item.progress / def.target) * 100));
      const canSwap = !item.claimed && !done && (state.rerollsUsed ?? 0) < 1;
      const canDouble = !item.claimed && done && canDoubleQuestToday(p) && ((p.adSkipTickets ?? 0) > 0 || app.money.rewardedOffer);
      const qTitle = dict().sp.quest[item.id] ?? item.id;

      const right: HTMLElement[] = [];
      if (item.claimed) {
        right.push(h('span.sp-qdone', null, [icon('check'), t('sp.claimed')]));
      } else if (done) {
        if (canDouble) {
          const hasT = (p.adSkipTickets ?? 0) > 0;
          const b2 = h('button.sp-qbtn.x2', { type: 'button' }, [
            icon(hasT ? 'ticket' : 'video'),
            t('sp.doubleQuest', { n: def.rays * 2 }),
          ]);
          b2.addEventListener('click', async () => {
            const origin = pointOf(b2);
            b2.disabled = true;
            const ok = await claimMetaReward(app, 'quest_double');
            if (!ok) {
              b2.disabled = false;
              return;
            }
            const beforeLvl = starPathProgress(ensureStarPath(p).xp).level;
            const qRes = claimDailyQuest(p, idx, { doubled: true, passActive: active });
            const afterLvl = starPathProgress(ensureStarPath(p).xp).level;
            track('quest_claim', { id: item.id, rays: qRes.raysAdded, doubled: true });
            app.svc.audio.bell(6);
            app.runs.persistProfile(true);
            renderAll();
            uiRaysFlight(app, origin, head.querySelector<HTMLElement>('.sp-bar'), { rays: qRes.raysAdded, leveledUp: afterLvl > beforeLvl });
          });
          right.push(b2);
        }
        const b1 = h('button.sp-qbtn.claim', { type: 'button' }, [icon('ray', 'icon icon-ray'), `${t('sp.claim')} +${def.rays}`]);
        b1.addEventListener('click', () => {
          const origin = pointOf(b1);
          const beforeLvl = starPathProgress(ensureStarPath(p).xp).level;
          const qRes = claimDailyQuest(p, idx, { passActive: active });
          const afterLvl = starPathProgress(ensureStarPath(p).xp).level;
          track('quest_claim', { id: item.id, rays: qRes.raysAdded, doubled: false });
          app.svc.audio.bell(5);
          app.runs.persistProfile();
          renderAll();
          uiRaysFlight(app, origin, head.querySelector<HTMLElement>('.sp-bar'), { rays: qRes.raysAdded, leveledUp: afterLvl > beforeLvl });
        });
        right.push(b1);
      } else {
        right.push(h('span.sp-qrew', null, [icon('ray', 'icon icon-ray'), t('sp.raysShort', { n: def.rays })]));
        if (canSwap) {
          const sw = h('button.sp-qswap', { type: 'button' }, [icon('again'), t('sp.reroll')]);
          sw.addEventListener('click', () => {
            if (!rerollDailyQuest(p, idx)) return;
            app.svc.audio.click();
            uiTapBurst(app, sw, { radius: 38, sparks: 12 });
            app.runs.persistProfile();
            renderAll();
          });
          right.push(sw);
        }
      }

      return h(`div.sp-qrow${done && !item.claimed ? '.is-ready' : ''}${item.claimed ? '.is-done' : ''}`, null, [
        h('div.sp-qmain', null, [
          h('div.sp-qtop', null, [
            h('b', null, qTitle),
            h('span.sp-qnum', null, `${Math.min(item.progress, def.target)} / ${def.target}`),
          ]),
          h('div.sp-qbar', null, [h('i', { style: { width: `${pct}%` } })]),
        ]),
        h('div.sp-qacts', null, right),
      ]);
    }));

    const left = untilMidnight();
    const streakSub = streakClaimable
      ? t('sp.streakClaim', { n: activeDay })
      : st.lastClaimDate === todayKey()
        ? t('sp.streakDone', { n: activeDay })
        : t('sp.streakNeedPlay');
    body.replaceChildren(
      h('section.sp-sec', null, [
        h('h3.gb-section', null, [t('sp.streakHead'), h('small', null, streakSub)]),
        streakGrid,
        shieldLine,
        streakActs.length ? h('div.sp-streak-acts', null, streakActs) : null,
      ]),
      h('section.sp-sec', null, [
        h('h3.gb-section', null, [t('sp.questsHead'), h('small', null, t('sp.allBonus', { n: ALL_QUESTS_BONUS_RAYS }))]),
        qList,
        h('p.sp-timer', null, t('sp.nextQuests', left)),
      ]),
    );
    foot.replaceChildren();
  };

  const renderAll = () => {
    renderHeader();
    if (tab === 'path') renderPath();
    else renderQuests();
  };

  renderAll();
  return void m;
}

async function claimMetaReward(app: App, placement: string): Promise<boolean> {
  const claim = await app.money.claimRewardedOrTicket(placement);
  return claim.ok;
}

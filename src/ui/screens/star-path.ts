import { track } from '@/analytics';
import type { App } from '@/game/app';
import { dict, named, num, t } from '@/i18n';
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
import { button, modal, toast } from '../widgets';

/**
 * Единое 2-вкладочное окно «Звёздный путь и Задания» (SP.4).
 * Фиксированная шапка с общей полосой уровня, чтобы сбор награды за задание или серию
 * сразу докручивал прогресс на глазах игрока и зажигал золотую искру на вкладке Пути.
 */

function rewardLabel(r: TierReward): string {
  const d = dict();
  switch (r.kind) {
    case 'tickets':
      return t('sp.ticketsCount', { n: r.count });
    case 'sky':
      return t('sp.deckReward', { name: named('sky', r.id).name });
    case 'cosmetic': {
      const [slot, id] = r.id.split(':') as [string, string];
      if (slot === 'back') return t('sp.backReward', { name: d.cosmetic.back[id] ?? id });
      if (slot === 'sky') return t('sp.skyReward', { name: d.cosmetic.sky[id] ?? id });
      if (slot === 'cross') return t('sp.crossReward', { name: d.cosmetic.cross[id] ?? id });
      if (slot === 'frame') return t('sp.frameReward', { name: d.sp.frames[id] ?? id });
      return id;
    }
    case 'title':
      return t('sp.titleReward', { name: d.sp.titles[r.id] ?? r.id });
    case 'perk':
      return t('sp.bodies2Reward');
    case 'bundle':
      return r.items.map(rewardLabel).join(' + ');
  }
}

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
        ready ? h('span.sp-spark', { attrs: { 'aria-hidden': 'true' } }, icon('star')) : null,
      ]);
      b.addEventListener('click', () => {
        if (tab === id) return;
        app.svc.audio.click();
        tab = id;
        renderAll();
      });
      b.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          tab = tab === 'path' ? 'quests' : 'path';
          renderAll();
          (head.querySelector(`.sp-tab[aria-selected="true"]`) as HTMLElement | null)?.focus();
        }
      });
      return b;
    };

    const pct = Math.round(prog.ratio * 100);
    const lvlLabel = prog.prestige > 0 ? `${t('sp.lvl', { n: prog.level })} (${t('sp.prestige', { n: prog.prestige })})` : t('sp.lvl', { n: prog.level });
    head.replaceChildren(
      h('div.sp-tabs', { attrs: { role: 'tablist' } }, [
        makeTab('path', t('sp.tabPath'), pathReady),
        makeTab('quests', t('sp.tabQuests'), questReady),
      ]),
      h('div.sp-meter', null, [
        h('div.sp-meter-top', null, [
          h('b.sp-lvl', null, lvlLabel),
          h('span.sp-rays', null, t('sp.raysProgress', { cur: num(prog.inLevel), need: num(prog.needed) })),
          active ? h('span.sp-pass-on', null, t('sp.passActive')) : null,
        ]),
        h('div.sp-bar', { attrs: { role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' } }, [
          h('i', { style: { width: `${pct}%` } }),
        ]),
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

      if (ready) {
        const b = h(`button.${cls}`, { type: 'button' }, [
          h('span.sp-cell-lbl', null, label),
          h('span.sp-cell-st', null, t('sp.claim')),
        ]);
        b.addEventListener('click', () => {
          const out = claimStarPathTier(p, level, lane, active);
          if (!out.claimed) return;
          track('pass_claim', { level, track: lane, reward: reward.kind });
          if (out.ticketsAdded > 0) track('ticket_earn', { source: `path:${level}:${lane}`, count: out.ticketsAdded, balance: app.money.tickets });
          app.svc.audio.bell(5);
          app.runs.persistProfile(out.ticketsAdded > 0);
          toast(label, 'info');
          renderAll();
        });
        return b;
      }

      const statusEl = done
        ? h('span.sp-cell-st.ok', null, [icon('check'), t('sp.claimed')])
        : lockedPass
          ? h('span.sp-cell-st.dim', null, [icon('lock'), t('sp.needPass')])
          : h('span.sp-cell-st.dim', null, t('sp.locked', { n: level }));

      return h(`div.${cls}`, null, [
        h('span.sp-cell-lbl', null, label),
        statusEl,
      ]);
    };

    const list = h('div.sp-track-list');
    for (const tier of STAR_PATH_TIERS) {
      const reached = tier.level <= prog.level;
      const row = h(`div.sp-tier${reached ? '.is-on' : ''}`, null, [
        makeCell(tier.level, 'free', tier.free),
        h('div.sp-node', null, [h('b', null, String(tier.level)), h('small', null, `+${tier.step}`)]),
        makeCell(tier.level, 'premium', tier.premium),
      ]);
      list.append(row);
    }

    const railHead = h('div.sp-rail-head', null, [
      h('span', null, t('sp.freeTrack')),
      h('span.sp-rail-mid', null, t('sp.lvl', { n: prog.level })),
      h('span.prem', null, t('sp.passTrack')),
    ]);

    const scrollLeft = h('button.sp-arrow.l', { type: 'button', attrs: { 'aria-label': '←' } }, icon('back'));
    const scrollRight = h('button.sp-arrow.r', { type: 'button', attrs: { 'aria-label': '→' } }, icon('chevron'));
    scrollLeft.addEventListener('click', () => list.scrollBy({ left: -320, behavior: app.settings.reduceMotion ? 'auto' : 'smooth' }));
    scrollRight.addEventListener('click', () => list.scrollBy({ left: 320, behavior: app.settings.reduceMotion ? 'auto' : 'smooth' }));

    body.replaceChildren(railHead, h('div.sp-rail-wrap', null, [scrollLeft, list, scrollRight]));

    const readyTotal = unclaimedStarPathCount(p, active);
    const acts: HTMLElement[] = [];
    if (readyTotal >= 1) {
      acts.push(button(t('sp.claimAll', { n: readyTotal }), () => {
        const res = claimAllStarPath(p, active);
        if (!res.count) return;
        track('pass_claim', { level: prog.level, track: active ? 'premium' : 'free', reward: `batch:${res.count}` });
        if (res.ticketsAdded > 0) track('ticket_earn', { source: 'path:batch', count: res.ticketsAdded, balance: app.money.tickets });
        app.svc.audio.bell(6);
        app.runs.persistProfile(res.ticketsAdded > 0);
        toast(t('sp.claimAll', { n: res.count }), 'info');
        renderAll();
      }));
    }
    if (!active) {
      acts.push(button(t('sp.openPass'), () => {
        m.close();
        void app.router.goAtlas('star_path', 'star_pass');
      }, { variant: acts.length ? 'secondary' : 'primary' }));
    }
    foot.replaceChildren(...acts);

    // Автопрокрутка к текущему уровню
    requestAnimationFrame(() => {
      const idx = Math.max(0, Math.min(STAR_PATH_TIERS.length - 1, prog.level));
      const target = list.children[idx] as HTMLElement | undefined;
      target?.scrollIntoView({ block: 'nearest', inline: 'center' });
    });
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
      if (d.rays) rewNodes.push(h('span.sp-sday-rays', null, `+${d.rays}`));
      if (d.tickets) rewNodes.push(h('span.sp-sday-tix', null, t('sp.ticketsCount', { n: d.tickets })));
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
      streakActs.push(button(t('sp.streakClaim', { n: activeDay }), () => {
        const res = claimStreakToday(p, { passActive: active });
        if (!res.ok) return;
        track('streak_claim', { day: res.day, rays: res.raysAdded, tickets: res.ticketsAdded });
        if (res.ticketsAdded > 0) track('ticket_earn', { source: `streak:${res.day}`, count: res.ticketsAdded, balance: app.money.tickets });
        app.svc.audio.bell(5);
        app.runs.persistProfile(res.ticketsAdded > 0);
        renderAll();
      }));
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
            b2.disabled = true;
            const ok = await claimMetaReward(app, 'quest_double');
            if (!ok) {
              b2.disabled = false;
              return;
            }
            const qRes = claimDailyQuest(p, idx, { doubled: true, passActive: active });
            track('quest_claim', { id: item.id, rays: qRes.raysAdded, doubled: true });
            app.svc.audio.bell(6);
            app.runs.persistProfile(true);
            renderAll();
          });
          right.push(b2);
        }
        const b1 = h('button.sp-qbtn.claim', { type: 'button' }, t('sp.claim'));
        b1.addEventListener('click', () => {
          const qRes = claimDailyQuest(p, idx, { passActive: active });
          track('quest_claim', { id: item.id, rays: qRes.raysAdded, doubled: false });
          app.svc.audio.bell(5);
          app.runs.persistProfile();
          renderAll();
        });
        right.push(b1);
      } else {
        right.push(h('span.sp-qrew', null, t('sp.raysShort', { n: def.rays })));
        if (canSwap) {
          const sw = h('button.sp-qswap', { type: 'button' }, [icon('again'), t('sp.reroll')]);
          sw.addEventListener('click', () => {
            if (!rerollDailyQuest(p, idx)) return;
            app.svc.audio.click();
            app.runs.persistProfile();
            renderAll();
          });
          right.push(sw);
        }
      }

      return h(`div.sp-qrow${done ? '.is-ready' : ''}${item.claimed ? '.is-done' : ''}`, null, [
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

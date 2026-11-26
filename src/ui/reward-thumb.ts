import { cardBack, cardFace } from '@/art/card';
import { crossEffect, skyTheme } from '@/art/cosmetics';
import { DEFAULT_NEBULA } from '@/art/nebula';
import { skyMiniature } from '@/art/sky-miniature';
import type { Card, Glyph, Suit } from '@/core/types';
import { dict, named, t } from '@/i18n';
import type { Profile } from '@/meta/profile';
import {
  STAR_PATH_TIERS,
  ensureStarPath,
  starPathProgress,
  type StarPathTier,
  type TierReward,
} from '@/meta/star-path';
import { canvasImg, dpr, h } from './dom';
import { icon } from './icons';
import { drawCrossSwatchCanvas } from './preview-stage';

const DECK_PREVIEW: Record<string, [number, Suit, Glyph?][]> = {
  classic: [[9, 'sun'], [5, 'moon'], [7, 'star']],
  twins: [[7, 'sun'], [4, 'moon'], [7, 'sun']],
  wanderer: [[8, 'comet'], [2, 'star'], [6, 'comet']],
  abyss: [[1, 'moon'], [3, 'sun'], [2, 'star']],
  gilded: [[3, 'sun'], [7, 'sun', 'gilded'], [9, 'sun']],
  astrolabe: [[9, 'moon', 'prism'], [9, 'star', 'radiant'], [8, 'sun', 'glass']],
};

const MAJOR_LEVELS = new Set([3, 7, 10, 15, 25, 30]);

/** Короткая читаемая подпись награды Звёздного пути (без средних точек ·). */
export function rewardLabel(r: TierReward): string {
  const d = dict();
  switch (r.kind) {
    case 'tickets': {
      const n = r.count;
      if (t('sp.ticketsCount', { n }).includes('билет')) {
        const mod10 = n % 10;
        const mod100 = n % 100;
        const word = mod10 === 1 && mod100 !== 11 ? 'билет' : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? 'билета' : 'билетов';
        return `${n} ${word}`;
      }
      return n === 1 ? '1 ticket' : `${n} tickets`;
    }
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

/**
 * Рисованная миниатюра любой награды Звёздного пути (SP.5):
 * колоды — мини-веер карт, рубашки — гравюра cardBack, небеса — skyMiniature,
 * вспышки — drawCrossSwatchCanvas, билеты — карточка с множителем ×N, титулы/рамки — медальон.
 */
export function rewardThumb(r: TierReward, size = 44): HTMLElement {
  if (r.kind === 'bundle') {
    const primary = r.items.find((x) => x.kind === 'cosmetic' || x.kind === 'sky') ?? r.items[0];
    if (primary) return rewardThumb(primary, size);
  }
  const wrap = h('span.sp-thumb', { style: `--sz: ${size}px`, attrs: { 'aria-hidden': 'true' } });
  if (r.kind === 'sky') {
    wrap.classList.add('is-deck');
    const cards = DECK_PREVIEW[r.id] ?? DECK_PREVIEW.classic!;
    const cw = Math.max(16, Math.round(size * 0.42));
    cards.forEach(([rank, suit, glyph], i) => {
      const k = i - 1;
      const c: Pick<Card, 'suit' | 'rank' | 'glyph'> = glyph ? { suit, rank, glyph } : { suit, rank };
      const img = canvasImg(cardFace(c, cw, dpr()), cw * 1.24, (cw / 0.7) * 1.24, 'sp-thumb-card');
      img.style.transform = `translate(-50%, -50%) translateX(${Math.round(k * cw * 0.4)}px) rotate(${k * 14}deg)`;
      wrap.append(img);
    });
    return wrap;
  }
  if (r.kind === 'cosmetic') {
    const [slot, id] = r.id.split(':') as [string, string];
    if (slot === 'back') {
      wrap.classList.add('is-back');
      const bw = Math.max(22, Math.round(size * 0.62));
      wrap.append(canvasImg(cardBack(bw, dpr(), id), bw * 1.24, (bw / 0.7) * 1.24, 'sp-thumb-back'));
      return wrap;
    }
    if (slot === 'sky') {
      wrap.classList.add('is-sky');
      const th = skyTheme(id);
      wrap.append(canvasImg(skyMiniature(th.palette ?? DEFAULT_NEBULA, size * 1.2, size * 1.2, dpr()), size, size, 'sp-thumb-fill'));
      return wrap;
    }
    if (slot === 'cross') {
      wrap.classList.add('is-cross');
      wrap.append(canvasImg(drawCrossSwatchCanvas(crossEffect(id), size, size, dpr()), size, size, 'sp-thumb-fill'));
      return wrap;
    }
    wrap.classList.add('is-medal');
    wrap.append(icon('star'));
    return wrap;
  }
  if (r.kind === 'tickets') {
    wrap.classList.add('is-tickets');
    wrap.append(icon('ticket'), h('b.sp-thumb-num', null, `×${r.count}`));
    return wrap;
  }
  if (r.kind === 'perk') {
    wrap.classList.add('is-medal');
    wrap.append(icon('midnight'));
    return wrap;
  }
  wrap.classList.add('is-medal');
  wrap.append(icon('hall'));
  return wrap;
}

/** Главная награда для показа на карточке: первая готовая к сбору или следующая по уровню. */
export function featuredStarPathReward(p: Profile, passActive: boolean): { reward: TierReward; level: number; ready: boolean } {
  const sp = ensureStarPath(p);
  const prog = starPathProgress(sp.xp);
  for (const tier of STAR_PATH_TIERS) {
    if (tier.level > prog.level) break;
    if (!sp.claimedFree.includes(tier.level)) return { reward: tier.free, level: tier.level, ready: true };
    if (passActive && !sp.claimedPremium.includes(tier.level)) return { reward: tier.premium, level: tier.level, ready: true };
  }
  const next = STAR_PATH_TIERS.find((x) => x.level === prog.level + 1) ?? STAR_PATH_TIERS[STAR_PATH_TIERS.length - 1]!;
  return { reward: next.free, level: next.level, ready: false };
}

/** Ближайшая крупная веха на дорожке (колода, 2-я волна тел или финальный комплект). */
export function nextMajorStarPathTier(level: number): StarPathTier {
  return STAR_PATH_TIERS.find((x) => x.level > level && MAJOR_LEVELS.has(x.level))
    ?? STAR_PATH_TIERS[STAR_PATH_TIERS.length - 1]!;
}

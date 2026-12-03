import { chartIcon, omenSigil, ritualIcon } from '@/art/sigil';
import { canTakeChoice, currentChoice, type Choice } from '@/core/choices';
import { COMBOS } from '@/core/content/combos';
import { omenDef } from '@/core/content/omens';
import type { ComboId, RunState } from '@/core/types';
import type { App } from '@/game/app';
import { named, t } from '@/i18n';
import { bonusLine } from './bonus';
import { canvasImg, dpr, h } from './dom';
import { mentorPortrait } from './mentor';
import { lightButton, sceneRibbon, sceneWindow } from './scene-window';
import { omenTooltip } from './hud';
import { attachTooltip, button, hideTooltip, withCoin, type ModalHandle } from './widgets';
import { sellPrice } from '@/core/shop';

/** Что делать с вариантом: решает экран, на котором выбор открыт (ритуалу нужны цели). */
export interface ChoiceHandlers {
  /** `replace` — uid своего Знамения, которое отдаётся за выбранное при полном ряде (OB). */
  take(index: number, option: string, close: () => void, replace?: number): void;
  skip(): void;
}

/** Строка варианта: значок, имя, уровень (у карт созвездий) и бонус. */
interface OptionView {
  icon: HTMLCanvasElement;
  name: string;
  level: string | null;
  bonus: string;
}

/** Выборы строками — пакет и стартовое Знамение онбординга; дар ночи, Комета и Телескоп — свои сцены. */
type RowChoice = Extract<Choice, { kind: 'pack' | 'starterOmen' }>;

/** Как показать вариант выбора каждого вида: новый вид без вида — ошибка типов. */
const OPTION_VIEWS: { [K in RowChoice['kind']]: (run: RunState, choice: Extract<RowChoice, { kind: K }>, id: string) => OptionView } = {
  starterOmen(_run, _choice, id) {
    const def = omenDef(id);
    const { name, desc } = named('omen', id, def.vars?.(def.initialData?.() ?? {}) ?? {});
    return { icon: canvasImg(omenSigil(id, 48, dpr()), 48), name, level: null, bonus: desc };
  },
  pack(run, choice, id) {
    if (choice.pack === 'omen') {
      const def = omenDef(id);
      const { name, desc } = named('omen', id, def.vars?.(def.initialData?.() ?? {}) ?? {});
      return { icon: canvasImg(omenSigil(id, 48, dpr()), 48), name, level: null, bonus: desc };
    }
    if (choice.pack === 'chart') {
      const combo = id as ComboId;
      const lv = run.comboLevels[combo];
      const def = COMBOS[combo];
      return {
        icon: canvasImg(chartIcon(combo, 48, dpr()), 48),
        name: t(`combo.${combo}`),
        level: t('shop.chartLevel', { from: lv, to: lv + 1 }),
        bonus: t('shop.chartBonus', { combo: t(`combo.${combo}`), light: def.levelLight, mult: def.levelMult }),
      };
    }
    const { name, desc } = named('ritual', id);
    return { icon: canvasImg(ritualIcon(id, 48, dpr()), 48), name, level: null, bonus: desc };
  },
};

/** Заголовок сцены: что за выбор и «одно из N». */
function ribbon(choice: RowChoice): [string, string] {
  switch (choice.kind) {
    case 'starterOmen':
      return [t('shop.starterTitle'), t('shop.starterSub')];
    case 'pack':
      return [t('shop.packTitle'), `${named('pack', choice.pack).name} · ${t('shop.oneOfThree')}`];
  }
}

/**
 * Сцена «Выбери одно» (TD.7): текущий выбор из очереди `run.pending` — варианты строками,
 * взять один или пропустить. Одна сцена для пакета, стартового Знамения (ONB.3) и др.;
 * дар ночи — веером в `ui/gift.ts`. `null` — выбирать нечего.
 */
export function showChoice(app: App, run: RunState, handlers: ChoiceHandlers): ModalHandle | null {
  const choice = currentChoice(run);
  if (!choice || (choice.kind !== 'pack' && choice.kind !== 'starterOmen')) return null;
  app.svc.audio.ignite(1);
  let handle: ModalHandle | null = null;
  const mandatory = choice.kind === 'starterOmen';
  // Ряд Знамений полон: вариант берётся заменой своего (OB) — касанием своего Знамения в ряду внизу
  const full = !canTakeChoice(run) && (choice.kind === 'starterOmen' || choice.pack === 'omen');
  const view = OPTION_VIEWS[choice.kind] as (run: RunState, choice: RowChoice, id: string) => OptionView;
  let picked: number | null = null;
  const strip = full ? h('div.give-strip') : null;
  const close = () => handle?.close();
  const paintStrip = () => {
    if (!strip) return;
    hideTooltip();
    rows.forEach((r, i) => {
      r.classList.toggle('giving', i === picked);
      // Выбранная строка снимает выбор той же кнопкой — и так и называется (FB.6)
      const [replace, cancel] = r.querySelectorAll('.take .swap > span');
      replace?.classList.toggle('off', i === picked);
      cancel?.classList.toggle('off', i !== picked);
    });
    strip.classList.toggle('on', picked !== null);
    // Обе подсказки в одной ячейке, видна одна: высота строки не меняется при выборе (ничего не скачет)
    strip.replaceChildren(
      h('div.give-hints', null, [
        h(`p.hint${picked === null ? '' : '.off'}`, null, t('shop.replacePick')),
        h(`p.hint.on${picked === null ? '.off' : ''}`, null, t('shop.replaceHint', { name: named('omen', choice.options[picked ?? 0]!).name })),
      ]),
      h('div.owned-omens', null, run.omens.map((o) => {
        const give = () => {
          hideTooltip();
          if (picked !== null) handlers.take(picked, choice.options[picked]!, close, o.uid);
        };
        // Своё Знамение можно рассмотреть до замены (FB.5): мышью — наведением, пальцем — касанием.
        // Мышью и с клавиатуры (Enter даёт клик с detail 0) нажатие отдаёт сразу, на телефоне отдаёт
        // кнопка в табличке: первое касание — посмотреть (FB.6)
        const slot = h('button.omen-slot', {
          type: 'button',
          ariaLabel: named('omen', o.id).name,
          onclick: (e: MouseEvent) => {
            if (picked === null || !(e.detail === 0 || matchMedia('(hover: hover) and (pointer: fine)').matches)) return;
            // Знамение уже отдано: табличке attachTooltip открываться незачем
            e.stopImmediatePropagation();
            give();
          },
        }, canvasImg(omenSigil(o.id, 44, dpr()), 44));
        attachTooltip(slot, () => {
          const tip = omenTooltip(o);
          if (picked !== null) {
            // За что отдаёшь — уже сказано строкой над рядом; в кнопке только действие и выручка
            const label = h('span', null, [t('shop.give'), ' · ', withCoin(`+${sellPrice(o.id)}`)]);
            tip.append(button(label, give, { className: 'tip-give', variant: 'secondary' }));
          }
          return tip;
        });
        return h(`div.owned-omen${picked !== null ? '.give' : ''}`, null, [
          slot,
          picked !== null ? h('span.give-badge', null, withCoin(`+${sellPrice(o.id)}`)) : null,
        ]);
      })),
    );
  };
  const rows = choice.options.map((id, i) => {
    const v = view(run, choice, id);
    const take = () => {
      if (!full) return handlers.take(i, id, close);
      picked = picked === i ? null : i;
      paintStrip();
    };
    return h('article.ware', { style: { animationDelay: `${i * 0.08}s` } }, [
      h('div.ware-icon', null, v.icon),
      h('div.ware-name', null, [v.name, v.level ? h('span.ware-level', null, v.level) : null]),
      h('div.ware-bonus', null, bonusLine(v.bonus)),
      // Оба слова в одной ячейке, видно одно: ширина кнопки не меняется при выборе (ничего не скачет)
      button(full ? h('span.swap', null, [h('span', null, t('shop.replace')), h('span.off', null, t('shop.replaceCancel'))]) : t('shop.take'), take, { className: `take${full ? ' replace' : ''}` }),
    ]);
  });
  paintStrip();
  const [title, sub] = ribbon(choice);
  const mentorIntro = mandatory
    ? h('div.starter-mentor', null, h('div.mentor-say', null, [
        mentorPortrait(44),
        h('div.mentor-line', null, [h('div.mentor-name', null, t('mentor.name')), h('p.starter-mentor-say', null, t('shop.starterSay'))]),
      ]))
    : null;
  handle = sceneWindow({
    className: mandatory ? 'pack-scene starter-scene' : 'pack-scene',
    label: title,
    mid: [sceneRibbon(title, sub), mentorIntro, h('div.ware-list', null, rows)],
    // Свой ряд — в нижней панели сцены: виден всегда, даже на низком экране, где список прокручивается
    acts: mandatory
      ? [strip]
      : [strip, h('div.scene-lights', null, lightButton('again', t('shop.skip'), () => {
          handle?.close();
          handlers.skip();
        }, true))],
  });
  if (mandatory) handle.el.querySelector<HTMLElement>('.take')?.focus({ preventScroll: true });
  return handle;
}

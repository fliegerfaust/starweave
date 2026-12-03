import { RuleError } from './errors';
import { rollGift, skipGift, takeGift, type GiftOffer } from './gift';
import { walk } from './route';
import { canTakeTrophy, takeTrophy, type TrophyOffer } from './trophy';
import { takeComet, takeScope, type CometTrade, type ScopeUpgrade } from './wonders';
import { createOmen } from './omen-instance';
import { applyRitual, omenSlots, replaceOmen } from './shop';
import type { ComboId, PackKind, RunState } from './types';

/**
 * Выбор «возьми одно из нескольких» в очереди `run.pending` (TD.7): пакет Обсерватории и
 * дар ночи (GF.1), Комета и Телескоп (RT.4), трофей Затмения (TR.1). Пророчество встанет
 * сюда же — новым вариантом и строкой в `CHOICE_KINDS`.
 */
export type Choice =
  | { kind: 'pack'; pack: PackKind; options: string[] }
  | { kind: 'gift'; options: GiftOffer[]; rerolled?: boolean }
  /** Комета на пути главы (RT.4): обмен 1 из 3 или мимо. */
  | { kind: 'comet'; options: CometTrade[] }
  /** Телескоп на пути главы (RT.4): улучшение 1 из 3 или мимо. */
  | { kind: 'telescope'; options: ScopeUpgrade[] }
  /** После победы над Затмением (TR.1): приручить или парное Знамение. */
  | { kind: 'trophy'; options: TrophyOffer[] }
  /** Бесплатный выбор 1 из 3 стартовых Знамений после 1-й ночи онбординга (ONB.1). */
  | { kind: 'starterOmen'; options: string[] };

/** Как взять вариант выбора каждого вида. `targets` — карты колоды для ритуала. */
interface ChoiceKindDef<C extends Choice> {
  /** Можно ли взять хоть что-то (Знамений некуда ставить и нечего заменить — нельзя). */
  canTake(run: RunState, choice: C, replace?: number): boolean;
  take(run: RunState, choice: C, index: number, targets: number[], replace?: number): void;
  /** Что даёт отказ: у дара — золото «чистого неба». */
  skip?(run: RunState, choice: C): void;
  /** После выбора или отказа: Комета и Телескоп — шаг пути пройден. */
  done?(run: RunState): void;
}

/** `Record` по видам: новый вид выбора без правил взятия — ошибка типов. */
const CHOICE_KINDS: { [K in Choice['kind']]: ChoiceKindDef<Extract<Choice, { kind: K }>> } = {
  pack: {
    canTake: (run, choice, replace) => choice.pack !== 'omen' || run.omens.length < omenSlots(run) || replace !== undefined,
    take(run, choice, index, targets, replace) {
      const option = choice.options[index]!;
      // Полный ряд: своё Знамение продаётся, новое встаёт на его место (OB)
      if (choice.pack === 'omen' && replace !== undefined) replaceOmen(run, replace, option);
      else if (choice.pack === 'omen') run.omens.push(createOmen(run, option));
      else if (choice.pack === 'chart') run.comboLevels[option as ComboId] += 1;
      // Ритуал из пакета бесплатен, но требует целей
      else applyRitual(run, option, targets);
    },
  },
  gift: {
    canTake: () => true,
    take: (run, choice, index) => takeGift(run, choice.options[index]!),
    skip: (run) => skipGift(run),
  },
  comet: {
    canTake: () => true,
    take: (run, choice, index) => takeComet(run, choice.options[index]!),
    done: walk,
  },
  telescope: {
    canTake: () => true,
    take: (run, choice, index) => takeScope(run, choice.options[index]!),
    done: walk,
  },
  trophy: {
    // Приручить можно всегда; Знамение без свободного слота не возьмётся (проверка в take)
    canTake: (run, choice, replace) => choice.options.some((o) => canTakeTrophy(run, o, replace)),
    take: (run, choice, index, _targets, replace) => takeTrophy(run, choice.options[index]!, replace),
  },
  starterOmen: {
    canTake: (run, _choice, replace) => run.omens.length < omenSlots(run) || replace !== undefined,
    take(run, choice, index, _targets, replace) {
      const id = choice.options[index]!;
      if (replace !== undefined) replaceOmen(run, replace, id);
      else run.omens.push(createOmen(run, id));
    },
    done: walk,
  },
};

type AnyKind = ChoiceKindDef<Choice>;
const kindOf = (choice: Choice) => CHOICE_KINDS[choice.kind] as AnyKind;

/** Поставить выбор в очередь: игрок увидит его, когда дойдёт черёд. */
export function offer(run: RunState, choice: Choice): void {
  run.pending.push(choice);
}

/** Выбор, который игрок видит сейчас, или null. */
export function currentChoice(run: RunState): Choice | null {
  return run.pending[0] ?? null;
}

/** Можно ли взять вариант текущего выбора. */
export function canTakeChoice(run: RunState): boolean {
  const choice = currentChoice(run);
  return !!choice && kindOf(choice).canTake(run, choice);
}

/** Взять вариант `index` текущего выбора. */
export function choose(run: RunState, index: number, targets: number[] = [], replace?: number): void {
  const choice = currentChoice(run);
  if (!choice || !Number.isInteger(index) || index < 0 || index >= choice.options.length) throw new RuleError('nothing');
  const def = kindOf(choice);
  if (!def.canTake(run, choice, replace)) throw new RuleError('noSlots');
  def.take(run, choice, index, targets, replace);
  run.pending.shift();
  def.done?.(run);
}

/** Отказаться от текущего выбора. */
export function skipChoice(run: RunState): void {
  const choice = currentChoice(run);
  if (!choice) throw new RuleError('nothing');
  const def = kindOf(choice);
  def.skip?.(run, choice);
  run.pending.shift();
  def.done?.(run);
}

/** Можно ли перебросить текущий Дар ночи (MN.2: 1 раз за главу и не чаще 1 раза на экран Дара). */
export function canRerollGift(run: RunState): boolean {
  const fair = run.daily || !!run.archive || !!run.challenge || !!run.tutorial;
  const choice = currentChoice(run);
  return !fair && !!choice && choice.kind === 'gift' && !choice.rerolled && run.giftRerollAnte !== run.ante;
}

/** Перебросить 3 варианта Дара ночи (ролик или билет). */
export function rerollGift(run: RunState): void {
  if (!canRerollGift(run)) throw new RuleError('nothing');
  const choice = currentChoice(run);
  if (!choice || choice.kind !== 'gift') throw new RuleError('nothing');
  choice.options = rollGift(run);
  choice.rerolled = true;
  run.giftRerollAnte = run.ante;
}

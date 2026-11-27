import { registry } from '@/core/content/registry';

/**
 * Каталог покупок (MN.4) — один на все площадки. Силу игры в бою не продаём:
 * только раздельные `no_ads` и `atlas_content` (+ legacy `atlas`), Стартовый набор,
 * 30-дневный сезонный Звёздный пропуск (`star_pass`), Билеты без рекламы (consumables),
 * тематические сеты оформления (небо + рубашка + вспышка Креста) и поддержка автора.
 *
 * Цены в Telegram Stars — здесь и в `server/src/catalog.ts` (тест сверяет 1-в-1).
 */

export type ProductKind = 'unlock' | 'cosmetic' | 'consumable' | 'tip';

/** Внешний вид: рубашка карт, небо за игрой или эффект вспышки Креста. */
export type CosmeticSlot = 'back' | 'sky' | 'cross';

export interface Product {
  id: string;
  kind: ProductKind;
  /** Цена в Telegram Stars. */
  stars: number;
  /** Что ещё открывает покупка: другие товары и предметы внешнего вида (`back:…`, `sky:…`, `cross:…`). */
  grants: string[];
  /** Только для площадок из списка (чаевые есть лишь в Telegram). */
  platforms?: readonly string[];
  /** Билеты без рекламы, начисляемые при оплате (consumable или разовый бонус набора). */
  tickets?: number;
  /** Длительность сезонного Звёздного пропуска в днях (30). */
  passDays?: number;
  /** Снятый с витрины legacy-товар (оставлен для обратной совместимости прежних покупок). */
  retired?: boolean;
}

export const PRODUCTS: Product[] = [
  // Новая матрица 0.7.24 (MN.4)
  { id: 'starter_pack', kind: 'unlock', stars: 150, grants: ['no_ads', 'back:wayfarer'], tickets: 10 },
  { id: 'no_ads', kind: 'unlock', stars: 200, grants: [] },
  { id: 'atlas_content', kind: 'unlock', stars: 200, grants: ['back:astrolabe', 'sky:astrolabe'] },
  { id: 'star_pass', kind: 'consumable', stars: 300, grants: [], passDays: 30 },
  { id: 'tickets_10', kind: 'consumable', stars: 75, grants: [], tickets: 10 },
  { id: 'tickets_30', kind: 'consumable', stars: 175, grants: [], tickets: 30 },
  { id: 'tickets_100', kind: 'consumable', stars: 450, grants: [], tickets: 100 },
  { id: 'set_aurora', kind: 'cosmetic', stars: 150, grants: ['sky:aurora', 'back:aurora', 'cross:aurora'] },
  { id: 'set_ember', kind: 'cosmetic', stars: 150, grants: ['sky:ember', 'back:comet', 'cross:ember'] },
  { id: 'set_eclipse', kind: 'cosmetic', stars: 150, grants: ['sky:eclipse', 'back:eclipse', 'cross:eclipse'] },
  // Legacy `atlas` остаётся для расшифровки старых покупок (полная сохранность no_ads и revive)
  { id: 'atlas', kind: 'unlock', stars: 250, grants: ['atlas_content', 'no_ads', 'legacy_free_revive', 'back:astrolabe', 'sky:astrolabe'], retired: true },
  { id: 'supporter', kind: 'unlock', stars: 500, grants: ['atlas', 'atlas_content', 'no_ads', 'legacy_free_revive', 'back:astrolabe', 'sky:astrolabe', 'back:patron', 'sky:patron', 'cross:patron'], tickets: 15 },
  { id: 'back_comet', kind: 'cosmetic', stars: 75, grants: ['back:comet'] },
  { id: 'back_aurora', kind: 'cosmetic', stars: 75, grants: ['back:aurora'] },
  { id: 'sky_aurora', kind: 'cosmetic', stars: 75, grants: ['sky:aurora'] },
  { id: 'sky_ember', kind: 'cosmetic', stars: 75, grants: ['sky:ember'] },
  { id: 'tip_small', kind: 'tip', stars: 25, grants: [], platforms: ['telegram'] },
  { id: 'tip_medium', kind: 'tip', stars: 100, grants: [], platforms: ['telegram'] },
  { id: 'tip_large', kind: 'tip', stars: 250, grants: [], platforms: ['telegram'] },
];

export const PRODUCT_BY_ID: Record<string, Product> = registry(PRODUCTS);

export function productsFor(platform: string): Product[] {
  return PRODUCTS.filter((p) => !p.retired && (!p.platforms || p.platforms.includes(platform)));
}

/** Разовые покупки, которые остаются навсегда (чаевые и consumables — нет). */
export function isPermanent(id: string): boolean {
  const p = PRODUCT_BY_ID[id];
  return !!p && p.kind !== 'tip' && p.kind !== 'consumable';
}

/**
 * Всё, чем владеет игрок: купленные товары плюс то, что они открывают
 * (supporter -> atlas -> atlas_content + no_ads + legacy_free_revive + косметика).
 */
export function expandOwned(ids: Iterable<string>): Set<string> {
  const out = new Set<string>();
  const stack = [...ids];
  while (stack.length) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    for (const g of PRODUCT_BY_ID[id]?.grants ?? []) stack.push(g);
  }
  return out;
}

/** Каким товаром открывается предмет внешнего вида (для кнопки «Купить» в примерочной). */
export function productForCosmetic(slot: CosmeticSlot, id: string): Product | null {
  const key = `${slot}:${id}`;
  const active = PRODUCTS.filter((p) => !p.retired);
  return (
    active.find((p) => p.kind === 'cosmetic' && p.grants.length === 1 && p.grants.includes(key))
    ?? active.find((p) => p.kind === 'cosmetic' && p.grants.includes(key))
    ?? active.find((p) => p.grants.includes(key))
    ?? null
  );
}

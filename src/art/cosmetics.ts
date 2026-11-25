/**
 * Внешний вид, который можно выбрать (и купить): рубашки карт и небо за игрой.
 * Только вид — на правила и счёт не влияет ничего из этого файла.
 */

type Rgb = [number, number, number];

export interface BackStyle {
  id: string;
  /** Поле рубашки: верх и низ градиента. */
  field: [string, string];
  /** Картографическая рамка со шкалой градусов (покупные). */
  ruled: boolean;
  /** Рамка — золотой фольгой (набор мецената). */
  foil?: boolean;
}

/** Рубашки — «Гравюра» (FP.7, рисует src/art/backs.ts). */
export const BACKS: BackStyle[] = [
  { id: 'classic', field: ['#2b2168', '#0c0927'], ruled: false },
  { id: 'astrolabe', field: ['#0e4152', '#03111a'], ruled: true },
  { id: 'patron', field: ['#251708', '#060403'], ruled: true, foil: true },
  { id: 'comet', field: ['#18276e', '#060a28'], ruled: true },
  { id: 'aurora', field: ['#0d3b37', '#05121b'], ruled: true },
  { id: 'wayfarer', field: ['#1b2c52', '#070c1c'], ruled: true },
  { id: 'eclipse', field: ['#361428', '#0c0612'], ruled: true, foil: true },
  { id: 'sevenNights', field: ['#201b56', '#09071d'], ruled: true, foil: true },
  { id: 'moondust', field: ['#243154', '#090d1f'], ruled: true },
  { id: 'parchment', field: ['#3d2e1b', '#120d08'], ruled: true },
  { id: 'chronometer', field: ['#1f2d3d', '#070b14'], ruled: true, foil: true },
  { id: 'prismGlass', field: ['#1b3752', '#0a1128'], ruled: true },
  { id: 'copper', field: ['#4a2716', '#160b06'], ruled: true, foil: true },
  { id: 'skyHeart', field: ['#3b1434', '#0e0516'], ruled: true, foil: true },
  { id: 'eternalLight', field: ['#2d285c', '#0e0c24'], ruled: true, foil: true },
];

export interface SkyTheme {
  id: string;
  /** null — небо меняется по созвездиям (обычное). */
  palette: Rgb[] | null;
}

export const SKY_THEMES: SkyTheme[] = [
  { id: 'night', palette: null },
  { id: 'astrolabe', palette: [[30, 140, 160], [200, 150, 70], [40, 80, 150], [20, 170, 170]] },
  { id: 'patron', palette: [[230, 170, 60], [150, 60, 200], [200, 120, 40], [90, 40, 160]] },
  { id: 'aurora', palette: [[40, 220, 150], [40, 160, 220], [140, 70, 220], [60, 240, 190]] },
  { id: 'ember', palette: [[240, 110, 50], [220, 60, 90], [250, 170, 70], [140, 40, 110]] },
  { id: 'eclipse', palette: [[220, 90, 130], [120, 40, 110], [240, 165, 80], [60, 20, 70]] },
  { id: 'sapphire', palette: [[45, 110, 210], [80, 160, 230], [35, 65, 160], [110, 190, 240]] },
  { id: 'starTide', palette: [[60, 190, 220], [140, 120, 240], [40, 120, 190], [190, 150, 250]] },
  { id: 'orion', palette: [[190, 85, 170], [70, 140, 230], [230, 130, 90], [90, 60, 170]] },
  { id: 'velvet', palette: [[75, 50, 150], [130, 70, 190], [45, 35, 110], [170, 100, 210]] },
  { id: 'goldEclipse', palette: [[245, 190, 80], [190, 110, 45], [120, 55, 130], [255, 220, 130]] },
  { id: 'crystalDome', palette: [[120, 210, 245], [190, 225, 255], [90, 150, 230], [230, 200, 130]] },
  { id: 'supernova', palette: [[255, 185, 95], [245, 95, 145], [120, 215, 255], [255, 230, 160]] },
];

/** Эффект вспышки Креста (MN.4 / SP.2): только визуал, на очки не влияет. */
export interface CrossEffect {
  id: string;
  primary: string;
  secondary: string;
}

export const CROSS_EFFECTS: CrossEffect[] = [
  { id: 'classic', primary: '#ffe6a8', secondary: '#7fe0ff' },
  { id: 'amber', primary: '#f6c25b', secondary: '#ff8a4c' },
  { id: 'aurora', primary: '#7cf0b0', secondary: '#7fe0ff' },
  { id: 'ember', primary: '#ff7f62', secondary: '#ff5370' },
  { id: 'eclipse', primary: '#ff6b8b', secondary: '#c39bff' },
  { id: 'patron', primary: '#ffe6a8', secondary: '#f6c25b' },
  { id: 'cometTail', primary: '#ff9b6a', secondary: '#7fe0ff' },
  { id: 'supernova', primary: '#fff1c1', secondary: '#ff6b8b' },
  { id: 'liquidGold', primary: '#ffd26a', secondary: '#ffe6a8' },
];

export const DEFAULT_BACK = 'classic';
export const DEFAULT_SKY = 'night';
export const DEFAULT_CROSS = 'classic';

export function backStyle(id: string): BackStyle {
  return BACKS.find((b) => b.id === id) ?? BACKS[0]!;
}

export function skyTheme(id: string): SkyTheme {
  return SKY_THEMES.find((s) => s.id === id) ?? SKY_THEMES[0]!;
}

export function crossEffect(id: string): CrossEffect {
  return CROSS_EFFECTS.find((c) => c.id === id) ?? CROSS_EFFECTS[0]!;
}

/** Бесплатно всем — остальное открывается покупкой или Звёздным путём. */
export function isFreeCosmetic(slot: 'back' | 'sky' | 'cross', id: string): boolean {
  if (slot === 'back') return id === DEFAULT_BACK;
  if (slot === 'sky') return id === DEFAULT_SKY;
  return id === DEFAULT_CROSS;
}

import type { App } from '@/game/app';
import { track } from '@/analytics';
import { saveProfile } from '@/meta/profile';
import { coach } from '@/ui/tutorial';

/**
 * Первый заход в Обсерваторию (ONB.3): одна тихая неблокирующая подсказка Лебедя формата
 * «Нить» вместо 4 затемняющих шагов. Прячется, если поверх открыто окно (трофей/дар),
 * и закрывается сама при первой покупке или по «Понятно».
 */
export function firstShopDue(app: App): boolean {
  const p = app.profile;
  return !app.runs.tutorial && !p.tutorialFinished && p.runs < 3 && !p.tutorial.includes('shop');
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function firstShop(app: App, root: HTMLElement): Promise<void> {
  // Пройден, даже если игрок ушёл посередине: второй раз не навязываем
  app.profile.tutorial.push('shop');
  saveProfile(app.profile);
  await pause(350);
  if (!root.isConnected) return;
  const canBuyOmen = root.querySelector('[data-shop="omens"] .btn.price:not(:disabled)') !== null;
  const step = canBuyOmen ? 'shopSimple' : 'shopSimpleLook';
  track('shop_guide', { step, index: 1 });
  coach(app, step);
}

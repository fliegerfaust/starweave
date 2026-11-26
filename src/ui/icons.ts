/**
 * Линейные значки интерфейса: один штрих 1.5 на сетке 24×24, цвет — currentColor.
 * Рисуем кодом, как и всю графику игры.
 */
const PATHS = {
  guide: '<path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v15.5H5.5A1.5 1.5 0 0 1 4 18Z"/><path d="M20 5.5c0-.8-.7-1.5-1.5-1.5H13v15.5h5.5c.8 0 1.5-.7 1.5-1.5Z"/><path d="M11 19.5h2"/>',
  // Зал славы: звезда в лавровых ветвях
  hall: '<path d="M7.2 19.5C4.6 17.6 3.4 14.4 4 11M16.8 19.5c2.6-1.9 3.8-5.1 3.2-8.5"/><path d="M4.4 15c1.2 0 2.3.6 2.9 1.5M4.1 11.2c1.1.2 2 .9 2.5 1.9M19.6 15c-1.2 0-2.3.6-2.9 1.5M19.9 11.2c-1.1.2-2 .9-2.5 1.9"/><path d="m12 5.5 1.4 2.8 3.1.5-2.3 2.2.6 3.1-2.8-1.5-2.8 1.5.6-3.1-2.3-2.2 3.1-.5Z"/><path d="M9.5 20.5h5"/>',
  archive: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><path d="m12 12.2.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2-1.45-1.4 2-.3Z"/>',
  codex: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M3.5 12h17"/><circle cx="12" cy="12" r="3.2"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  learn: '<path d="M12 4 3 8.5l9 4.5 9-4.5Z"/><path d="M7 10.8V15c0 1.4 2.2 3 5 3s5-1.6 5-3v-4.2"/>',
  play: '<path d="M8 5.5v13l10.5-6.5Z"/>',
  daily: '<path d="M15.5 4.5a7.5 7.5 0 1 0 4 11.6A6 6 0 0 1 15.5 4.5Z"/>',
  astrolabe: '<circle cx="12" cy="13" r="7"/><circle cx="12" cy="13" r="3.5"/><path d="M4.5 16.5 19.5 9.5M12 6V3.5"/><circle cx="12" cy="3" r="1"/>',
  // Карта главы: ночи, колода, пройдено, звёздность
  midnight: '<path d="M12 3c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7Z"/><path d="M18.5 3.5v3M17 5h3"/>',
  deck: '<rect x="8" y="4" width="11" height="15" rx="2"/><path d="M5 7.5V18a2 2 0 0 0 2 2h8"/>',
  check: '<path d="m6 12.5 4 4 8-9"/>',
  back: '<path d="M19 12H6M11 6l-6 6 6 6"/>',
  star: '<path d="m12 4 2.3 4.9 5.2.6-3.9 3.6 1.1 5.2L12 15.6l-4.7 2.7 1.1-5.2-3.9-3.6 5.2-.6Z"/>',
  // Окна ночи
  again: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7M20 4v4.7h-4.7M20 12a8 8 0 0 1-13.7 5.6L4 15.3M4 20v-4.7h4.7"/>',
  same: '<rect x="4" y="5" width="7" height="10" rx="1.5"/><rect x="13" y="9" width="7" height="10" rx="1.5"/><path d="m9 18 2 2 2-2"/>',
  share: '<path d="M12 4v11M8 8l4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
  duel: '<path d="M5 19 15 9M15 9V5h4v4h-4ZM19 19 9 9M9 9V5H5v4h4Z"/>',
  home: '<path d="M4 11.5 12 5l8 6.5M6.5 10v9h11v-9"/>',
  flag: '<path d="M6 21V4M6 4h11l-2 4 2 4H6"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z"/>',
  infinity: '<path d="M7 9a3 3 0 1 0 0 6c3 0 7-6 10-6a3 3 0 1 1 0 6c-3 0-7-6-10-6Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  // Обсерватория
  cut: '<path d="M6 6l12 12M6 18 18 6"/>',
  // Библиотека и настройки: строка ведёт дальше
  chevron: '<path d="m9 6 6 6-6 6"/>',
  // Окна главной: закрытое небо, «На экран „Домой“», «На весь экран»
  lock: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  addHome: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/>',
  expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5"/>',
  // Звёздный путь, Билеты без рекламы, Ролик, Щит серии, Звёздный луч и Справка (SP.4 / SP.5 / MN.5)
  path: '<path d="M4.5 17.5 9.5 11.5 14 14.5 19.5 6.5"/><circle cx="4.5" cy="17.5" r="1.6" fill="currentColor"/><circle cx="9.5" cy="11.5" r="1.6" fill="currentColor"/><circle cx="14" cy="14.5" r="1.6" fill="currentColor"/><circle cx="19.5" cy="6.5" r="2" fill="currentColor"/>',
  ray: '<path d="M12 2.2 14.7 9.3 21.8 12 14.7 14.7 12 21.8 9.3 14.7 2.2 12 9.3 9.3Z" fill="currentColor" stroke="none"/>',
  help: '<circle cx="12" cy="12" r="8.8"/><path d="M9.6 9.5a2.5 2.5 0 0 1 4.9.8c0 1.6-2.4 1.9-2.4 3.2"/><circle cx="12" cy="17" r="0.7" fill="currentColor"/>',
  ticket: '<path d="M4 8.5A2 2 0 0 1 6 6.5h12a2 2 0 0 1 2 2v1.8a1.7 1.7 0 0 0 0 3.4v1.8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1.8a1.7 1.7 0 0 0 0-3.4Z"/><path d="M14.5 6.8v10.4" stroke-dasharray="2 2"/>',
  video: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m10 9 5.5 3-5.5 3Z"/>',
  shield: '<path d="M12 3.5 5 6.5v5.2c0 4.4 3 7.6 7 8.8 4-1.2 7-4.4 7-8.8V6.5Z"/><path d="m9.2 12 2 2 3.8-4"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, className = 'icon'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = PATHS[name];
  return svg;
}

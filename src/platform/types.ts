import type { Lang } from '@/i18n';
import type { AdConfig } from '@/game/ad-pacing';
import type { Feature } from './features';

export type PurchaseResult = 'paid' | 'cancelled' | 'failed';

/** Покупки средствами площадки: Telegram Stars, Яндекс, позже сторы. */
export interface Payments {
  /** Подписи цен для показа: товар → «250 ⭐». Товара нет — на этой площадке он не продаётся. */
  prices(): Promise<Record<string, string>>;
  /** Купленное навсегда по данным площадки; null — узнать не удалось (сеть), верим кэшу. */
  owned(): Promise<string[] | null>;
  buy(productId: string): Promise<PurchaseResult>;
}

/**
 * Чем кончился показ рекламы (PK.15): `rewarded` — досмотрел ролик за награду, `shown` —
 * межстраничная показана, `closed` — закрыл раньше, `nofill` — у площадки нет ролика (или
 * показ запрещён частотой), `error` — сбой. `reason` — код площадки, если она его дала.
 */
export type AdResult = 'rewarded' | 'shown' | 'closed' | 'nofill' | 'error';
export interface AdOutcome {
  result: AdResult;
  reason?: string;
}

/**
 * Площадка, на которой запущена игра: веб, Яндекс Игры, Пикабу Игры, позже — сторы.
 * Игра знает только этот интерфейс; конкретный SDK живёт в адаптере.
 */
export interface Platform {
  readonly id: 'web' | 'yandex' | 'telegram' | 'pikabu' | 'android';
  /** Есть ли реклама за награду (кнопки «второй шанс» показываются только тогда). */
  readonly rewardedAvailable: boolean;
  /** Есть ли межстраничная реклама: без неё игра не просит показ и не пишет его в аналитику. */
  readonly interstitialAvailable: boolean;
  /** Покупки; null — площадка их не поддерживает (обычный сайт). */
  readonly payments: Payments | null;
  /** Новое поведение, включённое на площадке (см. `features.ts`); остальные площадки его не видят. */
  readonly features?: readonly Feature[];
  init(): Promise<void>;
  /**
   * Игра загрузилась и готова к игре. `returning` — игрок пришёл не впервые: площадка может
   * перед стартом показать рекламу при загрузке (Пикабу, со второго запуска).
   */
  ready(returning: boolean): void | Promise<void>;
  /** Игрок играет / не играет — порталы учитывают это для рекламы и аналитики. */
  gameplayStart(): void;
  gameplayStop(): void;
  /** Межстраничная реклама в паузе между созвездиями. */
  showInterstitial(): Promise<AdOutcome>;
  /** Реклама за награду: награду выдаём только при `rewarded`. */
  showRewarded(): Promise<AdOutcome>;
  /** Есть ли ролик за награду прямо сейчас; без метода — считаем, что есть. */
  canShowRewarded?(): Promise<boolean>;

  /** Язык, который определила площадка. */
  language(): Lang | null;
  /**
   * Облако площадки привязано к аккаунту и главнее браузера: при запуске игра берёт его, даже
   * если на устройстве есть свои сохранения (Пикабу). Иначе облако — только запасная копия.
   */
  readonly cloudFirst?: boolean;
  cloudLoad(): Promise<Record<string, string> | null>;
  cloudSave(data: Record<string, string>): Promise<void>;
  /** Площадка просит паузу (реклама, сворачивание) и разрешает продолжить. */
  onPauseChange(fn: (paused: boolean) => void): void;
  /**
   * Поделиться своими средствами площадки; false — площадка не умеет, игра делится сама.
   * `startParam` — что откроется у получателя по ссылке (вызов с тем же раскладом).
   */
  share?(text: string, startParam?: string): boolean;
  /**
   * Вызов друга доходит до получателя (ссылка открывает тот же расклад). Пикабу не передаёт
   * игре параметры из адреса страницы — там вызова нет, кнопка «Бросить вызов» не рисуется (SA.3).
   */
  readonly challenges?: boolean;
  /** Игра строится под заставкой запуска: можно занимать видеочип, игрок этого не увидит. */
  readonly booting?: boolean;
  /** Слой шейдеров не снижать из-за медленных кадров: здесь важнее полная красота. */
  readonly fixedFx?: boolean;
  /** Как узнать, что игра прогрета и заставку можно убирать. */
  onWarm?(ready: () => boolean): void;
  /** Системная кнопка «Назад» (Android); без метода кнопки нет. */
  onBack?(fn: () => void): void;
  /** Закрыть игру; есть только в приложении. */
  exit?(): void;
  /** «Счастливый момент» (победа в забеге) — порталы учитывают его в рекомендациях. */
  happytime?(): void;
  /** Параметр запуска из ссылки (`?startapp=` / Telegram `start_param`): вызов друга или метка источника. */
  startParam?(): string | null;
  /** Удалённая настройка частоты рекламы (Remote Config, MN.3). */
  remoteAdConfig?(): Promise<Partial<AdConfig> | null>;
}

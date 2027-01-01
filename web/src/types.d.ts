/** Міст до Android-оболонки. Є лише всередині застосунку, у браузері його немає. */
interface AstraNative {
  connect(): void;
  write(text: string): void;
  close(): void;
  keep(on: boolean): void;
  auto(): boolean;
  setAuto(on: boolean): void;
  log(): string;
  bg(): string;
  bgLog(): string;
  /** Рядки фонового журналу, новіші за час у мс */
  bgSince?(time: string): string;
  /** Додає в журнал показники, зчитані відкритою програмою */
  row?(json: string): void;
  bgClear(): void;
  /** Приховані коди, знайдені у фоні */
  found?(): string;
  plan(pids: string): void;
  setDist(km: number): void;
  getDist(): string;
  setSync(key: string): void;
  remind(list: string): void;
  voice(on: boolean): void;
  scale(factor: string): void;
  save(name: string, text: string): string;
  devices(): string;
  choose(mac: string): void;
  free(): boolean;
  battery(): void;
  settings(): void;
  test(): void;
  copy(text: string): void;
  version?(): string;
}

interface Window {
  AstraNative?: AstraNative;
  /** Події від оболонки: дані адаптера, відновлення екрана, повідомлення. */
  amN?: (type: string, data: string) => void;
  /** Системна кнопка «Назад». Повертає 1, якщо програма обробила її сама. */
  amBack?: () => number;
  /** Посилання astra://garage/#…, відкрите в застосунку. */
  amLink?: (hash: string) => void;
}

declare const __APP_VERSION__: string;
declare const __BUILD_DATE__: string;

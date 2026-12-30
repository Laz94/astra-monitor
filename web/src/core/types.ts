/** Оцінка показника: клас кольору й коротке пояснення. */
export type Level = 'ok' | 'warn' | 'bad' | '';
export type Assessment = [level: Level, text: string];

/** Розшифровує байти відповіді. `null`, якщо блок позначив значення як відсутнє. */
export type Decoder = (bytes: number[], pid: string) => number | null;

export interface Sensor {
  id: string;
  /** Назва */
  n: string;
  /** Одиниця виміру */
  u: string;
  /** Коди запиту за пріоритетом: перший, на який блок відповів, і використовується. */
  c: string[];
  f: Decoder | null;
  lo: number;
  hi: number;
  /** Знаків після коми */
  d: number;
  /** Черга опитування: 1 — швидко, 3 — рідко */
  pr: number;
  /** Група */
  g: string;
  info: string;
  st?: (value: number) => Assessment;
  /** 1 — офіційні OBD, 2 — коди Opel/GM зі списків власників */
  x?: number;
  /** Доданий користувачем */
  cust?: number;
}

/** Запис із часом: `t` — початок, `e` — кінець (для поїздок). */
export interface Timed {
  t: number;
  e?: number;
}
export interface Burn extends Timed {
  km: number;
}
export interface SootPoint extends Timed {
  v: number;
}
export interface Trip extends Timed {
  /** Тривалість, с */
  s: number;
  km: number;
  /** Витрачене пальне, л */
  l: number;
  max: number;
  /** Чи відома витрата пального */
  fu: boolean;
}
export interface Fault {
  c: string;
  k?: string;
  d?: string;
}
export type Values = Record<string, number>;

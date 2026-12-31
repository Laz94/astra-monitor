import type { Trip, Values } from './types';

/**
 * «Чорна скринька»: зводить щохвилинні записи всіх датчиків у статистику за дні й поїздки,
 * знаходить заправки й вирішує, чи можна вірити одометру з блока.
 */
export interface Row {
  t: number;
  v: Values;
}
/** Мінімум, середнє, максимум, кількість записів, перше й останнє значення */
export type Stat = [min: number, mean: number, max: number, count: number, first: number, last: number];
export type Stats = Record<string, Stat>;
export interface FuelPoint {
  t: number;
  /** Літри в баку */
  l: number;
}
export interface Recorder {
  /** Час останнього обробленого запису */
  rowT: number;
  /** Ключ — дата РРРР-ММ-ДД */
  days: Record<string, Stats>;
  /** Ключ — початок поїздки */
  trips: Record<string, Stats>;
  fuel: FuelPoint[];
  refuel: FuelPoint | null;
  odometer: { t: number; km: number } | null;
}

export const emptyRecorder = (): Recorder => ({
  rowT: 0,
  days: {},
  trips: {},
  fuel: [],
  refuel: null,
  odometer: null,
});

const MAX_DAYS = 365;
const MAX_TRIPS = 100;
const TRIP_TAIL = 60_000;
const round = (x: number) => Math.round(x * 100) / 100;

export function addStats(stats: Stats, values: Values): void {
  for (const [id, v] of Object.entries(values)) {
    if (!Number.isFinite(v)) continue;
    const s = stats[id];
    if (!s) {
      stats[id] = [round(v), round(v), round(v), 1, round(v), round(v)];
      continue;
    }
    const count = s[3] + 1;
    stats[id] = [
      Math.min(s[0], round(v)),
      s[1] + (v - s[1]) / count,
      Math.max(s[2], round(v)),
      count,
      s[4],
      round(v),
    ];
  }
}

const dayOf = (t: number): string => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const keepLast = <T>(map: Record<string, T>, max: number): Record<string, T> =>
  Object.fromEntries(
    Object.entries(map)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .slice(-max),
  );

/** Додає нові записи. Старі за часом пропускає, тому повторне читання журналу нічого не подвоює. */
export function feed(state: Recorder, rows: Row[], trips: Trip[], tankLiters: number): Recorder {
  const next: Recorder = structuredClone(state);
  for (const { t, v } of [...rows].sort((a, b) => a.t - b.t)) {
    if (t <= next.rowT) continue;
    next.rowT = t;
    addStats((next.days[dayOf(t)] ??= {}), v);
    const trip = trips.find((x) => t >= x.t && t <= (x.e ?? x.t + x.s * 1000) + TRIP_TAIL);
    if (trip) addStats((next.trips[trip.t] ??= {}), v);
    if (v.odo > 0) next.odometer = { t, km: v.odo };
    const liters = v.fL ?? (v.fuel == null ? null : (v.fuel / 100) * tankLiters);
    if (liters != null) {
      next.fuel.push({ t, l: liters });
      next.refuel = findRefuel(next.fuel) ?? next.refuel;
      next.fuel = next.fuel.slice(-2 * SAMPLES);
    }
  }
  next.days = keepLast(next.days, MAX_DAYS);
  next.trips = keepLast(next.trips, MAX_TRIPS);
  return next;
}

const SAMPLES = 4;
const STOP_MS = 120_000;
const MIN_LITERS = 5;
const middle = (points: FuelPoint[]) => {
  const l = points.map((p) => p.l).sort((a, b) => a - b);
  return (l[Math.floor((l.length - 1) / 2)] + l[Math.ceil((l.length - 1) / 2)]) / 2;
};

/**
 * Заправка — це рівень, що виріс за час стоянки й лишився високим. Порівнюємо медіани до і після
 * зупинки: на ходу пальне хлюпається, і одне значення нічого не доводить.
 */
export function findRefuel(points: FuelPoint[]): FuelPoint | null {
  for (let i = points.length - 1; i > 0; i--) {
    if (points[i].t - points[i - 1].t < STOP_MS) continue;
    const before = points.slice(Math.max(0, i - SAMPLES), i);
    const after = points.slice(i, i + SAMPLES);
    if (after.length < 2) return null;
    const added = middle(after) - middle(before);
    return added >= MIN_LITERS ? { t: points[i].t, l: Math.round(added) } : null;
  }
  return null;
}

/** Наскільки одометр блока може відрізнятись від порахованого, щоб вважати їх тим самим числом. */
const SAME_KM = 100;

/**
 * Блок двигуна могли міняти, тоді його число не збігається з панеллю.
 * Тому без збігу або підтвердження людини пробіг не чіпаємо.
 */
export function judgeOdometer(km: number, known: number | null, trusted: boolean): 'use' | 'ask' {
  if (!known) return 'ask';
  const diff = km - known;
  return Math.abs(diff) <= SAME_KM || (trusted && diff > 0) ? 'use' : 'ask';
}

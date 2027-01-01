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
  /** Різниця між командою блока й тим, що вийшло насправді: останні виміри */
  gaps?: Partial<Record<GapId, number[]>>;
}

export type GapId = 'boost' | 'egr' | 'charge';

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

export const dayOf = (t: number): string => {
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
    addGaps(next, v);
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

const MAX_GAPS = 60;

/** Наддув дивимось лише під навантаженням: на холостому дросель навмисно тримає тиск нижчим. */
function addGaps(state: Recorder, v: Values): void {
  const add = (id: GapId, gap: number) => {
    state.gaps ??= {};
    state.gaps[id] = [...(state.gaps[id] ?? []), round(gap)].slice(-MAX_GAPS);
  };
  if (!(v.rpm > 600)) return;
  if (v.rpm > 1600 && v.load > 50 && v.bstD > 0 && v.map > 0) add('boost', v.bstD - v.map);
  if (v.egr != null && v.egrP != null) add('egr', Math.abs(v.egr - v.egrP));
  if (v.altT > 0 && v.volt > 0) add('charge', v.altT - v.volt);
}

export interface GapVerdict {
  id: GapId;
  /** Типова різниця: медіана, бо одиничний ривок нічого не доводить */
  gap: number;
  count: number;
  follows: boolean;
}

const MIN_GAPS = 12;
/** Межі навмисно широкі: це підказка перевірити вузол, а не заводський допуск. */
const GAP_LIMIT: Record<GapId, number> = { boost: 30, egr: 15, charge: 1 };

export const judgeGaps = ({ gaps = {} }: Pick<Recorder, 'gaps'>): GapVerdict[] =>
  (Object.keys(GAP_LIMIT) as GapId[]).flatMap((id) => {
    const list = [...(gaps[id] ?? [])].sort((a, b) => a - b);
    if (list.length < MIN_GAPS) return [];
    const gap = list[Math.floor(list.length / 2)];
    return [{ id, gap, count: list.length, follows: gap <= GAP_LIMIT[id] }];
  });

/** Додає дні зі сторонньої історії. Власний запис за той самий день докладніший, його не чіпаємо. */
export const mergeDays = (state: Recorder, days: Recorder['days']): Recorder => ({
  ...state,
  days: keepLast({ ...days, ...state.days }, MAX_DAYS),
});

export interface Trend {
  from: { day: string; v: number };
  to: { day: string; v: number };
}

const TREND_DAYS = 30;

/** Найстаріше й найновіше значення, якщо між ними принаймні місяць. */
export function trendOf(days: Recorder['days'], id: string): Trend | null {
  const known = Object.keys(days)
    .filter((d) => days[d][id])
    .sort();
  if (known.length < 2) return null;
  const [first, last] = [known[0], known[known.length - 1]];
  if (+new Date(last) - +new Date(first) < TREND_DAYS * 86_400_000) return null;
  return { from: { day: first, v: days[first][id][5] }, to: { day: last, v: days[last][id][5] } };
}

export interface Unusual {
  id: string;
  now: number;
  lo: number;
  hi: number;
}

/** Показники з вузьким звичним діапазоном: [що беремо з дня, найменша помітна зміна] */
const STEADY: Record<string, [pick: 'mean' | 'max', step: number]> = {
  bal1: ['mean', 1],
  bal2: ['mean', 1],
  bal3: ['mean', 1],
  bal4: ['mean', 1],
  cool: ['max', 8],
  oilT: ['max', 15],
  dp: ['max', 8],
};
const MIN_HISTORY = 5;

/** Порівнює останній день з усією історією саме цього авто. Це не заводський допуск. */
export function findUnusual(days: Recorder['days']): Unusual[] {
  return Object.entries(STEADY).flatMap(([id, [pick, step]]) => {
    const at = pick === 'mean' ? 1 : 2;
    const known = Object.keys(days)
      .filter((d) => days[d][id])
      .sort()
      .map((d) => days[d][id][at]);
    const now = known.pop();
    if (now == null || known.length < MIN_HISTORY) return [];
    const [lo, hi] = [Math.min(...known), Math.max(...known)];
    const isOff = now > hi + step || (pick === 'mean' && now < lo - step);
    return isOff ? [{ id, now: round(now), lo: round(lo), hi: round(hi) }] : [];
  });
}

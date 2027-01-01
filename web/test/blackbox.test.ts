import { describe, expect, it } from 'vitest';
import {
  emptyRecorder,
  feed,
  findRefuel,
  findUnusual,
  judgeGaps,
  judgeOdometer,
  mergeDays,
  trendOf,
  type Row,
  type Stat,
} from '../src/core/blackbox';

const T = +new Date(2026, 0, 10, 12);
const MIN = 60_000;
const row = (minute: number, v: Record<string, number>): Row => ({ t: T + minute * MIN, v });
const trip = { t: T, e: T + 10 * MIN, s: 600, km: 9, l: 0.6, max: 90, fu: true };

describe('статистика', () => {
  it('зводить усі датчики за день і поїздку', () => {
    const rows = [
      row(1, { cool: 40, soot: 50 }),
      row(2, { cool: 90, soot: 51 }),
      row(3, { cool: 80, soot: 52 }),
    ];
    const state = feed(emptyRecorder(), rows, [trip], 56);
    expect(state.days['2026-01-10'].cool).toEqual([40, 70, 90, 3, 40, 80]);
    expect(state.trips[trip.t].soot.slice(4)).toEqual([50, 52]);
  });

  it('повторне читання журналу нічого не подвоює', () => {
    const rows = [row(1, { cool: 40 }), row(2, { cool: 90 })];
    const once = feed(emptyRecorder(), rows, [trip], 56);
    expect(feed(once, rows, [trip], 56)).toEqual(once);
  });

  it('запис поза поїздкою йде лише в день', () => {
    const state = feed(emptyRecorder(), [row(200, { cool: 30 })], [trip], 56);
    expect(state.trips).toEqual({});
    expect(Object.keys(state.days)).toHaveLength(1);
  });
});

describe('заправка', () => {
  const points = (...l: [number, number][]) =>
    l.map(([minute, liters]) => ({ t: T + minute * MIN, l: liters }));

  it('рівень виріс за стоянку', () => {
    const found = findRefuel(points([1, 10], [2, 9.8], [3, 10.1], [13, 48], [14, 50], [15, 50.2]));
    expect(found).toEqual({ t: T + 13 * MIN, l: 40 });
  });
  it('хлюпання на ходу й стоянка на схилі — не заправка', () => {
    expect(findRefuel(points([1, 20], [2, 27], [3, 19], [4, 26]))).toBeNull();
    expect(findRefuel(points([1, 20], [2, 20], [20, 23], [21, 22]))).toBeNull();
  });
  it('чекає другого значення після стоянки', () => {
    expect(findRefuel(points([1, 10], [2, 10], [20, 50]))).toBeNull();
  });
  it('знаходить заправку між двома відкриттями програми, хоча рівень уже впав', () => {
    const levels = [20, 20, 19.5];
    const rows = [...levels.map((l, i) => row(i, { fL: l })), row(30, { fL: 50 }), row(31, { fL: 50 })];
    for (let i = 0; i < 60; i++) rows.push(row(32 + i, { fL: 49 - i * 0.5 }));
    expect(feed(emptyRecorder(), rows, [], 56).refuel).toEqual({ t: T + 30 * MIN, l: 30 });
  });
});

describe('одометр', () => {
  it.each([
    [150_020, 150_000, false, 'use'],
    [149_950, 150_000, false, 'use'],
    [152_000, 150_000, false, 'ask'],
    [152_000, 150_000, true, 'use'],
    [90_000, 150_000, true, 'ask'],
    [150_000, null, false, 'ask'],
  ] as const)('%i при відомих %s, довіра %s → %s', (km, known, trusted, expected) => {
    expect(judgeOdometer(km, known, trusted)).toBe(expected);
  });
});

describe('команда блока й результат', () => {
  const drive = (v: Record<string, number>, n = 20) =>
    judgeGaps(
      feed(
        emptyRecorder(),
        Array.from({ length: n }, (_, i) => row(i + 1, v)),
        [],
        56,
      ),
    );
  const load = { rpm: 2200, load: 80, bstD: 200 };

  it('наддув судимо лише під навантаженням і коли вимірів досить', () => {
    expect(drive({ ...load, map: 190 })).toEqual([{ id: 'boost', gap: 10, count: 20, follows: true }]);
    expect(drive({ ...load, map: 140 })[0].follows).toBe(false);
    expect(drive({ ...load, map: 140 }, 5)).toEqual([]);
    expect(drive({ ...load, map: 140, load: 15 })).toEqual([]);
  });

  it('заглушений двигун не доказ несправного генератора', () => {
    expect(drive({ rpm: 0, altT: 14, volt: 12 })).toEqual([]);
    expect(drive({ rpm: 800, altT: 14, volt: 12 })[0].follows).toBe(false);
  });
});

describe('давня історія', () => {
  const stat = (v: number): Stat => [v, v, v, 1, v, v];

  it('не перезаписує власний день', () => {
    const own = { ...emptyRecorder(), days: { '2026-01-10': { avg: stat(300) } } };
    const merged = mergeDays(own, { '2026-01-10': { avg: stat(1) }, '2024-08-01': { avg: stat(366) } });
    expect(trendOf(merged.days, 'avg')).toEqual({
      from: { day: '2024-08-01', v: 366 },
      to: { day: '2026-01-10', v: 300 },
    });
  });

  it('кілька днів поспіль ще не тенденція', () => {
    expect(trendOf({ '2026-01-10': { avg: stat(1) }, '2026-01-12': { avg: stat(2) } }, 'avg')).toBeNull();
  });
});

describe('незвичне для цього авто', () => {
  const history = (...means: number[]) =>
    Object.fromEntries(
      means.map((v, i) => [
        `2026-01-${String(i + 1).padStart(2, '0')}`,
        { bal2: [v, v, v, 1, v, v] as Stat },
      ]),
    );
  it('помічає різку зміну, але не звичайні коливання', () => {
    expect(findUnusual(history(0, 0.3, -0.4, 0.2, 0.5, 1.2))).toEqual([]);
    expect(findUnusual(history(0, 0.3, -0.4, 0.2, 0.5, 2.4))).toEqual([
      { id: 'bal2', now: 2.4, lo: -0.4, hi: 0.5 },
    ]);
  });
  it('без історії мовчить', () => expect(findUnusual(history(0, 5))).toEqual([]));
});

import { describe, expect, it } from 'vitest';
import { emptyRecorder, feed, findRefuel, judgeOdometer, type Row } from '../src/core/blackbox';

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

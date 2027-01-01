import { describe, expect, it } from 'vitest';
import { SCAN_SIZE, addAnswer, isDue, mergeNative, scanCode, type Discovery } from '../src/core/discovery';

const NOW = 1_800_000_000_000;
const empty: Discovery = { at: 0, t: 0, r: {} };

describe('пошук прихованих кодів', () => {
  it('іде по колу і питає кожен код один раз', () => {
    const codes = Array.from({ length: SCAN_SIZE }, (_, i) => scanCode(i));
    expect(new Set(codes).size).toBe(SCAN_SIZE);
    expect(codes.every((c) => /^22[0-9A-F]{4}$/.test(c))).toBe(true);
  });

  it('після повного кола чекає тиждень', () => {
    const done = addAnswer({ ...empty, at: SCAN_SIZE - 1 }, '0A', NOW);
    expect(isDue(done, NOW + 1000)).toBe(false);
    expect(isDue(done, NOW + 8 * 86_400_000)).toBe(true);
    expect(addAnswer(done, null, NOW).at).toBe(1);
  });

  it("об'єднує знайдене у фоні", () => {
    const merged = mergeNative({ at: 10, t: 0, r: { '222001': '01' } }, '300;0;222002=0A0B,');
    expect(merged).toEqual({ at: 300, t: 0, r: { '222001': '01', '222002': '0A0B' } });
    expect(mergeNative(empty, '')).toEqual(empty);
  });
});

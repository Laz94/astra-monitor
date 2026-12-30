import { describe, expect, it } from 'vitest';
import * as f from '../src/core/format';
import { isNewer } from '../src/core/version';

it('екранує розмітку: назва датчика чи нотатка не стане кодом', () => {
  expect(f.escapeHtml('<img onerror="x">\'&')).not.toMatch(/[<>"']/);
  expect(f.escapeOrEmpty(null)).toBe('');
});

describe('числа', () => {
  it.each([
    ['1 234,5', 1234.5],
    ['6.97', 6.97],
    ['', null],
    ['abc', null],
    [0, 0],
  ])('%j', (input, expected) => expect(f.toNumber(input)).toBe(expected));
});

describe('дати', () => {
  it('додає місяці й дні через межі року', () => {
    expect(f.addToDate('2026-11-15', 3)).toBe('2027-02-15');
    expect(f.addToDate('2026-12-31', 0, 1)).toBe('2027-01-01');
  });
  it('перехід на літній час не з’їдає день', () => {
    expect(f.daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(f.daysBetween('2026-10-24', '2026-10-26')).toBe(2);
  });
  it('показ', () => {
    expect(f.dateDots('2026-12-31')).toBe('31.12.2026');
    expect(f.dateDots(undefined)).toBe('—');
    expect(f.longDate(-12)).toBe('12 дн.');
    expect(f.longDate(90)).toBe('3 міс.');
  });
});

it('Base64 зберігає кирилицю', () => {
  expect(f.fromBase64(f.toBase64('Сажа ґ 64%'))).toBe('Сажа ґ 64%');
});

it('порівнює версії як числа, а не як текст', () => {
  expect(isNewer('1.13', '1.9')).toBe(true);
  expect(isNewer('1.12', '1.12.0')).toBe(false);
  expect(isNewer('1.9', '1.12')).toBe(false);
});

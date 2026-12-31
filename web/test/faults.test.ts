import { expect, it } from 'vitest';
import { describeDtc, dtcCode, DTC_TEXT } from '../src/core/dtc';
import { mergeFaults, readCodes, readReadiness } from '../src/core/faults';
import { parseFrames } from '../src/core/isotp';

it('код помилки з двох байтів', () => {
  expect(dtcCode(0x24, 0x53)).toBe('P2453');
  expect(dtcCode(0x04, 0x01)).toBe('P0401');
  expect(dtcCode(0xc1, 0x21)).toBe('U0121');
});

it('читає коди й пропускає нульове заповнення', () => {
  expect(readCodes('03', parseFrames('7E806430224530401'))).toEqual(['P2453', 'P0401']);
  expect(readCodes('03', parseFrames('7E802430000000000'))).toEqual([]);
  expect(readCodes('07', parseFrames('7E806430224530401'))).toEqual([]);
});

it('однаковий код у різних станах стає одним записом', () => {
  const merged = mergeFaults([
    { label: 'активна', codes: ['P2453'] },
    { label: 'очікує', codes: ['P0401', 'P2453'] },
  ]);
  expect(merged).toEqual([
    { c: 'P2453', k: 'активна, очікує' },
    { c: 'P0401', k: 'очікує' },
  ]);
});

it('готовність до техогляду для дизеля', () => {
  const { lamp, tests } = readReadiness([0x81, 0x0f, 0xeb, 0x40]);
  expect(lamp).toBe(true);
  expect(tests.find((t) => t.name === 'Сажовий фільтр')).toEqual({ name: 'Сажовий фільтр', done: false });
  expect(tests.find((t) => t.name === 'EGR')?.done).toBe(true);
});

it('кожен опис має назву й підказку, невідомий код не лишається без відповіді', () => {
  for (const [code, [title, hint]] of Object.entries(DTC_TEXT)) {
    expect(code).toMatch(/^[PCBU][0-3][0-9A-F]{3}$/);
    expect(title && hint, code).toBeTruthy();
  }
  expect(describeDtc('P1ABC')[0]).toContain('виробника');
});

import { expect, it } from 'vitest';
import { fromHex } from '../src/core/bytes';
import { describeDtc, loadStandardNames } from '../src/core/dtc';
import {
  monitorName,
  readChecksums,
  readCounters,
  readTests,
  readTexts,
  supportedIds,
} from '../src/core/ecu';

it('маска підтримки: приклад зі стандарту', () => {
  expect(supportedIds(0, fromHex('BE1FA813')).slice(0, 6)).toEqual([1, 3, 4, 5, 6, 7]);
  expect(supportedIds(0xa0, fromHex('00010000'))).toEqual([0xb0]);
});

it('тест блока: у межах, поза межами і від’ємні числа', () => {
  const b = fromHex('46' + 'B0800A' + '0032' + '0000' + '0064' + 'B08296' + 'FFF6' + 'FFFB' + '0005');
  const [first, second] = readTests([{ id: '7E8', b }]);
  expect(first).toMatchObject({ monitor: 0xb0, value: 50, min: 0, max: 100, passed: true });
  expect(second).toMatchObject({ value: -10, min: -5, max: 5, passed: false });
  expect(monitorName(0xb0)).toBe('Сажовий фільтр');
  expect(monitorName(0xa3)).toBe('Пропуски, циліндр 2');
  expect(monitorName(0xe1)).toBe('Тест блока E1');
});

it('обірвана відповідь не дає вигаданих тестів', () => {
  expect(readTests([{ id: '7E8', b: fromHex('46B0800A0032') }])).toEqual([]);
});

it('ідентифікатори й лічильники', () => {
  const text = [...'55500000'].map((c) => c.charCodeAt(0));
  expect(readTexts([1, ...text, ...Array(8).fill(0)], 16)).toEqual(['55500000']);
  expect(readChecksums(fromHex('011234ABCD'))).toEqual(['1234ABCD']);
  const c = readCounters(fromHex('10' + '0100' + '0ABC' + '0'.repeat(24) + '0007' + '0010' + '0'.repeat(32)));
  expect(c).toEqual({ starts: 2748, systems: [{ name: 'Сажовий фільтр', done: 7, possible: 16 }] });
});

it('повний словник доповнює український, а не замінює його', async () => {
  await loadStandardNames();
  expect(describeDtc('P0401')[0]).toBe('Замалий потік EGR');
  expect(describeDtc('P0010')[0]).toContain('Camshaft');
  expect(describeDtc('C0035-5A')[0]).toContain('Wheel Speed');
  expect(describeDtc('P1ABC')[0]).toContain('виробника');
});

import { afterEach, describe, expect, it } from 'vitest';
import { calc } from '../src/core/formula';
import { SENSORS, decodeRaw, makeCustomSensor, sensorById, sensorContext } from '../src/core/sensors';

const read = (id: string, bytes: number[], pid = sensorById(id)!.c[0]) => sensorById(id)!.f!(bytes, pid);

describe('формули датчиків', () => {
  it.each([
    ['rpm', [0x0d, 0x20], 840],
    ['speed', [0x5a], 90],
    ['cool', [0x82], 90],
    ['volt', [0x37, 0x78], 14.2],
    ['rail', [0x0c, 0x80], 320],
    ['dist', [0x00, 0xd2], 210],
    ['odo', [0x00, 0x24, 0xd7, 0x40], 37725],
  ])('%s', (id, bytes, expected) => {
    expect(read(id, bytes)).toBeCloseTo(expected, 1);
  });

  it('значення під маскою немає, якщо блок не виставив біт', () => {
    expect(read('dpT', [0, 0x13, 0x88])).toBeNull();
    expect(read('dpT', [1, 0x13, 0x88])).toBe(460);
  });

  it('від’ємний перепад тиску читається зі знаком', () => {
    expect(read('dp', [0xff], '2220F4')).toBe(-1);
    expect(read('dp', [0xff], '223273')).toBe(255);
  });
});

describe('список датчиків', () => {
  it('id унікальні, межі впорядковані, коди лише для читання', () => {
    const ids = SENSORS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SENSORS) {
      expect(s.lo, s.id).toBeLessThan(s.hi);
      expect(s.info.length, s.id).toBeGreaterThan(10);
      for (const pid of s.c) expect(pid).toMatch(/^(ATRV|01[0-9A-F]{2}|1A[0-9A-F]{2}|22[0-9A-F]{4})$/);
    }
  });
});

describe('decodeRaw', () => {
  const reset = { ...sensorContext };
  afterEach(() => Object.assign(sensorContext, reset));

  it('розшифровує фоновий запис і рахує наддув', () => {
    const v = decodeRaw({ '010C': '0D20', '010B': 'A0', '0133': '64', '22336A': '40' });
    expect(v).toMatchObject({ rpm: 840, map: 160, baro: 100, soot: 64 });
    expect(v.boost).toBeCloseTo(0.6);
  });

  it('враховує шкалу сажі з налаштувань', () => {
    sensorContext.sootScale = () => 100 / 255;
    expect(decodeRaw({ '22336A': 'FF' }).soot).toBeCloseTo(100);
  });

  it('читає одометр Opel і тривалість випалу', () => {
    expect(decodeRaw({ '1ADF': '0024D740', '2220F9': '18' })).toMatchObject({ odo: 37725, rgT: 192 });
  });

  it('температура вихлопу і холостий хід за кодами Opel', () => {
    const v = decodeRaw({ '22303A': '067A', '22303B': '064D', '221420': '0322' });
    expect(v.egt1).toBeCloseTo(125.8);
    expect(v.egt2).toBeCloseTo(121.3);
    expect(v.idlD).toBe(802);
    expect(decodeRaw({ '0178': '011770000000000000' }).egt1).toBeCloseTo(560);
  });

  it('етап випалу, заданий наддув і напруга генератора', () => {
    expect(decodeRaw({ '2220F2': '02', '22328A': '26D4', '221C47': '8E' })).toMatchObject({
      rgS: 2,
      bstD: 99.4,
      altT: 14.2,
    });
  });

  it('пропускає неправдоподібне й порожнє замість вигаданих цифр', () => {
    expect(decodeRaw({ '01A6': '00000000', '010C': '' })).toEqual({});
  });
});

it('оцінка напруги залежить від того, чи працює двигун', () => {
  const volt = sensorById('volt')!;
  sensorContext.engineRunning = () => false;
  expect(volt.st!(12.5)[0]).toBe('ok');
  sensorContext.engineRunning = () => true;
  expect(volt.st!(12.5)[0]).toBe('bad');
  expect(volt.st!(14.2)[0]).toBe('ok');
});

describe('формула свого датчика', () => {
  it.each([
    ['A*256+B', [1, 2], 258],
    ['(A-40)/2', [100], 30],
    ['-A+B*2', [10, 7], 4],
    ['a * 0,5', [9], 4.5],
  ])('%s', (formula, bytes, expected) => expect(calc(formula, bytes)).toBeCloseTo(expected));

  it.each(['A+', '(A', 'A)B', 'alert(1)', 'A;B', '', 'B'])('відхиляє %j', (formula) => {
    expect(() => calc(formula, [1])).toThrow();
  });

  it('помилка у формулі не ламає інші датчики', () => {
    const s = makeCustomSensor({ code: '221234', n: 'Тест', u: '', f: 'A/' });
    expect(() => s.f!([1], '221234')).toThrow();
  });
});

it('жодна формула не падає і не віддає NaN на повній відповіді', () => {
  const samples = [0, 1, 0x7f, 0x80, 0xff].map((x) => Array<number>(16).fill(x));
  for (const s of SENSORS) {
    for (const pid of s.c.filter((c) => c !== 'ATRV' && s.f)) {
      for (const bytes of samples) {
        const v = s.f!(bytes, pid);
        expect(v === null || Number.isFinite(v), `${s.id} ${pid} ${bytes[0]}`).toBe(true);
      }
    }
    if (!s.st) continue;
    for (let i = 0; i <= 20; i++) {
      const [level, text] = s.st(s.lo + ((s.hi - s.lo) * i) / 20);
      expect(['', 'ok', 'warn', 'bad'], s.id).toContain(level);
      expect(text, s.id).not.toBe('');
    }
  }
});

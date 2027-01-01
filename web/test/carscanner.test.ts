import { describe, expect, it } from 'vitest';
import { addFaults, parseCarScanner } from '../src/core/carscanner';

/** Вигадані авто: VIN і значення не належать жодній справжній машині. */
const OURS = 'W0LTESTTEST123456';
const OTHER = 'W0LOTHERCAR654321';
const hex = (b: number[]) => b.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join('');
const vinReply = (vin: string) => {
  const b = [0x49, 2, 1, ...[...vin].map((c) => c.charCodeAt(0))];
  return [
    '7E810' + hex([b.length, ...b.slice(0, 6)]),
    '7E821' + hex(b.slice(6, 13)),
    '7E822' + hex(b.slice(13)),
  ].join('\n');
};
type Talk = [command: string, reply: string][];
const session = (stamp: string, talk: Talk) =>
  `===== LOG STARTED: ${stamp}=====\nConnection profile=Test\n` +
  talk.map(([command, reply]) => `${command}\n${reply}\n\n>`).join('');

const OUR_MASK: Talk[number] = ['0100', '7E8064100983B0013'];
const OTHER_MASK: Talk[number] = ['0100', '7E806' + '41000000FFFF'];
const coolant = (c: number): Talk[number] => ['0105', '7E8034105' + hex([c + 40])];

const LOG = [
  session('05.01.2025 10:00:00', [['0902', vinReply(OURS)], OUR_MASK, coolant(80), coolant(90)]),
  session('05.01.2025 18:00:00', [OUR_MASK, coolant(40), ['2220F9', '7E8046220F911']]),
  session('06.01.2025 09:00:00', [['0902', vinReply(OTHER)], OTHER_MASK, coolant(120)]),
  session('06.01.2025 09:30:00', [OTHER_MASK, coolant(121)]),
  session('07.01.2025 09:30:00', [['ATZ', 'UNABLE TO CONNECT']]),
  session('20.03.2025 09:00:00', [
    OUR_MASK,
    ['010C0D05', '7E807410C0C800D3205\n7E80441056400'],
    ['03', '7E80443010672'],
    ['03A98112F', '541814750295B000000\n54181000000FF000000'],
    ['03A9815AF', '54181D51500FF000000'],
  ]),
].join('');

describe('лог Car Scanner', () => {
  const log = parseCarScanner(LOG, OURS);

  it('бере лише сеанси свого авто, навіть коли VIN у сеансі не читали', () => {
    expect(log.used).toBe(3);
    expect(log.foreign).toBe(2);
    expect(Object.keys(log.days)).toEqual(['2025-01-05', '2025-03-20']);
  });

  it('зводить сеанси одного дня', () => {
    expect(log.days['2025-01-05'].cool).toEqual([40, 70, 90, 3, 80, 40]);
    expect(log.days['2025-01-05'].rgT[1]).toBe(136);
  });

  it('розбирає кілька кодів в одній відповіді', () => {
    const day = log.days['2025-03-20'];
    expect(day.rpm[1]).toBe(800);
    expect(day.speed[1]).toBe(50);
  });

  it('збирає помилки всіх блоків, але не тести, які ще не пройшли', () => {
    expect(log.faults.map((f) => `${f.m} ${f.c}`).sort()).toEqual(['Двигун P0672', 'Кузов C0750-29']);
  });

  it('VIN не потрапляє в результат', () => {
    expect(JSON.stringify(log)).not.toContain(OURS);
  });

  it('чужий файл не ламає програму', () => {
    expect(parseCarScanner('щось зовсім інше').used).toBe(0);
  });
});

it('повторний запис помилки розширює дати, а не дублює', () => {
  const once = addFaults([], [['P0672', 'Двигун']], 200);
  expect(addFaults(once, [['P0672', 'Двигун']], 100)).toEqual([
    { c: 'P0672', m: 'Двигун', from: 100, to: 200 },
  ]);
});

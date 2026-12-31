import { dtcCode } from './dtc';
import type { Reply } from './isotp';
import type { Fault, Level } from './types';

/** Сервіси OBD, що повертають коди помилок. */
export const FAULT_MODES: [mode: string, label: string][] = [
  ['03', 'активна'],
  ['07', 'очікує'],
  ['0A', 'постійна'],
];

/** Коди з відповіді на 03, 07 або 0A. Нульові пари — заповнення, а не помилка. */
export function readCodes(mode: string, replies: Reply[]): string[] {
  const codes: string[] = [];
  for (const { b } of replies.filter((x) => x.b[0] === parseInt(mode, 16) + 0x40)) {
    for (let i = 2; i + 1 < b.length && i < 2 + b[1] * 2; i += 2) {
      if (b[i] || b[i + 1]) codes.push(dtcCode(b[i], b[i + 1]));
    }
  }
  return codes;
}

/** Той самий код може бути й активним, і постійним: лишаємо один запис з усіма станами. */
export function mergeFaults(groups: { label: string; codes: string[] }[]): Fault[] {
  const out: Fault[] = [];
  for (const { label, codes } of groups) {
    for (const c of codes) {
      const known = out.find((f) => f.c === c);
      if (!known) out.push({ c, k: label });
      else if (!known.k?.includes(label)) known.k += ', ' + label;
    }
  }
  return out;
}

export interface ReadinessTest {
  name: string;
  done: boolean;
}

/** Відповідь 0101: лампа Check Engine і самоперевірки, на які дивляться на техогляді. */
export function readReadiness([a, b, c, d]: number[]): { lamp: boolean; tests: ReadinessTest[] } {
  const isDiesel = !!(b & 8);
  const continuous: [string, number, number][] = [
    ['Пропуски запалення', b & 1, b & 16],
    ['Паливна система', b & 2, b & 32],
    ['Компоненти', b & 4, b & 64],
  ];
  const once: [string, number][] = isDiesel
    ? [
        ['Каталізатор NMHC', 1],
        ['NOx / SCR', 2],
        ['Наддув', 8],
        ['Датчик вихлопу', 32],
        ['Сажовий фільтр', 64],
        ['EGR', 128],
      ]
    : [
        ['Каталізатор', 1],
        ['Лямбда-зонд', 32],
        ['EGR', 128],
      ];
  const all = [...continuous, ...once.map(([n, mask]): [string, number, number] => [n, c & mask, d & mask])];
  return {
    lamp: !!(a & 128),
    tests: all.filter(([, supported]) => supported).map(([name, , pending]) => ({ name, done: !pending })),
  };
}

export const faultLevel = (count: number): Level => (count ? 'warn' : 'ok');

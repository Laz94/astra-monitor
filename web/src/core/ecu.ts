import { uint } from './bytes';
import type { Reply } from './isotp';

/** Маска підтримки з відповіді на XX00, XX20…: які коди з наступних 32 блок знає. */
export function supportedIds(base: number, mask: number[]): number[] {
  const out: number[] = [];
  mask.slice(0, 4).forEach((byte, i) => {
    for (let bit = 0; bit < 8; bit++) if (byte & (0x80 >> bit)) out.push(base + i * 8 + bit + 1);
  });
  return out;
}

/** Один внутрішній тест блока (сервіс 06): виміряне значення й дозволені межі. */
export interface EcuTest {
  monitor: number;
  test: number;
  value: number;
  min: number;
  max: number;
  passed: boolean;
}

const RECORD = 9;

export function readTests(replies: Reply[]): EcuTest[] {
  const out: EcuTest[] = [];
  for (const { b } of replies.filter((r) => r.b[0] === 0x46)) {
    for (let i = 1; i + RECORD <= b.length; i += RECORD) {
      const [monitor, test, scale] = b.slice(i, i + 3);
      // шкали від 0x80 мають знак
      const number = (at: number) => {
        const v = uint(b.slice(i + at, i + at + 2));
        return scale >= 0x80 && v > 0x7fff ? v - 0x10000 : v;
      };
      const [value, min, max] = [number(3), number(5), number(7)];
      out.push({ monitor, test, value, min, max, passed: value >= min && value <= max });
    }
  }
  return out;
}

const MONITORS: [from: number, to: number, name: string][] = [
  [0x01, 0x10, 'Лямбда-зонд'],
  [0x21, 0x24, 'Каталізатор'],
  [0x31, 0x34, 'EGR'],
  [0x35, 0x38, 'Фази ГРМ'],
  [0x39, 0x3d, 'Пари пального'],
  [0x41, 0x50, 'Нагрів лямбда-зонда'],
  [0x61, 0x64, 'Нагрів каталізатора'],
  [0x71, 0x74, 'Додаткове повітря'],
  [0x81, 0x84, 'Паливна система'],
  [0x85, 0x86, 'Тиск наддуву'],
  [0x90, 0x91, 'Накопичувач NOx'],
  [0x98, 0x99, 'Каталізатор NOx'],
  [0xa1, 0xa1, 'Пропуски запалення'],
  [0xa2, 0xad, 'Пропуски, циліндр'],
  [0xb0, 0xb1, 'Сажовий фільтр'],
];

export function monitorName(id: number): string {
  const found = MONITORS.find(([from, to]) => id >= from && id <= to);
  if (!found) return 'Тест блока ' + id.toString(16).toUpperCase().padStart(2, '0');
  return id >= 0xa2 && id <= 0xad ? `${found[2]} ${id - 0xa1}` : found[2];
}

/** Рядки з відповіді 09XX. Перший байт — кількість записів, далі записи по `size` байтів. */
export const readTexts = (bytes: number[], size: number): string[] => {
  const out: string[] = [];
  for (let i = 1; i + size <= bytes.length; i += size) {
    const text = String.fromCharCode(...bytes.slice(i, i + size).filter((x) => x > 31 && x < 127)).trim();
    if (text) out.push(text);
  }
  return out;
};

export const readChecksums = (bytes: number[]): string[] => {
  const out: string[] = [];
  for (let i = 1; i + 4 <= bytes.length; i += 4) {
    out.push(
      bytes
        .slice(i, i + 4)
        .map((x) => x.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase(),
    );
  }
  return out;
};

/** Скільки разів блок встиг перевірити кожну систему дизеля (090B). */
export interface MonitorCounters {
  /** Запусків двигуна за все життя блока */
  starts: number;
  systems: { name: string; done: number; possible: number }[];
}

const DIESEL_SYSTEMS = [
  'Каталізатор NMHC',
  'Каталізатор NOx',
  'Накопичувач NOx',
  'Сажовий фільтр',
  'Датчик вихлопу',
  'EGR',
  'Наддув',
  'Паливна система',
];

export function readCounters(bytes: number[]): MonitorCounters {
  const n: number[] = [];
  for (let i = 1; i + 2 <= bytes.length; i += 2) n.push(uint(bytes.slice(i, i + 2)));
  return {
    starts: n[1] ?? 0,
    systems: DIESEL_SYSTEMS.map((name, i) => ({
      name,
      done: n[2 + i * 2] ?? 0,
      possible: n[3 + i * 2] ?? 0,
    })).filter((s) => s.done || s.possible),
  };
}

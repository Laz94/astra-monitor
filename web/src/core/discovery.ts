/** Пошук кодів, на які блок відповідає, хоч їх ніде не описано. Лише читання. */
const BLOCKS = [0x20, 0x30, 0x32, 0x33, 0x23, 0x11, 0x15, 0x16, 0x1c];
export const SCAN_SIZE = BLOCKS.length * 256;
const AGAIN = 7 * 86_400_000;

export interface Discovery {
  /** Скільки кодів уже перевірено в цьому колі */
  at: number;
  /** Коли завершено останнє коло, 0 — ще жодного */
  t: number;
  /** Код → байти відповіді */
  r: Record<string, string>;
}

export const scanCode = (at: number): string =>
  '22' + (BLOCKS[at >> 8] * 256 + (at & 255)).toString(16).toUpperCase().padStart(4, '0');

/** Коло завершене: починаємо нове через тиждень, бо значення могли змінитись. */
export const isDue = (d: Discovery, now: number): boolean => d.at < SCAN_SIZE || now - d.t > AGAIN;

export function addAnswer(d: Discovery, bytes: string | null, now: number): Discovery {
  const at = d.at >= SCAN_SIZE ? 0 : d.at;
  return {
    at: at + 1,
    t: at + 1 >= SCAN_SIZE ? now : d.t,
    r: bytes ? { ...d.r, [scanCode(at)]: bytes } : d.r,
  };
}

/** Запис Android-служби: «позиція;час;КОД=БАЙТИ,…». Беремо те, що пройшло далі. */
export function mergeNative(d: Discovery, text: string): Discovery {
  const [at, t, list = ''] = text.split(';');
  if (!/^\d+$/.test(at) || !/^\d+$/.test(t ?? '')) return d;
  const r = { ...d.r };
  for (const [, code, bytes] of list.matchAll(/(22[0-9A-F]{4})=([0-9A-F]+)/g)) r[code] = bytes;
  const farther = +t > d.t || (+t === d.t && +at > d.at);
  return farther ? { at: +at, t: +t, r } : { ...d, r };
}

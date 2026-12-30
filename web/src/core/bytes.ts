/** Дрібні операції з байтами відповідей блока. */
export const u16 = (b: number[], i = 0): number => b[i] * 256 + b[i + 1];
export const u32At = (b: number[], i: number): number => u16(b, i) * 65536 + u16(b, i + 2);
export const uint = (b: number[]): number => b.reduce((a, x) => a * 256 + x, 0);
export const int8 = (x: number): number => (x > 127 ? x - 256 : x);
/** 0–255 → 0–100 % */
export const percent = (x: number): number => x / 2.55;
/** Температура OBD зі зсувом 40 */
export const celsius = (x: number): number => x - 40;

export const encoder = new TextEncoder();
export const decoder = new TextDecoder();

export const hexId = (n: number): string => n.toString(16).toUpperCase().padStart(3, '0');
export const toHex = (b: ArrayBuffer | Uint8Array): string =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const fromHex = (h: string): number[] => (h.match(/../g) ?? []).map((x) => parseInt(x, 16));
export const randomHex = (bytes: number): string => toHex(crypto.getRandomValues(new Uint8Array(bytes)));

export function concat(...parts: ArrayLike<number>[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

import type { Timed } from './types';

/** Скільки записів кожного виду зберігаємо. Ті самі числа в Android-оболонці (Store.java). */
export const LIMITS = { regs: 60, snaps: 300, trips: 100 } as const;

/**
 * Зливає записи з кількох телефонів. Ключ — час початку `t`; якщо поїздка довша
 * в одному з джерел, лишається довша. Усе до `cut` (очищення історії) відкидається.
 */
export function mergeByTime<T extends Timed>(
  base: T[] | undefined,
  add: T[] | undefined,
  cut: number,
  cap: number,
): T[] {
  const byTime = new Map<number, T>();
  for (const item of [...(base ?? []), ...(add ?? [])]) {
    if (!item?.t || item.t <= cut) continue;
    const known = byTime.get(item.t);
    if (!known || (item.e ?? 0) > (known.e ?? 0)) byTime.set(item.t, item);
  }
  return [...byTime.values()].sort((a, b) => a.t - b.t).slice(-cap);
}

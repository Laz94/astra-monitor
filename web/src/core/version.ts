/** `true`, якщо `candidate` новіша за `current`. Формат «2.13» або «2.13.0». */
export function isNewer(candidate: string, current: string): boolean {
  const split = (v: string) => v.split('.').map((x) => parseInt(x, 10) || 0);
  const [a, b] = [split(candidate), split(current)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff) return diff > 0;
  }
  return false;
}

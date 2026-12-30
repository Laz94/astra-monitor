/**
 * Формула користувацького датчика, як у Car Scanner: літери A–H — байти відповіді.
 * Розбирається вручну, без eval. Помилкова формула кидає виняток.
 */
export function calc(source: string, bytes: number[]): number {
  const tokens =
    String(source)
      .toUpperCase()
      .replace(/,/g, '.')
      .match(/\d+\.?\d*|[A-H]|[-+*/()]|\S/g) ?? [];
  let at = 0;
  const fail = (): never => {
    throw new Error('Помилка у формулі');
  };
  const factor = (): number => {
    const x = tokens[at++] ?? fail();
    if (x === '(') {
      const v = sum();
      return tokens[at++] === ')' ? v : fail();
    }
    if (x === '-') return -factor();
    if (/^[A-H]$/.test(x)) return bytes[x.charCodeAt(0) - 65] ?? fail();
    return /^\d/.test(x) ? +x : fail();
  };
  const product = (): number => {
    let v = factor();
    while (tokens[at] === '*' || tokens[at] === '/') v = tokens[at++] === '*' ? v * factor() : v / factor();
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (tokens[at] === '+' || tokens[at] === '-') v = tokens[at++] === '+' ? v + product() : v - product();
    return v;
  };
  const result = sum();
  return at < tokens.length ? fail() : result;
}

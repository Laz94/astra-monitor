/** Розбір тексту польського чека після розпізнавання. Працює в телефоні, фото нікуди не йде. */
export interface Receipt {
  kind: 'fuel' | 'expense';
  /** Категорія витрати гаража */
  category: string;
  date?: string;
  amount?: number;
  liters?: number;
  price?: number;
  station?: string;
}

const STATIONS = /\b(ORLEN|BP|SHELL|CIRCLE\s?K|MOYA|LOTOS|AMIC|MOL|AVIA|PIEPRZYK|HUZAR|AUCHAN|INTERMARCHE)\b/;
const FUEL_WORDS =
  /\b(OLEJ\s*NAP|DIESEL|VERVA|EFECTA|EURO\s?DIESEL|ON\s*(B7|EKO|PLUS|EVO)?|PB\s?9[58]|LPG|PALIWO)\b/;
const CATEGORY: [string, RegExp][] = [
  ['wash', /MYJNI|MYCIE|CAR\s?WASH/],
  ['parking', /PARKING|PARKOWANI|STREFA\s*P[ŁL]ATNEGO/],
  ['road', /AUTOSTRAD|A4\s*KATOWICE|OP[ŁL]ATA\s*DROGOWA|WINIET/],
  ['tires', /OPON|WULKANIZ|WYWA[ŻZ]ANI/],
  ['insurance', /UBEZPIECZ|POLISA|\bOC\b|\bAC\b/],
  ['tax', /BADANIE\s*TECHNICZN|STACJA\s*KONTROLI|PRZEGL[ĄA]D/],
  ['fines', /MANDAT/],
  ['service', /SERWIS|WARSZTAT|NAPRAWA|ROBOCIZN|WYMIANA/],
  ['parts', /FILTR|KLOCKI|TARCZ|[ŻZ]AR[ÓO]WK|OLEJ\s*SILNIK|INTER\s?CARS|AUTO\s?PARTNER|CZ[ĘE][ŚS]C/],
];

const NUMBER = String.raw`(\d{1,3}(?:[ .]\d{3})+[.,]\d{2}|\d+\s?[.,]\s?\d{1,3})`;
/** «1 234,56», «6, 97» і «6.97» — одне й те саме для касового апарата. */
function parse(text: string): number {
  const t = text.replace(/\s/g, '');
  const at = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'));
  return Number(t.slice(0, at).replace(/[.,]/g, '') + '.' + t.slice(at + 1));
}

/** Літери, які розпізнавання плутає з цифрами, але лише всередині чисел. */
const fixDigits = (text: string) =>
  text
    .replace(/(?<=\d[.,]?)[OО](?=[\d.,\s]|$)/g, '0')
    .replace(/(?<=[\d.,])[lI|](?=\d)/g, '1')
    .replace(/(?<=\d)[SЅ](?=[\d.,])/g, '5');

function findDate(text: string, now: Date): string | undefined {
  const patterns: [RegExp, (m: RegExpMatchArray) => [string, string, string]][] = [
    [/\b(20\d\d)[-./](\d\d)[-./](\d\d)\b/, (m) => [m[1], m[2], m[3]]],
    [/\b(\d\d)[-./](\d\d)[-./](20\d\d)\b/, (m) => [m[3], m[2], m[1]]],
  ];
  for (const [pattern, order] of patterns) {
    const m = text.match(pattern);
    if (!m) continue;
    const [y, mo, d] = order(m);
    const date = new Date(+y, +mo - 1, +d);
    const real = date.getMonth() === +mo - 1 && date.getDate() === +d;
    if (real && +date <= +now + 86_400_000) return `${y}-${mo}-${d}`;
  }
  return undefined;
}

function findTotal(text: string): number | undefined {
  const label = /SUMA\s*(?:PLN|ZŁ|ZL)?|DO\s*ZAP[ŁL]ATY|RAZEM|KARTA\s*P[ŁL]ATNICZA|GOT[ÓO]WKA/;
  for (const line of text.split('\n')) {
    // «SUMA PTU» — це податок, а не сума чека
    if (!label.test(line) || /PTU|VAT|PODATEK/.test(line)) continue;
    const m = line.slice(line.search(label)).match(new RegExp(NUMBER));
    if (m) return parse(m[1]);
  }
  return undefined;
}

/** Рядок «41,24 L x 6,97 = 287,44». Перевіряємо добуток, щоб не взяти чужі числа. */
function findVolume(text: string, total?: number): { liters: number; price: number; amount: number } | null {
  const pattern = new RegExp(`${NUMBER}\\s*(?:L(?:ITR\\w*)?\\.?|DM3|SZT\\.?)?\\s*[xX×*]\\s*${NUMBER}`, 'g');
  for (const m of text.matchAll(pattern)) {
    const [a, b] = [parse(m[1]), parse(m[2])];
    const [liters, price] = b > 2.5 && b < 15 ? [a, b] : [b, a];
    const amount = Math.round(liters * price * 100) / 100;
    const plausible = liters > 1 && liters < 200 && price > 2.5 && price < 15;
    if (plausible && (total == null || total >= amount * 0.8)) return { liters, price, amount };
  }
  return null;
}

export function readReceipt(source: string, now = new Date()): Receipt | null {
  const text = fixDigits(source.toUpperCase());
  const total = findTotal(text);
  const volume = findVolume(text, total);
  const station = text.match(STATIONS)?.[1].replace(/\s/, ' ');
  const isFuel = !!volume && (FUEL_WORDS.test(text) || !!station);
  const date = findDate(text, now);
  if (isFuel) {
    return {
      kind: 'fuel',
      category: 'fuel',
      date,
      amount: total != null ? Math.min(total, volume.amount) : volume.amount,
      liters: volume.liters,
      price: volume.price,
      station,
    };
  }
  if (total == null) return null;
  const known = CATEGORY.find(([, pattern]) => pattern.test(text))?.[0];
  return { kind: 'expense', category: known ?? 'other', date, amount: total, station };
}

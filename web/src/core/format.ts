export const escapeHtml = (s: unknown): string =>
  String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');

export const dateTime = (t: number): string =>
  new Date(t).toLocaleDateString('uk-UA', {
    day: 'numeric',
    month: 'short',
  }) +
  ', ' +
  new Date(t).toLocaleTimeString('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
  });

/** Base64 для тексту в UTF-8. */
export const toBase64 = (t: string): string =>
  btoa(Array.from(new TextEncoder().encode(t), (b) => String.fromCharCode(b)).join(''));

export const fromBase64 = (t: string): string =>
  new TextDecoder().decode(Uint8Array.from(atob(t), (c) => c.charCodeAt(0)));

export const escapeOrEmpty = (x: unknown): string => (x == null ? '' : escapeHtml(x));

export const pad2 = (n: number): string => String(n).padStart(2, '0');

export const isoDate = (d: Date): string =>
  d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());

export const today = (): string => isoDate(new Date());

export const parseDate = (s: string): Date => {
  const p = String(s).split('-').map(Number);
  return new Date(p[0], (p[1] || 1) - 1, p[2] || 1);
};

export const dateDots = (s?: string | null): string => (s ? s.split('-').reverse().join('.') : '—');

export const MONTHS_SHORT = [
  'січ',
  'лют',
  'бер',
  'кві',
  'тра',
  'чер',
  'лип',
  'сер',
  'вер',
  'жов',
  'лис',
  'гру',
];

export const MONTHS = [
  'Січень',
  'Лютий',
  'Березень',
  'Квітень',
  'Травень',
  'Червень',
  'Липень',
  'Серпень',
  'Вересень',
  'Жовтень',
  'Листопад',
  'Грудень',
];

export const daysBetween = (a: string, b: string): number =>
  Math.round((+parseDate(b) - +parseDate(a)) / 86400000);

export const daysTo = (s: string): number => daysBetween(today(), s);

export const addToDate = (s: string, m: number, d = 0): string => {
  const x = parseDate(s);
  x.setMonth(x.getMonth() + m);
  x.setDate(x.getDate() + Math.round(d));
  return isoDate(x);
};

export const toNumber = (v: unknown): number | null => {
  if (v == null || v === '') {
    return null;
  }
  const x = parseFloat(String(v).replace(',', '.').replace(/\s/g, ''));
  return isFinite(x) ? x : null;
};

export const thousands = (n: unknown): string => Math.round(Number(n) || 0).toLocaleString('uk-UA');

export const money = (n: unknown, d = 2): string =>
  (Number(n) || 0).toLocaleString('uk-UA', {
    maximumFractionDigits: d,
  }) + ' zł';

export const longDate = (d: number): string => {
  d = Math.abs(d);
  if (d >= 60) {
    return Math.round(d / 30.44) + ' міс.';
  } else {
    return d + ' дн.';
  }
};

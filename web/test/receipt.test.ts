import { describe, expect, it } from 'vitest';
import { readReceipt } from '../src/core/receipt';

const NOW = new Date(2026, 11, 31);
const read = (text: string) => readReceipt(text, NOW);

describe('заправка', () => {
  it('чек ORLEN', () => {
    const text = `ORLEN S.A.\nSTACJA PALIW NR 100\n2026-12-28 17:42\nPARAGON FISKALNY\nVERVA ON A\n41,24 L x6,97 287,44A\nSPRZEDAZ OPODATKOWANA A 287,44\nPTU A 23% 53,75\nSUMA PTU 53,75\nSUMA PLN 287,44`;
    expect(read(text)).toEqual({
      kind: 'fuel',
      category: 'fuel',
      date: '2026-12-28',
      amount: 287.44,
      liters: 41.24,
      price: 6.97,
      station: 'ORLEN',
    });
  });

  it('помилки розпізнавання: пробіли, літера O замість нуля', () => {
    const r = read('CIRCLE K\n28.12.2O26\nON B7 3O,00 * 6, 50 195,00\nSUMA PLN 195,O0');
    expect(r).toMatchObject({ kind: 'fuel', liters: 30, price: 6.5, amount: 195, station: 'CIRCLE K' });
  });

  it('знижка зменшує суму, покупки на станції не додаються до пального', () => {
    expect(read('BP\nDIESEL 40,00 x 6,50 260,00\nOPUST -12,00\nSUMA PLN 248,00')?.amount).toBe(248);
    expect(read('ORLEN\nDIESEL 40,00 x 6,50 260,00\nHOT DOG 1 x 11,99\nSUMA PLN 271,99')?.amount).toBe(260);
  });
});

describe('інші витрати', () => {
  it.each([
    ['MYJNIA BEZDOTYKOWA\nSUMA PLN 25,00', 'wash', 25],
    ['STREFA PŁATNEGO PARKOWANIA\nDO ZAPŁATY 6,00', 'parking', 6],
    ['AUTO PARTNER\nFILTR POWIETRZA 1 szt x 48,90\nRAZEM 48,90', 'parts', 48.9],
    ['BADANIE TECHNICZNE\nSUMA PLN 149,00', 'tax', 149],
    ['SKLEP\nSUMA PLN 1 234,56', 'other', 1234.56],
  ])('%s', (text, category, amount) =>
    expect(read(text)).toMatchObject({ kind: 'expense', category, amount }),
  );
});

it('податок не сплутати з сумою', () => {
  expect(read('SUMA PTU 4,67\nSUMA PLN 25,00')?.amount).toBe(25);
});

it('неможливі дати й дати з майбутнього не беруться', () => {
  expect(read('31-02-2026\nSUMA PLN 5,00')?.date).toBeUndefined();
  expect(read('2027-05-01\nSUMA PLN 5,00')?.date).toBeUndefined();
});

it('без суми краще нічого, ніж вигадане', () => {
  expect(read('DZIEKUJEMY ZAPRASZAMY')).toBeNull();
  expect(read('')).toBeNull();
});

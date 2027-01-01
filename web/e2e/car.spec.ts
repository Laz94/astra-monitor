import { expect, tab, test } from './support/phones';
import type { Page } from '@playwright/test';

async function connect(page: Page) {
  await page.locator('#conBtn').click();
  await page.getByRole('button', { name: 'Підключити', exact: true }).click();
  await expect(page.locator('#pT')).toHaveText("На зв'язку", { timeout: 20_000 });
}
const tile = (page: Page, id: string) => page.locator(`#t-car [data-s="${id}"] .num`);
const READ_ONLY = /^(AT.*|0[1237A].*|0[69].*|1A..|22.{4})$/;

test('підключається й показує живі дані, надсилаючи лише команди читання', async ({ android }) => {
  const page = await android();
  await connect(page);
  await expect(tile(page, 'cool')).toHaveText('90°C');
  await expect(tile(page, 'volt')).toHaveText('14,2В');
  await expect(tile(page, 'soot')).toHaveText('64%');
  await expect(page.locator('#vT')).toHaveText('Авто в нормі');

  await tab(page, 'Помилки');
  await page.locator('#scan').click();
  await expect(page.locator('#eT')).toHaveText('Помилок немає');
  await expect(page.locator('#ready')).toContainText('Сажовий фільтр');

  const sent = await page.evaluate(() => window.car.sent);
  expect(sent.length).toBeGreaterThan(20);
  expect(sent.filter((c) => !READ_ONLY.test(c))).toEqual([]);
});

test('помилки пояснюються й потрапляють у висновок і порадник', async ({ android }) => {
  const page = await android({ faults: '24530401' });
  await connect(page);
  await tab(page, 'Помилки');
  await page.locator('#scan').click();
  await expect(page.locator('#eT')).toHaveText('Знайдено помилок: 2');
  await expect(page.locator('#errs')).toContainText('Датчик перепаду тиску DPF');

  await tab(page, 'Авто');
  await expect(page.locator('#vT')).toHaveText('Є помилки двигуна');
  await page.getByRole('button', { name: 'Порадник' }).click();
  await expect(page.locator('#shB')).toContainText('датчика тиску DPF');
  await page.getByRole('button', { name: 'Не тягне' }).click();
  await expect(page.locator('#shB')).toContainText('Витік наддуву');
});

test('стирання помилок не відправляється без підтвердження', async ({ android }) => {
  const page = await android({ faults: '2453', data: { '010C': '0000' } });
  await connect(page);
  await tab(page, 'Помилки');
  await page.locator('#scan').click();
  await page.locator('#clr').click();
  await expect(page.getByText('Стерти помилки?')).toBeVisible();
  await page.getByRole('button', { name: 'Скасувати' }).click();
  expect(await page.evaluate(() => window.car.sent.includes('04'))).toBe(false);

  await page.locator('#clr').click();
  await page.locator('#clrY').click();
  await expect.poll(() => page.evaluate(() => window.car.sent.includes('04'))).toBe(true);
});

test('термінал не пропускає команди, що щось змінюють', async ({ android }) => {
  const page = await android();
  await connect(page);
  await tab(page, 'Ще');
  await page.getByRole('button', { name: 'Інструменти' }).click();
  for (const command of ['04', '2E123400', '3101', '1101']) {
    await page.locator('#cmd').fill(command);
    await page.locator('#cmdB').click();
  }
  await page.waitForTimeout(300);
  const sent = await page.evaluate(() => window.car.sent);
  expect(sent.filter((c) => /^(04|2E|31|11)/.test(c))).toEqual([]);
});

test('перегрів і регенерація попереджають одразу', async ({ android }) => {
  const page = await android({ data: { '0105': '98' } }); // 112 °C
  await connect(page);
  await expect(page.locator('#alert')).toContainText('Перегрів двигуна: 112 °C');
  await expect(page.locator('#vT')).toHaveClass(/bad/);
});

test('обрив зв’язку: останні дані лишаються, програма не падає', async ({ android }) => {
  const page = await android();
  await connect(page);
  await expect(tile(page, 'soot')).toHaveText('64%');
  await page.evaluate(() => window.car.unplug());
  await expect(page.locator('#pT')).toHaveText('Офлайн');
  await expect(tile(page, 'soot')).toHaveText('64%');
});

test('без спареного адаптера пояснює, що зробити', async ({ android }) => {
  const page = await android({ paired: false });
  await page.locator('#conBtn').click();
  await expect(page.locator('#shB')).toContainText('PIN 1234');
  await page.getByRole('button', { name: 'Підключити', exact: true }).click();
  await expect(page.locator('#shB')).toContainText('немає V-LINK');
});

test('разом із помилками читаються тести блока, його дані й повний стоп-кадр', async ({ android }) => {
  const page = await android({
    faults: '2453',
    data: {
      '020000': '18180000',
      '020400': '80',
      '020500': '7B',
      '020C00': '1F40',
      '020D00': '5A',
      '0900': '10400000',
      '0904': '01' + '3535353030303030'.padEnd(32, '0'),
      '090A': '01' + '45434D00'.padEnd(40, '0'),
      '0600': '00000001',
      '0620': '00000001',
      '0640': '00000001',
      '0660': '00000001',
      '0680': '00000001',
      '06A0': '00010000',
      '06B0': '800A003200000064' + 'B0810A00C800000064',
    },
  });
  await connect(page);
  await tab(page, 'Помилки');
  await page.locator('#scan').click();
  await expect(page.locator('#ecuT')).toContainText('Сажовий фільтр');
  await expect(page.locator('#ecuT')).toContainText('Поза межами: 1');
  await expect(page.locator('#ecuI')).toContainText('55500000');
  await expect(page.locator('#errs')).toContainText(/2\s000 об/);
  await expect(page.locator('#errs')).toContainText('83 °C');
  const sent = await page.evaluate(() => window.car.sent);
  expect(sent.filter((c) => /^(04|08|2E|31|11)/.test(c))).toEqual([]);
});

test('журнал, помилки й приховані дані збираються без жодної кнопки', async ({ android }) => {
  const page = await android({ faults: '2453', data: { '222003': '0A0B' } });
  await connect(page);
  await expect(page.locator('#eT')).toHaveText('Знайдено помилок: 1', { timeout: 20_000 });
  await expect(page.locator('#dgL')).toContainText('датчика тиску DPF');
  await tab(page, 'Ще');
  await page.getByRole('button', { name: 'Інструменти' }).click();
  await expect(page.locator('#logS')).toContainText('Пишеться');
  await expect(page.locator('#prR')).toContainText('22336A');
  await expect(page.locator('#scT')).toContainText('Знайдено кодів: 1', { timeout: 30_000 });
  const sent = await page.evaluate(() => window.car.sent);
  expect(sent.filter((c) => !READ_ONLY.test(c))).toEqual([]);
});

import { GARAGE, KEY, TRIP, closeSheet, expect, seedGarage, tab, test } from './support/phones';

const background = {
  trips: [TRIP],
  last: { t: TRIP.e, d: { '22336A': '40', '0105': '82' } },
  dtc: { t: TRIP.e, c: [] },
};

test('iPhone бачить дані Android, а сервер — лише шифротекст', async ({ android, iphone, broker }) => {
  const phone = await android({ background });
  await seedGarage(phone);
  const key = await phone.evaluate(() => JSON.parse(localStorage.getItem('am_sk')!));
  expect(key).toMatch(/^[0-9a-f]{32}$/);
  await expect.poll(() => broker.retained.size).toBeGreaterThanOrEqual(2);

  const viewer = await iphone(`/#k=${key}`);
  await closeSheet(viewer);
  await expect(viewer.locator('#t-car [data-s="soot"] .num')).toHaveText('64%');
  await tab(viewer, 'Гараж');
  await expect(viewer.locator('#gBody')).toContainText(/150\s000|150\s04/);
  await tab(viewer, 'Ще');
  await expect(viewer.locator('#trips')).toContainText('42,6');
  await expect(viewer.getByRole('button', { name: 'Інструменти' })).toBeHidden();

  const seen = broker.everything();
  for (const secret of [GARAGE.car.vin, GARAGE.car.plate, 'Astra J', 'mileage', '42.6', key]) {
    expect(seen).not.toContain(secret);
  }
});

test('запис з iPhone повертається на Android', async ({ android, iphone, broker }) => {
  const phone = await android({ background });
  await seedGarage(phone);
  const key = await phone.evaluate(() => JSON.parse(localStorage.getItem('am_sk')!));
  await expect.poll(() => broker.retained.size).toBeGreaterThanOrEqual(2);
  const viewer = await iphone(`/#k=${key}`);
  await closeSheet(viewer);
  await expect(viewer.locator('#homeG')).toBeVisible();

  await viewer.getByRole('button', { name: 'Заправка' }).click();
  await viewer.locator('[name=amount]').fill('130');
  await viewer.locator('[name=price]').fill('6,5');
  await expect(viewer.locator('[name=liters]')).toHaveValue('20');
  await viewer.getByRole('button', { name: 'Зберегти' }).click();

  await tab(phone, 'Гараж');
  await phone.getByRole('button', { name: 'Журнал' }).click();
  await expect(phone.locator('#gBody')).toContainText('130 zł');
});

test('чужий ключ нічого не розшифрує', async ({ android, iphone, broker }) => {
  const phone = await android({ background });
  await seedGarage(phone);
  await expect.poll(() => broker.retained.size).toBeGreaterThanOrEqual(2);
  const stranger = await iphone(`/#k=${KEY}`);
  await closeSheet(stranger);
  await stranger.waitForTimeout(1500);
  await expect(stranger.locator('#vT')).toHaveText('Чекаю на дані');
});

test('вимкнений обмін стирає дані з серверів і зупиняє фонову передачу', async ({ android, broker }) => {
  const phone = await android({ background });
  await seedGarage(phone);
  await expect.poll(() => broker.retained.size).toBeGreaterThanOrEqual(2);
  await tab(phone, 'Ще');
  await phone.getByRole('button', { name: 'Налаштування' }).click();
  await phone.locator('#syP').click();
  await phone.getByRole('button', { name: 'Вимкнути обмін' }).click();
  await expect(phone.locator('#syn')).toContainText('Обмін вимкнено');
  expect(broker.retained.size).toBe(0);
  expect(await phone.evaluate(() => localStorage.getItem('native_sync'))).toBe('');
});

test('новий ключ робить старий QR-код марним', async ({ android, broker }) => {
  const phone = await android({ background });
  await seedGarage(phone);
  await expect.poll(() => broker.retained.size).toBeGreaterThanOrEqual(2);
  const before = [...broker.retained.keys()][0].split('/')[1];
  const key = () => phone.evaluate(() => localStorage.getItem('am_sk'));
  const old = await key();
  await tab(phone, 'Ще');
  await phone.getByRole('button', { name: 'Налаштування' }).click();
  await phone.locator('#syP').click();
  await phone.locator('#pvR').click();
  await phone.locator('#pvR').click();
  await expect.poll(key).not.toBe(old);
  await expect.poll(() => broker.retained.size).toBeGreaterThanOrEqual(2);
  expect([...broker.retained.keys()].some((t) => t.includes(before))).toBe(false);
});

test('холодний двигун за старими даними не стає заголовком', async ({ android, iphone }) => {
  const cold = { ...background, last: { t: TRIP.e, d: { '22336A': '40', '0105': '5A' } } };
  const phone = await android({ background: cold });
  const key = await phone.evaluate(() => JSON.parse(localStorage.getItem('am_sk')!));
  const viewer = await iphone(`/#k=${key}`);
  await closeSheet(viewer);
  await expect(viewer.locator('#t-car [data-s="cool"] .num')).toHaveText('50°C');
  await expect(viewer.locator('#vT')).not.toContainText('прогрітий');
});

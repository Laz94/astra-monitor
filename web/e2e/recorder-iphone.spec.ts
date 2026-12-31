import { gzipSync } from 'node:zlib';
import { cipherOf, seal, topicOf } from '../src/core/crypto';
import { KEY, TRIP, closeSheet, expect, seedGarage, tab, test } from './support/phones';

const MIN = 60_000;
const DAY = 86_400_000;
const hex = (n: number, bytes: number) =>
  n
    .toString(16)
    .toUpperCase()
    .padStart(bytes * 2, '0');
const row = (t: number, cool: number, soot: number, fuel: number, odo?: number) => ({
  t,
  d: {
    '0105': hex(cool + 40, 1),
    '22336A': hex(soot, 1),
    '012F': hex(Math.round(fuel * 2.55), 1),
    ...(odo ? { '01A6': hex(odo * 10, 4) } : {}),
  },
});
/** Учора поїздка, сьогодні ще одна після заправки */
const log = (odo?: number) => [
  row(TRIP.t - DAY, 60, 40, 21),
  row(TRIP.t - DAY + MIN, 88, 41, 20),
  row(TRIP.t + MIN, 70, 50, 90, odo),
  row(TRIP.t + 2 * MIN, 91, 52, 90, odo),
];
const background = {
  trips: [{ ...TRIP, l: 2.4, fu: true }],
  last: { t: TRIP.e, d: { '22336A': '34', '0105': '83' } },
};

test('поїздка зберігає всі датчики, пальне й історію за дні', async ({ android }) => {
  const page = await android({ background, log: log() });
  await tab(page, 'Ще');
  await page.locator('#trips .li').first().click();
  const sheet = page.locator('#shB');
  await expect(sheet).toContainText('2,4');
  await expect(sheet).toContainText('5,6'); // л/100 км
  await expect(sheet).toContainText('50 → 52');
  await expect(sheet).toContainText('70 – 91');
  await closeSheet(page);

  await tab(page, 'Авто');
  await page.locator('#homeTiles [data-s="cool"]').click();
  await expect(page.locator('#xD canvas')).toBeVisible();
  await expect(page.locator('#xN')).toContainText('Найменше 60, найбільше 91');
});

test('заправка й одометр знаходяться самі', async ({ android }) => {
  const page = await android({ background, log: log(150_900) });
  await seedGarage(page);
  await tab(page, 'Авто');
  await expect(page.locator('#ask')).toContainText('Схоже, ти заправився');
  await expect(page.locator('#odoQ')).toContainText(/150\s900 км/);
  await page.locator('#odY').click();
  await expect(page.locator('#odoQ')).toBeEmpty();
  const mileage = () => page.evaluate(() => JSON.parse(localStorage.getItem('am_gar')!).car.mileage);
  await expect.poll(mileage).toBe(150_900);
});

test('iPhone отримує той самий журнал і будує історію сам', async ({ iphone, broker }) => {
  const packed = gzipSync(
    log()
      .map((r) => JSON.stringify(r))
      .join('\n'),
  ).toString('base64');
  const [cipher, topic] = [await cipherOf(KEY), await topicOf(KEY)];
  broker.retained.set(topic + 'bg', await seal(cipher, { v: 1, ...background }));
  broker.retained.set(topic + 'bgr', await seal(cipher, { v: 1, z: packed }));
  const page = await iphone(`/#k=${KEY}`);
  await closeSheet(page);
  await tab(page, 'Ще');
  await page.locator('#trips .li').first().click();
  await expect(page.locator('#shB')).toContainText('50 → 52');
});

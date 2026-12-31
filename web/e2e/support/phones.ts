import { test as base, expect, type Page } from '@playwright/test';
import { Broker } from './broker';
import { DEFAULT_DATA, installCar, type CarOptions } from './virtual-car';

export { expect };
export const KEY = '0123456789abcdef0123456789abcdef';

interface Fixtures {
  broker: Broker;
  /** Android із застосунком і віртуальним авто */
  android: (car?: CarOptions, path?: string) => Promise<Page>;
  /** iPhone: без Bluetooth, лише перегляд */
  iphone: (path?: string) => Promise<Page>;
}

const NOW = Date.now();
export const TRIP = { t: NOW - 7_200_000, e: NOW - 5_400_000, s: 1800, km: 42.6, l: 0, max: 118, fu: false };

/** Вигадане авто: у репозиторії немає жодних справжніх даних. */
export const GARAGE = {
  savedAt: NOW - 86_400_000,
  car: {
    name: 'Opel Astra J',
    engine: '1.6 CDTI',
    year: 2015,
    vin: 'W0LTESTTEST123456',
    plate: 'TEST 123',
    mileage: 150_000,
    mileageDate: '2026-01-10',
  },
  plan: [
    { id: 'oil', name: 'Олива + масляний фільтр', km: 15000, months: 12 },
    { id: 'air', name: 'Повітряний фільтр', km: 30000, months: 24 },
  ],
  services: [
    { id: 's1', date: '2024-01-15', km: 118_000, items: ['oil', 'air'], cost: 420, note: 'Секретна нотатка' },
  ],
  expenses: [
    {
      id: 'f1',
      date: '2026-01-02',
      cat: 'fuel',
      km: 149_000,
      liters: 40,
      price: 6.5,
      amount: 260,
      full: true,
    },
    {
      id: 'f2',
      date: '2026-01-10',
      cat: 'fuel',
      km: 149_700,
      liters: 42,
      price: 6.5,
      amount: 273,
      full: true,
    },
  ],
  docs: [{ id: 'oc', title: 'Страховка OC', date: '2099-05-01' }],
  diag: [],
  readings: [],
};

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  broker: async ({}, use) => use(new Broker()),
  android: async ({ browser, broker }, use) => {
    const pages: Page[] = [];
    await use(async (car = {}, path = '/') => {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      const page = await context.newPage();
      watchErrors(page);
      await broker.attach(page);
      await page.addInitScript(installCar, { ...car, data: { ...DEFAULT_DATA, ...car.data } });
      await page.goto(path);
      pages.push(page);
      return page;
    });
    for (const p of pages) await p.context().close();
  },
  iphone: async ({ browser, broker }, use) => {
    const pages: Page[] = [];
    await use(async (path = '/') => {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      const page = await context.newPage();
      watchErrors(page);
      await broker.attach(page);
      await page.addInitScript(() => {
        for (const api of ['bluetooth', 'serial']) {
          Object.defineProperty(Navigator.prototype, api, { value: undefined, configurable: true });
        }
      });
      await page.goto(path);
      pages.push(page);
      return page;
    });
    for (const p of pages) await p.context().close();
  },
});

/** Необроблена помилка на сторінці завжди провалює тест. */
function watchErrors(page: Page): void {
  page.on('pageerror', (error) => {
    throw error;
  });
}

export const tab = (page: Page, name: string) => page.locator('#nav').getByRole('button', { name }).click();
export const closeSheet = (page: Page) => page.locator('#sh [data-x]').first().click();

/** Кладе вигаданий гараж у сховище до запуску програми. */
export async function seedGarage(page: Page): Promise<void> {
  await page.evaluate((garage) => {
    const stamp = (list: object[]) => list.map((x) => ({ ...x, u: garage.savedAt }));
    const kt = Object.fromEntries(['car'].map((k) => [k, garage.savedAt]));
    localStorage.setItem(
      'am_gar',
      JSON.stringify({
        ...garage,
        services: stamp(garage.services),
        expenses: stamp(garage.expenses),
        plan: stamp(garage.plan),
        docs: stamp(garage.docs),
        checklist: { winter: [], summer: [] },
        done: {},
        fuelPrices: {},
        photo: {},
        del: {},
        kt,
      }),
    );
  }, GARAGE);
  await page.reload();
}

// @vitest-environment jsdom
import { reminders } from './setup-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app, store } from '../src/app/state';
import {
  absorbGarage,
  compareGarage,
  importGarage,
  mergeGarage,
  removeRecord,
  updateGarage,
  upsert,
} from '../src/garage/model';
import { emptyGarage } from '../src/garage/schema';
import {
  allEvents,
  averageConsumption,
  detectRefuel,
  scheduleReminders,
  fuelSegments,
  itemStatus,
  kmPerDay,
  sumAmounts,
  updateOdometer,
} from '../src/garage/stats';

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 31, 12), toFake: ['Date'] });
  localStorage.clear();
  app.trips = [];
  app.garage = {
    ...emptyGarage(),
    car: { name: 'Тест', mileage: 100_000, mileageDate: '2026-12-31', odoT: Date.now() },
  };
});
afterEach(() => vi.useRealTimers());

const fuel = (km: number, liters: number, full = true, extra = {}) => ({
  id: 'f' + km,
  date: '2026-12-01',
  cat: 'fuel',
  km,
  liters,
  full,
  amount: liters * 6,
  ...extra,
});

describe('витрата пального', () => {
  it('рахується між повними баками, неповні додаються', () => {
    app.garage.expenses = [fuel(1000, 40), fuel(1300, 10, false), fuel(1500, 20)];
    expect(fuelSegments()).toMatchObject([{ d: 500, l: 30, c: 6 }]);
    expect(averageConsumption()).toBeCloseTo(6);
  });
  it('без двох повних баків цифри немає', () => {
    app.garage.expenses = [fuel(1000, 40), fuel(1300, 10, false)];
    expect(averageConsumption()).toBeNull();
  });
});

describe('план ТО', () => {
  const item = { id: 'oil', name: 'Олива', km: 15000, months: 12 };
  const service = (date: string, km: number) =>
    (app.garage.services = [{ id: 's', date, km, items: ['oil'] }]);

  it('прострочено за кілометрами, хоча за датою ще рано', () => {
    service('2026-10-01', 84_000);
    expect(itemStatus(item)).toMatchObject({ lv: 'bad', kl: -1000 });
  });
  it('прострочено за датою, хоча пробіг малий', () => {
    service('2025-12-01', 99_000);
    expect(itemStatus(item)).toMatchObject({ lv: 'bad', due: '2026-12-01' });
  });
  it('скоро і норма', () => {
    service('2026-10-01', 86_500);
    expect(itemStatus(item).lv).toBe('warn');
    service('2026-10-01', 99_000);
    expect(itemStatus(item).lv).toBe('ok');
  });
  it('без записів не вигадує термін', () => expect(itemStatus(item).lv).toBe('none'));
});

describe('пробіг', () => {
  const ago = (minutes: number) => Date.now() - minutes * 60_000;
  it('росте після завершених поїздок і лише один раз', () => {
    app.garage.car.odoT = ago(600);
    app.trips = [{ t: ago(300), e: ago(270), s: 1800, km: 25.5, l: 0, max: 90, fu: false }];
    updateOdometer();
    updateOdometer();
    expect(app.garage.car.mileage).toBe(100_025.5);
  });
  it('поїздка, що ще триває, чекає завершення', () => {
    app.garage.car.odoT = ago(600);
    app.trips = [{ t: ago(20), e: ago(1), s: 1200, km: 12, l: 0, max: 90, fu: false }];
    updateOdometer();
    expect(app.garage.car.mileage).toBe(100_000);
  });
  it('середній пробіг за день потребує хоча б двох тижнів', () => {
    app.garage.readings = [{ date: '2026-12-25', km: 99_000 }];
    expect(kmPerDay()).toBeNull();
    app.garage.readings.push({ date: '2026-12-01', km: 97_000 });
    expect(kmPerDay()).toBeCloseTo(100);
  });
});

describe('обмін між телефонами', () => {
  const entry = (id: string, u: number, note = '') => ({ id, u, note, date: '2026-01-01' });

  it('новіша зміна перемагає незалежно від порядку', () => {
    const a = { ...emptyGarage(), expenses: [entry('1', 10, 'старе')] };
    const b = { ...emptyGarage(), expenses: [entry('1', 20, 'нове'), entry('2', 5)] };
    const [ab, ba] = [mergeGarage(a, b), mergeGarage(b, a)];
    expect(ab.expenses.find((e) => e.id === '1')?.note).toBe('нове');
    expect(new Set(ab.expenses.map((e) => e.id))).toEqual(new Set(ba.expenses.map((e) => e.id)));
  });

  it('видалене не повертається зі старої копії іншого телефона', () => {
    upsert('expenses', undefined, { id: 'x', date: '2026-12-31', cat: 'wash', amount: 20 });
    const oldCopy = structuredClone(app.garage);
    vi.setSystemTime(Date.now() + 1000);
    removeRecord('expenses', 'x')();
    absorbGarage(oldCopy);
    expect(app.garage.expenses).toEqual([]);
  });

  it('паралельні зміни різних розділів зберігаються обидві', () => {
    const other = structuredClone(app.garage);
    updateGarage((g) => (g.car = { ...g.car, plate: 'ABC' }));
    other.done = { 'winter-2026': ['a'] };
    other.kt.done = Date.now();
    absorbGarage(other);
    expect(app.garage.car.plate).toBe('ABC');
    expect(app.garage.done['winter-2026']).toEqual(['a']);
  });

  it('перенесення з «Мій гараж» нічого не губить і повтор не дублює', () => {
    const old = {
      savedAt: Date.now() - 1000,
      car: { name: 'Astra', mileage: 100_500, mileageDate: '2026-12-30' },
      plan: [{ id: 'oil', name: 'Олива', km: 15000, months: 12 }],
      services: [{ id: 's1', date: '2026-01-02', items: ['oil'], km: 90_000 }],
      expenses: [fuel(90_100, 40), { id: 'e1', date: '2026-02-01', cat: 'wash', amount: 30 }],
      docs: [],
      diag: [],
      readings: [{ date: '2026-01-02', km: 90_000 }],
    };
    importGarage(structuredClone(old));
    importGarage(structuredClone(old));
    expect(compareGarage(old)).toMatchObject({ bad: [], sum: 270, sumG: 270 });
    expect(app.garage.expenses).toHaveLength(2);
  });
});

it('журнал зводить усі витрати', () => {
  app.garage.expenses = [fuel(1000, 10), { id: 'w', date: '2025-05-01', cat: 'wash', amount: 15 }];
  app.garage.services = [{ id: 's', date: '2026-02-01', cost: 300, items: [] }];
  expect(sumAmounts(allEvents(), '2026')).toBe(360);
  expect(sumAmounts(allEvents(), '2025')).toBe(15);
});

describe('нагадування', () => {
  it('прострочене — одразу, майбутнє — у свій день, документ — за 30 і 3 дні', () => {
    app.garage.plan = [
      { id: 'air', name: 'Повітряний фільтр', km: 0, months: 12 },
      { id: 'cabin', name: 'Салонний фільтр', km: 0, months: 12 },
      { id: 'belt', name: 'Без записів', km: 0, months: 12 },
    ];
    app.garage.services = [
      { id: 'a', date: '2025-06-01', items: ['air'] },
      { id: 'b', date: '2026-06-01', items: ['cabin'] },
    ];
    app.garage.docs = [{ id: 'oc', title: 'Страховка', date: '2027-03-31' }];
    scheduleReminders();
    const list = reminders();
    const day = (at: number) => new Date(at).toLocaleDateString('sv');
    expect(list.map((r) => [r.x, r.at && day(r.at)])).toEqual([
      ['Повітряний фільтр', 0],
      ['Салонний фільтр', '2027-06-01'],
      ['Страховка до 31.03.2027', '2027-03-01'],
      ['Страховка до 31.03.2027', '2027-03-28'],
    ]);
    expect(new Set(list.map((r) => r.k)).size).toBe(list.length);
  });
});

describe('підказка про заправку', () => {
  const level = (percent: number, minutesAgo: number) => {
    app.mode = 'off';
    app.values = { fuel: { v: percent, t: Date.now() - minutesAgo * 60_000 } };
    detectRefuel();
  };
  it('рівень виріс — підказує, коливання в баку — ні', () => {
    level(20, 90);
    level(25, 60);
    expect(store.get('fa', null)).toBeNull();
    level(90, 30);
    expect(store.get('fa', null)?.l).toBe(36);
  });
});

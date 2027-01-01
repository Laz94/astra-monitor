import { describe, expect, it } from 'vitest';
import { advise, type CarFacts } from '../src/core/advisor';
import { SYMPTOMS } from '../src/core/symptoms';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const car = (facts: Partial<CarFacts> = {}): CarFacts => ({
  values: {},
  faults: [],
  burns: [],
  trips: [],
  consumption: [],
  overdue: [],
  now: NOW,
  ...facts,
});
const ids = (facts: Partial<CarFacts>) => advise(car(facts)).map((a) => a.id);
const burns = (...km: number[]) => km.map((k, i) => ({ t: NOW - i * DAY, km: k }));
const trips = (...km: number[]) =>
  km.map((k, i) => ({ t: NOW - (i + 1) * DAY, km: k, s: 600, l: 0, max: 50, fu: false }));

it('без даних і зі справним авто мовчить', () => {
  expect(ids({})).toEqual([]);
  expect(ids({ values: { cool: 90, volt: 14.2, rpm: 850, soot: 40 }, burns: burns(420, 390, 410) })).toEqual(
    [],
  );
});

it('найнебезпечніше стоїть першим', () => {
  const list = advise(car({ faults: [{ c: 'P0401' }, { c: 'P0524' }], overdue: ['air'] }));
  expect(list[0]).toMatchObject({ id: 'oil-pressure', level: 'bad' });
  expect(list).toHaveLength(3);
});

describe('DPF', () => {
  it('датчик тиску разом із частими випалами вказує на датчик, а не на фільтр', () => {
    const [advice] = advise(car({ faults: [{ c: 'P2453' }], burns: burns(90, 110, 80) }));
    expect(advice.id).toBe('dpf-sensor');
    expect(advice.why).toContain('датчик бреше');
  });
  it('попіл і сажа — різні поради', () => {
    expect(advise(car({ faults: [{ c: 'P242F' }] }))[0].title).toContain('попелом');
    expect(advise(car({ values: { soot: 115 } }))[0].title).toContain('переповнений');
  });
  it('помічає, що випали почастішали', () => {
    expect(ids({ burns: burns(210, 220, 205, 420, 400, 410) })).toEqual(['frequent-burns']);
    expect(ids({ burns: burns(150, 140) })).toEqual([]);
  });
});

it('низька напруга: акумулятор без двигуна, генератор із двигуном', () => {
  expect(ids({ values: { volt: 11.6, rpm: 0 } })).toEqual(['battery']);
  expect(ids({ values: { volt: 12.1, rpm: 900 } })).toEqual(['charging']);
});

it('холодний двигун після довгої їзди — термостат, а після запуску ні', () => {
  expect(ids({ values: { cool: 68, run: 35, rpm: 2000, speed: 90 } })).toEqual(['thermostat']);
  expect(ids({ values: { cool: 40, run: 3, rpm: 900 } })).toEqual([]);
  expect(ids({ values: { cool: 62, run: 30, rpm: 800, speed: 0 } })).toEqual([]);
});

it('прострочений паливний фільтр зв’язується з низьким тиском', () => {
  expect(advise(car({ faults: [{ c: 'P0087' }], overdue: ['fuel'] }))[0].title).toContain('паливний фільтр');
});

it('короткі поїздки й зріст витрати', () => {
  expect(ids({ trips: trips(3, 4, 2, 5, 6, 3) })).toEqual(['short-trips']);
  expect(ids({ trips: trips(3, 4, 60, 50, 6, 30) })).toEqual([]);
  expect(ids({ consumption: [6.1, 6.0, 6.2, 7.4] })).toEqual(['consumption']);
  expect(ids({ consumption: [6.1, 6.0, 6.2, 6.4] })).toEqual([]);
});

it('кожна порада й симптом мають що зробити', () => {
  const everything = advise(
    car({
      faults: ['P0016', 'P0087', 'P0128', 'P0299', 'P0401', 'P0524', 'P0671', 'P2453', 'P2463'].map((c) => ({
        c,
      })),
    }),
  );
  expect(everything.length).toBeGreaterThanOrEqual(9);
  for (const a of everything) expect(a.steps.length && a.why.length, a.id).toBeTruthy();
  for (const s of SYMPTOMS) expect(s.causes.length, s.id).toBeGreaterThan(1);
  expect(new Set(SYMPTOMS.map((s) => s.id)).size).toBe(SYMPTOMS.length);
});

it('вузол, що не встигає за командою блока, потрапляє в поради', () => {
  const gap = { id: 'boost' as const, gap: 45, count: 20, follows: false };
  const [advice] = advise(car({ gaps: [gap] }));
  expect(advice.id).toBe('slow-boost');
  expect(advice.why).toContain('45 кПа');
  expect(ids({ gaps: [{ ...gap, follows: true }] })).toEqual([]);
});

it('пояснює, що може не пускати регенерацію', () => {
  const soot = (cool: number) =>
    advise(car({ values: { soot: 90, rpm: 800, cool } })).find((a) => a.id === 'soot-high')!.why;
  expect(soot(50)).toContain('не нагрівся');
  expect(soot(85)).not.toContain('заважати');
});

it('незвична корекція форсунки називає циліндр', () => {
  const [advice] = advise(car({ unusual: [{ id: 'bal2', now: 2.4, lo: -0.4, hi: 0.5 }] }));
  expect(advice.title).toContain('циліндр 2');
});

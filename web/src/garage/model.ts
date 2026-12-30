import { app, store } from '../app/state';
import { dateDots, parseDate, toNumber } from '../core/format';
import { drawLook } from '../features/look';
import { LIST_KEYS, OBJECT_KEYS, emptyGarage, type Entry, type Garage, type ListKey } from './schema';
import { setMileage, updateOdometer } from './stats';
import { drawGarage } from './view';
import { deviceId, publishGarage } from '../sync/sync';

export const hasGarage = () =>
  !!app.garage.car.name || !!app.garage.plan.length || !!app.garage.expenses.length;

export const recordId = (x: Entry): string => x.id || x.date;

export const newId = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

export const CATEGORIES: Record<string, string> = {
  fuel: 'Пальне',
  service: 'Сервіс',
  parts: 'Запчастини',
  wash: 'Мийка',
  insurance: 'Страховка',
  tax: 'Збори й техогляд',
  parking: 'Паркінг',
  road: 'Дороги',
  tires: 'Шини',
  fines: 'Штраф',
  other: 'Інше',
};

export const category = (k: string) => CATEGORIES[k] || 'Інше';

export const STATIONS: Record<string, string> = {
  orlen: 'Orlen · Verva ON',
  other: 'Інша заправка',
};

export const PLAN_ICONS: Record<string, string> = {
  oil: 'oil',
  fuel: 'fuel',
  air: 'air',
  cabin: 'air',
  brakefl: 'oil',
  pads: 'gau',
  glow: 'fire',
  belt: 'time',
  chain: 'time',
  coolant: 'temp',
  battery: 'volt',
  ac: 'air',
};

/* злиття двох копій гаража */
export function mergeGarage(a: Partial<Garage>, b: Partial<Garage>): Garage {
  const o: any = emptyGarage();
  for (const s of [a, b]) {
    for (const k in s.del || {}) {
      o.del[k] = Math.max(o.del[k] || 0, s.del[k]);
    }
  }
  for (const l of LIST_KEYS) {
    const m = new Map<string, Entry>();
    for (const s of [a, b]) {
      for (const x of s[l] || []) {
        const k = recordId(x);
        const p = m.get(k);
        if (!p || (x.u || 0) > (p.u || 0)) {
          m.set(k, x);
        }
      }
    }
    o[l] = [...m.values()].filter((x) => (o.del[l + ':' + recordId(x)] || 0) < (x.u || 1));
  }
  for (const k of OBJECT_KEYS) {
    const ta = a.kt?.[k] || 0;
    const tb = b.kt?.[k] || 0;
    const s = tb > ta || (!Object.keys(a[k] || {}).length && b[k]) ? b : a;
    o[k] = s[k] || o[k];
    o.kt[k] = Math.max(ta, tb);
  }
  return o;
}

/* зміна стану: позначає часом усе, що змінилося */
export function updateGarage(fn: (garage: Garage) => void) {
  const w0 = JSON.parse(JSON.stringify(app.garage));
  const t = Date.now();
  fn(app.garage);
  for (const l of LIST_KEYS) {
    const old = new Map(w0[l].map((x) => [recordId(x), JSON.stringify(x)]));
    for (const x of app.garage[l]) {
      if (!x.id && l !== 'readings') {
        x.id = newId();
      }
      if (old.get(recordId(x)) !== JSON.stringify(x)) {
        x.u = t;
      }
      old.delete(recordId(x));
    }
    for (const k of old.keys()) {
      app.garage.del[l + ':' + k] = t;
    }
  }
  for (const k of OBJECT_KEYS) {
    if (JSON.stringify(app.garage[k]) !== JSON.stringify(w0[k])) {
      app.garage.kt[k] = t;
    }
  }
  saveGarage();
  publishGarage();
}

export function saveGarage() {
  store.set('gar', app.garage);
  if ((app.garage.kt.photo || 0) !== store.get('phT', 0)) {
    store.set('phT', app.garage.kt.photo || 0);
    store.set('photo', app.garage.photo.d || null);
    drawLook();
  }
  drawGarage();
}

export function absorbGarage(g: Garage, by?: string) {
  const n = mergeGarage(app.garage, g);
  if (by && by !== deviceId()) {
    store.set('gEq', {
      t: Date.now(),
      ok: canonicalGarage(n) === canonicalGarage(g),
    });
  }
  if (JSON.stringify(n) === JSON.stringify(app.garage)) {
    return;
  }
  app.garage = n;
  saveGarage();
}

/* самоперевірка: чи кожен перенесений запис справді є тут і чи збігаються його поля */
export const stableString = (x) =>
  JSON.stringify(x, (k, v) =>
    k === 'u'
      ? undefined
      : v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((q) => [q, v[q]]),
          )
        : v,
  );

export const canonicalGarage = (g: any) =>
  stableString([
    ...LIST_KEYS.map((l) => [...(g[l] || [])].sort((a, b) => (recordId(a) < recordId(b) ? -1 : 1))),
    ...OBJECT_KEYS.map((k) => g[k] || {}),
  ]);

export const LIST_NAMES: Record<string, string> = {
  fuel: 'Заправки',
  exp: 'Інші витрати',
  services: 'Сервіс',
  plan: 'План ТО',
  docs: 'Документи',
  diag: 'Діагностика',
  readings: 'Показники пробігу',
};

export function compareGarage(d: any) {
  const bad = [];
  const n: Record<string, number> = {};
  let sum = 0;
  let sumG = 0;
  for (const l of LIST_KEYS) {
    for (const x of Array.isArray(d[l]) ? d[l] : []) {
      const k = l === 'expenses' ? (x.cat === 'fuel' ? 'fuel' : 'exp') : l;
      n[k] = (n[k] || 0) + 1;
      const m = app.garage[l].find((q) => recordId(q) === recordId(x));
      if (l === 'expenses') {
        sum += toNumber(x.amount) || 0;
        sumG += m ? toNumber(m.amount) || 0 : 0;
      }
      if (!m) {
        bad.push(LIST_NAMES[k] + ': немає запису ' + dateDots(x.date || ''));
      } else if (
        (m.u || 0) <= (d.savedAt || 1) &&
        stableString(m) !==
          stableString({
            ...x,
            u: 0,
          })
      ) {
        bad.push(LIST_NAMES[k] + ': відрізняється ' + (x.name || x.title || dateDots(x.date || '')));
      }
    }
  }
  return {
    bad,
    n,
    sum: Math.round(sum * 100) / 100,
    sumG: Math.round(sumG * 100) / 100,
  };
}

/* дані з «Мій гараж»: записи без позначки часу отримують час збереження тієї копії */
export function importGarage(d: any) {
  const t = d.savedAt || 1;
  const o = emptyGarage();
  for (const l of LIST_KEYS) {
    o[l] = (Array.isArray(d[l]) ? d[l] : []).map((x) => ({
      ...x,
      u: x.u || t,
    }));
  }
  for (const k of OBJECT_KEYS) {
    if (d[k] && Object.keys(d[k]).length) {
      o[k] = JSON.parse(JSON.stringify(d[k]));
      o.kt[k] = d.kt?.[k] || t;
    }
  }
  o.del = d.del || {};
  if (o.car.photo) {
    o.photo = {
      d: o.car.photo,
    };
    o.kt.photo = t;
  }
  delete o.car.photo;
  if (o.car.mileageDate && !o.car.odoT) {
    o.car.odoT = +parseDate(o.car.mileageDate) + 86400000 - 1;
  }
  absorbGarage(o);
  publishGarage();
  updateOdometer();
}

export const upsert = (l: ListKey, id: string | undefined, r: Entry) =>
  updateGarage((g) => {
    const i = g[l].findIndex((x) => x.id === id);
    if (i < 0) {
      g[l].push({
        id: newId(),
        ...r,
      });
    } else {
      g[l][i] = {
        ...g[l][i],
        ...r,
      };
    }
    if (i < 0 && r.id) {
      g[l].at(-1).id = r.id;
    }
    if (r.km) {
      setMileage(g, r.km, r.date);
    }
  });

export const removeRecord = (l: ListKey, id: string) => () =>
  updateGarage((g) => {
    g[l] = g[l].filter((x) => x.id !== id);
  });

export const findRecord = (l: ListKey, id: string | undefined): any => app.garage[l].find((x) => x.id === id);

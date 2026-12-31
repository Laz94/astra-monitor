import { native } from '../app/platform';
import { app, cfg, store } from '../app/state';
import {
  addToDate,
  dateDots,
  daysBetween,
  daysTo,
  isoDate,
  parseDate,
  thousands,
  toNumber,
  today,
} from '../core/format';
import type { Entry, Garage, PlanItem } from './schema';
import { hasGarage, updateGarage } from './model';
import { drawRefuelHint } from './view';

/* пробіг росте сам: додає завершені поїздки, новіші за останній введений одометр */
export function updateOdometer() {
  const c = app.garage.car;
  if (!toNumber(c.mileage) || !c.odoT) {
    return;
  }
  const L = app.trips.filter(
    (t) => t.t > c.odoT && (t.e || t.t + t.s * 1000) < Date.now() - 360000 && t.km > 0.2,
  );
  if (!L.length) {
    return;
  }
  updateGarage((g) => {
    let m = toNumber(g.car.mileage);
    let e = g.car.odoT;
    for (const t of L) {
      m += t.km;
      e = Math.max(e, t.e || t.t + t.s * 1000);
    }
    g.car = {
      ...g.car,
      mileage: Math.round(m * 10) / 10,
      odoT: e,
      mileageDate: isoDate(new Date(e)),
      auto: 1,
    };
    /* діагностика за день записується сама */
    const F = store.get('last', null);
    const D = store.get('dtc', null);
    if (F && F.t) {
      const day = isoDate(new Date(F.t));
      const x: any = {
        id: 'am-s-' + day,
        date: day,
        km: Math.round(m),
        src: 'astra',
        codes: D
          ? D.c.map((q) => ({
              c: q.c,
              d: q.d,
            }))
          : [],
        note: D ? '' : 'Помилки не зчитувались.',
      };
      if (F.soot != null) {
        x.soot = Math.round(F.soot);
      }
      if (F.dist != null) {
        x.sinceRegenKm = Math.round(F.dist);
      }
      if (F.volt != null) {
        x[F.rpm > 300 ? 'battOn' : 'battOff'] = F.volt;
      }
      if (F.cool != null) {
        x.coolant = Math.round(F.cool);
      }
      const i = g.diag.findIndex((q) => q.id === x.id);
      if (i < 0) {
        g.diag.push(x);
      } else {
        g.diag[i] = {
          ...g.diag[i],
          ...x,
        };
      }
    }
    const day = isoDate(new Date(e));
    g.readings = g.readings.filter((q) => q.date !== day);
    g.readings.push({
      date: day,
      km: Math.round(m),
    });
  });
}

export const setMileage = (g: Garage, km: any, date?: string) => {
  km = toNumber(km);
  if (km && km > (toNumber(g.car.mileage) || 0) + 1) {
    g.car = {
      ...g.car,
      mileage: km,
      mileageDate: date || today(),
      odoT: !date || date === today() ? Date.now() : +parseDate(date) + 86400000 - 1,
      auto: 0,
    };
  }
};

/* розрахунки */
export const mileagePoints = () => {
  const p: { d: string; km: number }[] = [];
  for (const l of ['readings', 'services', 'expenses', 'diag']) {
    for (const r of app.garage[l]) {
      if (toNumber(r.km) && r.date) {
        p.push({
          d: r.date,
          km: toNumber(r.km),
        });
      }
    }
  }
  if (toNumber(app.garage.car.mileage) && app.garage.car.mileageDate) {
    p.push({
      d: app.garage.car.mileageDate,
      km: toNumber(app.garage.car.mileage),
    });
  }
  return p.sort((a, b) => a.d.localeCompare(b.d) || a.km - b.km);
};

export const kmPerDay = () => {
  const p = mileagePoints();
  if (p.length < 2) {
    return null;
  }
  const a = p[0];
  const b = p.at(-1);
  const d = daysBetween(a.d, b.d);
  if (d < 14 || b.km <= a.km) {
    return null;
  } else {
    return (b.km - a.km) / d;
  }
};

export const itemHistory = (id: string): Entry[] =>
  app.garage.services
    .filter((s) => (s.items || []).includes(id))
    .sort((a, b) => String(b.date).localeCompare(a.date) || (toNumber(b.km) || 0) - (toNumber(a.km) || 0));

export const planItem = (id: string | undefined) => app.garage.plan.find((p) => p.id === id);

export interface ItemStatus {
  it: PlanItem;
  last?: Entry;
  /** Історія замін, новіші перші */
  h: Entry[];
  lv: 'none' | 'ok' | 'warn' | 'bad';
  /** Частка використаного ресурсу, 1 — пора */
  p: number;
  /** Термін за датою і скільки днів лишилось */
  due?: string;
  dl?: number;
  /** Скільки км лишилось і орієнтовна дата */
  kl?: number;
  kd?: string | null;
  next?: string;
}

export function itemStatus(it: PlanItem): ItemStatus {
  const h = itemHistory(it.id);
  const last = h[0];
  const m = toNumber(app.garage.car.mileage) || 0;
  const pc = kmPerDay();
  const base = last ? last.date : it.since;
  const bk = last ? toNumber(last.km) : null;
  const r: ItemStatus = {
    it,
    last,
    h,
    lv: 'none',
    p: 0,
  };
  if (!base) {
    return r;
  }
  let a = 0;
  let b = 0;
  if (it.months > 0) {
    r.due = addToDate(base, it.months);
    r.dl = daysTo(r.due);
    a = daysBetween(base, today()) / (it.months * 30.44);
  }
  if (it.km > 0 && bk != null) {
    r.kl = bk + it.km - m;
    b = (m - bk) / it.km;
    r.kd = r.kl <= 0 ? today() : pc ? addToDate(today(), 0, r.kl / pc) : null;
  }
  r.p = Math.max(a, b);
  r.next = [r.due, r.kd].filter(Boolean).sort()[0];
  r.lv = r.p >= 1 ? 'bad' : r.p >= 0.85 ? 'warn' : 'ok';
  return r;
}

export const allStatuses = () => {
  const k = {
    bad: 3,
    warn: 2,
    ok: 1,
    none: 0,
  };
  return app.garage.plan.map(itemStatus).sort((a, b) => k[b.lv] - k[a.lv] || b.p - a.p);
};

export const nextDocuments = (d) => {
  if (!d.date) {
    return {
      d,
      lv: 'none',
    };
  }
  const l = daysTo(d.date);
  return {
    d,
    l,
    lv: l < 0 ? 'bad' : l <= 30 ? 'warn' : 'ok',
  };
};

export const diagnosticTitle = (d) =>
  [
    toNumber(d.soot) != null ? 'сажа ' + d.soot + '%' : '',
    toNumber(d.sinceRegenKm) != null ? thousands(d.sinceRegenKm) + ' км від випалу' : '',
    (d.codes || []).length ? 'помилок: ' + d.codes.length : '',
  ]
    .filter(Boolean)
    .join(', ');

/** Подія журналу: `k` — вид, `a` — сума. */
export type JournalEvent = Entry & { k: string; a: number };

export const allEvents = (): JournalEvent[] =>
  [
    ...app.garage.expenses.map((e) => ({
      ...e,
      k: e.cat === 'fuel' ? 'fuel' : 'exp',
      a: toNumber(e.amount) || 0,
    })),
    ...app.garage.services.map((s) => ({
      ...s,
      k: s.type === 'purchase' ? 'buy' : 'svc',
      a: toNumber(s.cost) || 0,
    })),
    ...app.garage.diag.map((d) => ({
      id: d.id,
      date: d.date,
      km: d.km,
      k: 'diag',
      a: 0,
      note: [diagnosticTitle(d), d.note].filter(Boolean).join('. '),
    })),
  ].sort(
    (a, b) => String(b.date).localeCompare(String(a.date)) || (toNumber(b.km) || 0) - (toNumber(a.km) || 0),
  );

export const sumAmounts = (l, p) =>
  l.filter((e) => String(e.date).startsWith(p)).reduce((s, e) => s + e.a, 0);

export function fuelSegments() {
  const f = app.garage.expenses
    .filter((e) => e.cat === 'fuel' && toNumber(e.km) && toNumber(e.liters))
    .sort((a, b) => toNumber(a.km) - toNumber(b.km));
  const o = [];
  let st = null;
  let l = 0;
  for (const e of f) {
    const full = e.full !== false;
    if (toNumber(e.startKm)) {
      st = toNumber(e.startKm);
      l = 0;
    }
    if (st == null) {
      if (full) {
        st = toNumber(e.km);
        l = 0;
      }
      continue;
    }
    l += toNumber(e.liters);
    if (full) {
      const d = toNumber(e.km) - st;
      if (d > 0) {
        o.push({
          date: e.date,
          d,
          l,
          c: (l / d) * 100,
        });
      }
      st = toNumber(e.km);
      l = 0;
    }
  }
  return o;
}

export const averageConsumption = () => {
  const s = fuelSegments();
  const d = s.reduce((a, x) => a + x.d, 0);
  if (d) {
    return (s.reduce((a, x) => a + x.l, 0) / d) * 100;
  } else {
    return null;
  }
};

export const oneDecimal = (x) => x.toFixed(1).replace('.', ',');

export const season = () => {
  const m = new Date().getMonth();
  if (m >= 9 || m <= 2) {
    return 'winter';
  } else {
    return 'summer';
  }
};

export const seasonKey = (s) => {
  const d = new Date();
  return s + '-' + (d.getFullYear() - (s === 'winter' && d.getMonth() <= 2 ? 1 : 0));
};

/* підказка про заправку: рівень у баку виріс, а запису за цей день немає */
export function detectRefuel() {
  if (app.mode === 'demo') {
    return;
  }
  const x = app.values.fL || app.values.fuel;
  if (!x || x.v == null) {
    return;
  }
  const l = app.values.fL ? x.v : (x.v / 100) * cfg.tank;
  const p = store.get('fl', null);
  const src = app.values.fL ? 1 : 0;
  if (p && x.t <= p.t) {
    return;
  }
  if (p && p.src === src && l - p.l >= 7 && x.t - p.t < 518400000) {
    store.set('fa', {
      t: x.t,
      l: Math.round(l - p.l),
    });
  }
  store.set('fl', {
    t: x.t,
    l,
    src,
  });
  drawRefuelHint();
}

/* нагадування для Android: застосунок показує їх сам у потрібний день */
export function scheduleReminders() {
  if (!native || !native.remind || !hasGarage()) {
    return;
  }
  const L = [];
  const at = (d) => +parseDate(d) + 36000000;
  for (const r0 of app.garage.plan.map(itemStatus)) {
    if (r0.lv === 'none') {
      continue;
    }
    const d = r0.lv === 'bad' ? today() : r0.next;
    if (d) {
      L.push({
        k: r0.it.id + ':' + (r0.last?.id || 's'),
        x: r0.it.name,
        at: r0.lv === 'bad' ? 0 : at(d),
      });
    }
  }
  for (const d of app.garage.docs) {
    if (d.date) {
      L.push({
        k: d.id + ':' + d.date + ':30',
        x: d.title + ' до ' + dateDots(d.date),
        at: at(addToDate(d.date, 0, -30)),
      });
      L.push({
        k: d.id + ':' + d.date + ':3',
        x: d.title + ' до ' + dateDots(d.date),
        at: at(addToDate(d.date, 0, -3)),
      });
    }
  }
  native.remind(JSON.stringify(L));
}

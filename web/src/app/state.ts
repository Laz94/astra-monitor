import { SENSORS, makeCustomSensor, sensorContext, type CustomSensor } from '../core/sensors';
import type { Assessment, Burn, Fault, Sensor, SootPoint, Trip } from '../core/types';
import { emptyGarage, type Garage } from '../garage/schema';

/** Сховище в телефоні. Префікс `am_` не змінювати: під ним лежать дані встановлених версій. */
export const store = {
  get(k: string, d?: any): any {
    try {
      return JSON.parse(localStorage.getItem('am_' + k)) ?? d;
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown): void {
    try {
      localStorage.setItem('am_' + k, JSON.stringify(v));
    } catch {}
  },
};

export const cfg = Object.assign(
  {
    scale: 1,
    snd: 1,
    tank: 56,
    fav: ['fuel', 'volt', 'cool', 'amb', 'rpm', 'boost', 'oilT', 'soot'],
    col: '#ffffff',
    auto: 1,
  },
  store.get('cfg', {}),
);

export const saveCfg = () => store.set('cfg', cfg);

/** Чи йде випал. Без коду етапу покладаємось на запит блока: точніше такі авто не скажуть. */
export const isBurning = () => (value('rgS') ?? value('regen') ?? 0) > 0;

export const hasSensor = (s: Sensor) => app.values[s.id] || app.chosenPids[s.id];

export const storedFaultCount = () => (app.mode === 'demo' ? 0 : (store.get('dtc', null)?.c || []).length);

export const value = (id: string): number | undefined => app.values[id]?.v;

export function putValue(id: string, v: number | null | undefined, t = Date.now()) {
  if (v == null || !isFinite(v)) {
    return;
  }
  app.values[id] = {
    v,
    t,
  };
  const h = (app.history[id] ??= []);
  h.push([t, v]);
  if (h.length > 900) {
    h.shift();
  }
}

export const formatValue = (s: Sensor, v: number | null | undefined): string =>
  v == null
    ? '—'
    : s.id === 'regen'
      ? v
        ? 'Потрібна'
        : 'Ні'
      : v.toLocaleString('uk-UA', {
          minimumFractionDigits: s.d,
          maximumFractionDigits: s.d,
        });

export const assess = (s: Sensor): Assessment => {
  const v = value(s.id);
  if (v == null || !s.st) {
    return ['', ''];
  } else {
    return s.st(v);
  }
};

export function derive() {
  const m = value('map');
  if (app.mode === 'on' && m != null) {
    putValue('boost', (m - (value('baro') ?? 101)) / 100);
  }
  if (app.mode === 'on') {
    const n =
      value('nm') ?? (value('tqA') != null && value('tqF') ? (value('tqA') * value('tqF')) / 100 : null);
    if (n != null && value('rpm') != null) {
      putValue('hp', Math.max(0, (n * value('rpm')) / 7023.5));
    }
  }
  if (app.mode === 'on' && !app.chosenPids.rate) {
    const a = value('maf');
    const l = value('lam');
    app.rateEstimated = a != null && l > 0.5;
    if (app.rateEstimated) {
      putValue(
        'rate',
        value('rpm') > 300 ? (l > 1.98 && value('load') < 2 ? 0 : (a * 3600) / (l * 14.5 * 835)) : 0,
      );
    }
  }
}

export const newTrip = (): Trip => ({
  t: Date.now(),
  s: 0,
  km: 0,
  l: 0,
  max: 0,
  fu: false,
});

export const lastSummary = () => {
  const o: Record<string, number> = { t: Date.now() };
  ['soot', 'dist', 'avg', 'volt', 'cool', 'rpm', 'amb', 'fuel'].forEach((i) => {
    const v = value(i);
    if (v != null && isFinite(v)) {
      o[i] = +(+v).toFixed(2);
    }
  });
  if (Object.keys(o).length > 1) {
    return o;
  } else {
    return null;
  }
};

export const liveSnapshot = () => {
  const v = {};
  let t = 0;
  for (const i in app.values) {
    v[i] = +(+app.values[i].v).toFixed(3);
    t = Math.max(t, app.values[i].t);
  }
  if (t) {
    return {
      t,
      v,
    };
  } else {
    return null;
  }
};

/** Єдиний змінний стан програми. Екрани читають звідси, змінюють його функції в features, garage та obd. */
export const app = {
  overdue: [] as any[],
  costPerKm: 0,
  verdictTarget: '',
  mode: 'demo' as 'demo' | 'on' | 'off',
  values: {} as Record<string, { v: number; t: number }>,
  history: {} as Record<string, [t: number, v: number][]>,
  rateEstimated: false,
  hasBackground: 0,
  pollPaused: 0,
  link: null as Link | null,
  buffer: '',
  pending: null as any,
  queue: Promise.resolve() as Promise<any>,
  protocol: '6',
  chosenPids: {} as Record<string, string>,
  pollId: 0,
  adapter: {} as { name?: string; ver?: string; proto?: string; vin?: string; sup?: Set<number> },
  nativeListener: null as any,
  connecting: 0,
  manualDisconnect: 0,
  demoStart: Date.now(),
  burns: store.get('regs', []) as Burn[],
  sootHistory: store.get('snaps', []) as SootPoint[],
  lastSavedAt: 0,
  lastDistance: null as number | null,
  lastSootAt: 0,
  audio: null as AudioContext | null,
  alertKey: '',
  trip: newTrip(),
  trips: store.get('trips', []) as Trip[],
  lastTickAt: Date.now(),
  showAllTrips: false,
  recording: null as any,
  acceleration: null as any,
  finishedLog: null as any,
  faults: null as Fault[] | null,
  scanResult: store.get('found', null),
  scanning: 0,
  tab: 'car',
  dataView: 'all',
  burnsKey: 'x',
  toastTimer: 0 as any,
  moreView: 'trip',
  enterTimer: 0 as any,
  openSensorId: null as string | null,
  backgroundAt: 0,
  backgroundNote: '',
  faultsShownAt: 0,
  syncKey: '',
  topic: '',
  cipherKey: null as CryptoKey | null,
  sockets: [] as Socket[],
  receivedAt: 0,
  sentAt: 0,
  garage: Object.assign(emptyGarage(), store.get('gar', {})) as Garage,
  garageTab: 'home',
  journalFilter: 'all',
  moneyPeriod: 'year',
  garageSelection: null as string | null,
  garageKey: '',
};

export interface Link {
  name: string;
  write(text: string): void | Promise<void>;
  close(): void | Promise<void>;
  [key: string]: any;
}
export interface Socket {
  url: string;
  ready: boolean;
  ws: WebSocket | null;
}

sensorContext.sootScale = () => cfg.scale;
sensorContext.engineRunning = () => (value('rpm') ?? 0) > 400;

/** Датчики, які користувач додав за кодом. */
export const customSensors: CustomSensor[] = store.get('custom', []);
SENSORS.push(...customSensors.map(makeCustomSensor));

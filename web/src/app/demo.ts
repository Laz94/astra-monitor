import { app, putValue } from './state';

export function demo(at = Date.now()) {
  const t = (at - app.demoStart) / 1000;
  const k = 0.5 - Math.cos(t / 14) * 0.5;
  const sp = Math.max(0, k * 118 - 6);
  const a = Math.sin(t / 14);
  const o: Record<string, number> = {
    rpm: 820 + sp * 14 + Math.sin(t) * 80,
    speed: sp,
    cool: 90 + Math.sin(t / 20) * 2,
    oilT: 94 + Math.sin(t / 30) * 3,
    load: 24 + Math.max(0, a) * 46 + Math.sin(t * 2) * 4,
    pedal: 15 + Math.max(0, a) * 45,
    run: 24 + t / 60,
    map: 102 + Math.max(0, a) * 95 * k + Math.sin(t) * 3,
    baro: 101,
    iat: 14 + k * 3,
    maf: 9 + k * 62,
    egr: (1 - k) * 32,
    rail: 310 + Math.max(0.1, a) * 950 * k,
    lam: 1.7 - Math.max(0, a) * 0.4,
    rate: 0.6 + k * 8 * Math.max(0.15, a),
    fuel: 68,
    volt: 14.2 + Math.sin(t / 5) * 0.1,
    amb: 3,
    clrD: 4210,
    soot: 63 + t / 60,
    dist: 214 + t / 50,
    avg: 386,
    regen: 0,
    dp: 1 + k * 9,
    dpT: 210 + k * 120,
  };
  o.boost = (o.map - 101) / 100;
  for (const i in o) {
    putValue(i, o[i], at);
  }
}

export const DEMO_BURNS = [
  {
    t: Date.now() - 172800000,
    km: 402,
  },
  {
    t: Date.now() - 777600000,
    km: 371,
  },
  {
    t: Date.now() - 1468800000,
    km: 388,
  },
];

export const DEMO_SOOT = [22, 41, 58, 79, 12, 33, 49, 63].map((v, i) => ({
  t: Date.now() - (8 - i) * 86400000,
  v,
}));

export function initDemo() {
  app.demoStart = Date.now() - 60000;
  for (let i = 200; i >= 0; i--) {
    demo(Date.now() - i * 300);
  }
}

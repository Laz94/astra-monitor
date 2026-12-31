import { $, toast } from '../app/dom';
import { icon } from '../app/icons';
import { app, newTrip, store, value } from '../app/state';
import { dateTime, toNumber } from '../core/format';
import type { Trip } from '../core/types';
import { sensorById } from '../core/sensors';
import { openTrip } from './recorder';

export function tick() {
  const n = Date.now();
  const h = Math.min(3, (n - app.lastTickAt) / 1000) / 3600;
  app.lastTickAt = n;
  if (app.mode === 'off' || (app.mode === 'on' && !app.link)) {
    return;
  }
  const fresh = (id) => app.values[id] && n - app.values[id].t < 5000;
  if (value('rpm') > 300 && fresh('rpm')) {
    app.trip.s += h * 3600;
    if (fresh('speed')) {
      app.trip.km += value('speed') * h;
      app.trip.max = Math.max(app.trip.max, value('speed'));
    }
    if (fresh('rate')) {
      app.trip.l += value('rate') * h;
      app.trip.fu = true;
    }
  }
  if (app.recording) {
    app.recording.push(
      app.recording.ids.map((i) =>
        fresh(i) || (app.values[i] && sensorById(i)?.pr === 3) ? +value(i).toFixed(3) : '',
      ),
    );
    app.recording[app.recording.length - 1].unshift(new Date().toLocaleTimeString('uk-UA'));
    if (app.recording.length > 14400) {
      app.recording.shift();
    }
  }
}

export function endTrip(quiet = false) {
  if (app.mode === 'on' && app.trip.km > 0.2) {
    app.trips.unshift(app.trip);
    app.trips = app.trips.slice(0, 100);
    store.set('trips', app.trips);
    if (!quiet) {
      toast('Поїздку збережено');
    }
  } else if (!quiet) {
    toast(app.mode === 'on' ? 'Поїздка ще закоротка' : 'У демо поїздки не зберігаються');
  }
  app.trip = newTrip();
  drawTrips();
}

export const tripFields = (t) => [
  ['Відстань', t.km.toFixed(1).replace('.', ','), 'км'],
  ['Час', Math.floor(t.s / 60) + ':' + String(Math.floor(t.s % 60)).padStart(2, '0'), 'хв'],
  ['Середня', t.s > 20 ? Math.round(t.km / (t.s / 3600)) : '—', 'км/год'],
  ['Витрата', t.fu && t.km > 0.5 ? ((t.l / t.km) * 100).toFixed(1).replace('.', ',') : '—', 'л/100 км'],
];

/** За літрами поїздки, а якщо їх немає — за середньою витратою. */
const tripCost = (t: Trip): number => {
  const price = toNumber(app.garage.fuelPrices.orlen?.price);
  return t.fu && price ? t.l * price : t.km * app.costPerKm;
};

const costText = (t: Trip): string => {
  const cost = tripCost(t);
  if (!cost || t.km < 1) return '';
  return `<small>≈ ${cost.toFixed(cost < 10 ? 1 : 0).replace('.', ',')} zł</small>`;
};

export function drawTrips() {
  const L = app.trips.slice(0, app.showAllTrips ? 100 : 8);
  const wk = app.trips.filter((t) => t.t > Date.now() - 604800000);
  const k = wk.reduce((a, t) => a + t.km, 0);
  const c = wk.reduce((a, t) => a + tripCost(t), 0);
  $('week').innerHTML = app.trips.length
    ? `<div class="tiles" style="margin-bottom:12px"><div class="tile"><small>${icon('road')}<span>За 7 днів</span></small><span class="num">${Math.round(k)}<i>км</i></span></div>${c ? `<div class="tile"><small>${icon('fuel')}<span>Пальне за 7 днів</span></small><span class="num">≈ ${Math.round(c)}<i>zł</i></span></div>` : `<div class="tile"><small><span>Поїздок</span></small><span class="num">${wk.length}</span></div>`}</div>`
    : '';
  $('trips').innerHTML =
    L.map(
      (t) =>
        `<button class="li" data-trip="${t.t}"><span>${dateTime(t.t)}<small>${Math.round(t.s / 60)} хв, ${t.fu && t.km > 0.5 ? `≈ ${((t.l / t.km) * 100).toFixed(1).replace('.', ',')} л/100 км` : `сер. ${t.s ? Math.round((t.km / t.s) * 3600) : 0}`}, <span class="nw">макс. ${Math.round(t.max)} км/год</span></small></span><span style="text-align:right;flex:none"><span class="num">${t.km.toFixed(1).replace('.', ',')}<i>км</i></span>${costText(t)}</span></button>`,
    ).join('') +
      (app.trips.length > 8
        ? `<button class="lk" id="tM" style="width:100%;padding:14px 0;text-align:center">${app.showAllTrips ? 'Згорнути' : 'Показати всі (' + app.trips.length + ')'}</button>`
        : '') ||
    '<p class="mut" style="padding:8px 0">Поїздки з\'являться після першої їзди з Android у машині.</p>';
  if ($('tM')) {
    $('tM').onclick = () => {
      app.showAllTrips = !app.showAllTrips;
      drawTrips();
    };
  }
}

export function measureAcceleration() {
  if (!app.acceleration || !app.values.speed) {
    return;
  }
  const { v, t } = app.values.speed;
  if (app.mode === 'demo' && !app.acceleration.t0 && v > 3) {
    return;
  }
  if (t === app.acceleration.p[0]) {
    return;
  }
  if (!app.acceleration.t0) {
    if (v > 0) {
      app.acceleration.t0 = app.acceleration.p[1] === 0 ? app.acceleration.p[0] : t;
    }
    app.acceleration.p = [t, v];
    return;
  }
  const x = (g) =>
    app.acceleration.p[0] +
    ((t - app.acceleration.p[0]) * (g - app.acceleration.p[1])) / (v - app.acceleration.p[1]);
  if (!app.acceleration.f && v >= 50) {
    app.acceleration.f = (x(50) - app.acceleration.t0) / 1000;
    $('acS').textContent = '0–50 км/год: ' + app.acceleration.f.toFixed(1).replace('.', ',') + ' с';
  }
  if (v >= 100) {
    $('acV').textContent = ((x(100) - app.acceleration.t0) / 1000).toFixed(1).replace('.', ',') + ' с';
    $('acS').textContent = `0–100 км/год. До 50: ${app.acceleration.f.toFixed(1).replace('.', ',')} с`;
    app.acceleration = null;
    return;
  }
  $('acV').textContent = ((t - app.acceleration.t0) / 1000).toFixed(1).replace('.', ',') + ' с';
  app.acceleration.p = [t, v];
}

export function initTrips() {
  $('trips').addEventListener('click', (e: Event) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-trip]')?.dataset.trip;
    if (id) openTrip(+id);
  });
  $('acB').onclick = () => {
    if (app.mode === 'off') {
      return toast('Спершу підключись');
    }
    if (value('speed') > 1 && app.mode === 'on') {
      return toast('Спершу зупинись');
    }
    app.acceleration = {
      p: [Date.now(), 0],
    };
    $('acV').textContent = '0,0 с';
    $('acS').textContent = 'Готово. Рушай';
  };
  $('tripEnd').onclick = () => endTrip();
}

import { $, openSheet, patchHtml } from '../app/dom';
import { icon } from '../app/icons';
import { isViewer, native } from '../app/platform';
import { app, cfg, formatValue, liveSnapshot, store, value } from '../app/state';
import {
  emptyRecorder,
  feed,
  findUnusual,
  judgeGaps,
  judgeOdometer,
  mergeDays,
  trendOf,
  type Recorder,
  type Row,
  type Stats,
} from '../core/blackbox';
import { dateTime, escapeHtml, isoDate, thousands, toNumber } from '../core/format';
import { SENSORS, decodeRaw, sensorById } from '../core/sensors';
import type { Trip } from '../core/types';
import { hasGarage, updateGarage } from '../garage/model';
import { detectRefuel, updateOdometer } from '../garage/stats';
import { drawRefuelHint } from '../garage/view';

const LIVE_EVERY = 30_000;
let recorder: Recorder = { ...emptyRecorder(), ...store.get('rec', {}) };
let liveAt = 0;

export const dayHistory = () => recorder.days;
export const unusualNow = () => findUnusual(recorder.days);
export const partVerdicts = () => judgeGaps(recorder);
const tripStats = (trip: Trip): Stats | undefined => recorder.trips[trip.t];

const parseRows = (text: string): Row[] =>
  text.split('\n').flatMap((line) => {
    try {
      const row = JSON.parse(line);
      return [{ t: row.t, v: row.v ?? decodeRaw(row.d) }];
    } catch {
      return []; // обірваний рядок: телефон міг вимкнутись під час запису
    }
  });

function record(rows: Row[]): void {
  if (rows.length) {
    const refuelBefore = recorder.refuel?.t;
    recorder = feed(recorder, rows, app.trips, cfg.tank);
    store.set('rec', recorder);
    if (recorder.refuel && recorder.refuel.t !== refuelBefore) store.set('fa', recorder.refuel);
  }
  // і без нових записів: питання мало лишитись без відповіді, а гараж з'явитись пізніше
  useOdometer();
  drawRefuelHint();
  drawFilterTrends();
}

/** Дні з логу Car Scanner: їх немає у фоновому журналі, тому на інший телефон передаємо окремо. */
export const importedDays = (): Recorder['days'] => store.get('hist', {});

export function importDays(days: Recorder['days']): void {
  store.set('hist', { ...importedDays(), ...days });
  addHistory(days);
}

/** Дні з резервної копії, логу Car Scanner або іншого телефона. */
export function addHistory(days: Recorder['days']): void {
  recorder = mergeDays(recorder, days);
  store.set('rec', recorder);
  drawFilterTrends();
}

const TRENDS: [id: string, name: string][] = [
  ['avg', 'Між випалами'],
  ['rgT', 'Тривалість випалу'],
  ['rgA', 'Температура випалу'],
];
const month = (day: string) => `${day.slice(5, 7)}.${day.slice(0, 4)}`;

/** Як фільтр старіє: найстаріше й найновіше відоме значення поруч. */
function drawFilterTrends(): void {
  const rows = TRENDS.flatMap(([id, name]) => {
    const trend = trendOf(recorder.days, id);
    const s = sensorById(id);
    if (!trend || !s) return [];
    const { from, to } = trend;
    return `<button class="li" data-s="${id}"><span>${name}<small>${month(from.day)} → ${month(to.day)}</small></span><span class="num nw" style="flex:none">${formatValue(s, from.v)} → ${formatValue(s, to.v)}<i>${escapeHtml(s.u)}</i></span></button>`;
  });
  $('dpfH').hidden = !rows.length;
  patchHtml($('dpfT'), rows.join(''));
}

/** Забирає все нове з фонового журналу Android. */
export function readRows(): void {
  if (!native?.bgLog) return;
  record(parseRows(native.bgSince ? native.bgSince(String(recorder.rowT)) : native.bgLog()));
}

/** Той самий журнал, переданий на інший телефон стисненим. */
export async function receiveRows(packed: string): Promise<void> {
  if (native) return; // власний журнал повніший
  const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  record(parseRows(await new Response(stream).text()));
}

/** Поки адаптер тримає відкрита програма, фонова служба мовчить, тож пишемо самі. */
export function recordLive(): void {
  if (app.mode !== 'on' || Date.now() - liveAt < LIVE_EVERY || !((value('rpm') ?? 0) > 300)) return;
  const live = liveSnapshot();
  if (!live) return;
  liveAt = Date.now();
  if (native?.row) {
    native.row(JSON.stringify(live));
    readRows();
  } else {
    record([live as Row]);
  }
}

/** Без журналу (стара версія застосунку) заправку видно лише за останнім рівнем. */
export function checkFuel(): void {
  if (!recorder.rowT) detectRefuel();
}

function useOdometer(): void {
  const { odometer } = recorder;
  const { car } = app.garage;
  if (!odometer || isViewer || !hasGarage()) return;
  const verdict = judgeOdometer(odometer.km, toNumber(car.mileage), !!store.get('odoOk', 0));
  if (verdict === 'use') {
    store.set('odoOk', 1);
    const isNew = odometer.t > (car.odoT ?? 0) && Math.abs(odometer.km - (toNumber(car.mileage) ?? 0)) >= 1;
    if (isNew) setOdometer(odometer.km, odometer.t);
  }
  drawOdometerQuestion(verdict === 'ask' && store.get('odoNo', 0) === 0);
  updateOdometer();
}

function setOdometer(km: number, t: number): void {
  updateGarage((g) => {
    g.car = { ...g.car, mileage: Math.round(km), odoT: t, mileageDate: isoDate(new Date(t)), auto: 1 };
  });
}

function drawOdometerQuestion(show: boolean): void {
  const km = recorder.odometer?.km ?? 0;
  patchHtml(
    $('odoQ'),
    show
      ? `<div class="panel"><p style="margin-top:0"><b>На панелі авто зараз ${thousands(Math.round(km))} км?</b><br><span class="mut sm">Таке число віддає блок двигуна. Якщо збігається, пробіг далі братиметься прямо з машини.</span></p><div class="btns"><button class="btn pri" id="odY">Так</button><button class="btn" id="odN">Ні</button></div></div>`
      : '',
  );
  if (!show) return;
  $('odY').onclick = () => {
    store.set('odoOk', 1);
    setOdometer(km, recorder.odometer!.t);
    drawOdometerQuestion(false);
  };
  $('odN').onclick = () => {
    store.set('odoNo', 1);
    drawOdometerQuestion(false);
  };
}

/** «Записано: …» для налаштувань. */
export function recordedSummary(): string {
  const days = Object.values(recorder.days);
  if (!days.length) return 'Історії показників ще немає: вона почнеться з першої поїздки.';
  const sensors = new Set(days.flatMap((d) => Object.keys(d))).size;
  return `Історія показників: днів ${days.length}, датчиків ${sensors}.`;
}

/** Усе, що записано за одну поїздку. */
export function openTrip(start: number): void {
  const trip = app.trips.find((t) => t.t === start);
  if (!trip) return;
  const stats = tripStats(trip);
  const fact = (name: string, text: string) =>
    `<div class="tile"><small><span>${name}</span></small><span class="num">${text}</span></div>`;
  const known = trip.fu && trip.km > 0.5;
  const soot = stats?.soot;
  const rows = SENSORS.filter((s) => stats?.[s.id]).map((s) => {
    const [min, mean, max] = stats![s.id];
    const range = min === max ? formatValue(s, max) : `${formatValue(s, min)} – ${formatValue(s, max)}`;
    return `<div class="li"><span>${escapeHtml(s.n)}<small>у середньому ${formatValue(s, mean)}</small></span><span class="num nw" style="flex:none">${range}<i>${escapeHtml(s.u)}</i></span></div>`;
  });
  openSheet(`<div class="row"><h1>${dateTime(trip.t)}</h1><button class="btn" data-x>Закрити</button></div>
    <div class="tiles" style="margin-top:14px">
      ${fact('Відстань', `${trip.km.toFixed(1).replace('.', ',')}<i>км</i>`)}
      ${fact('Час', `${Math.round(trip.s / 60)}<i>хв</i>`)}
      ${known ? fact('Пальне', `≈ ${trip.l.toFixed(1).replace('.', ',')}<i>л</i>`) + fact('Витрата', `≈ ${((trip.l / trip.km) * 100).toFixed(1).replace('.', ',')}<i>л/100</i>`) : ''}
      ${soot ? fact('Сажа', `${Math.round(soot[4])} → ${Math.round(soot[5])}<i>%</i>`) : ''}
      ${fact('Максимум', `${Math.round(trip.max)}<i>км/год</i>`)}
    </div>
    ${rows.length ? `<h2>Усі датчики</h2><div class="grp">${rows.join('')}</div>` : `<p class="mut">${icon('road')} Докладні показники пишуться для нових поїздок.</p>`}`);
}

/** Середнє за кожен день для графіка датчика. */
export function daySeries(id: string): { points: [number, number][]; note: string } {
  const sensor = sensorById(id);
  const days = Object.entries(recorder.days).filter(([, s]) => s[id]);
  if (!sensor || days.length < 2) return { points: [], note: '' };
  const lowest = Math.min(...days.map(([, s]) => s[id][0]));
  const highest = Math.max(...days.map(([, s]) => s[id][2]));
  return {
    points: days.map(([day, s]) => [+new Date(day + 'T12:00'), s[id][1]]),
    note: `Середнє за день. Найменше ${formatValue(sensor, lowest)}, найбільше ${formatValue(sensor, highest)} ${escapeHtml(sensor.u)}`,
  };
}

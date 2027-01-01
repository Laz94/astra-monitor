import { $, shareFile, toast } from '../app/dom';
import { native } from '../app/platform';
import { render } from '../app/render';
import { app, cfg, putValue, store } from '../app/state';
import { describeDtc } from '../core/dtc';
import { dateTime, escapeHtml } from '../core/format';
import { mergeByTime } from '../core/merge';
import { SENSORS, decodeRaw } from '../core/sensors';
import { faultCard, mergeFaultHistory } from './faults';
import { addHistory, readRows, receiveRows, recordedSummary } from './recorder';
import { drawTrips } from './trips';
import { absorbGarage } from '../garage/model';
import { updateOdometer } from '../garage/stats';
import { drawStatus } from '../obd/status';
import { drawSync } from '../sync/sync';

export function absorb(b: any, k = 1) {
  if (b.z) {
    return void receiveRows(b.z);
  }
  if (b.g) {
    absorbGarage(b.g, b.by);
    return drawSync();
  }
  if (b.h) {
    addHistory(b.h.days ?? {});
    return mergeFaultHistory(b.h.faults ?? []);
  }
  const cut = Math.max(b.cut || 0, store.get('cut', 0));
  store.set('cut', cut);
  app.burns = mergeByTime(app.burns, b.regs, cut, 60).reverse();
  store.set('regs', app.burns);
  app.sootHistory = mergeByTime(
    app.sootHistory,
    (b.snaps || []).map((s) =>
      k === 1
        ? s
        : {
            t: s.t,
            v: Math.round(s.v * k),
          },
    ),
    cut,
    300,
  );
  store.set('snaps', app.sootHistory);
  app.trips = mergeByTime(app.trips, b.trips, cut, 100).reverse();
  store.set('trips', app.trips);
  const D = store.get('dtc', null);
  if (b.dtc && b.dtc.t > cut && (!D || b.dtc.t > D.t)) {
    const t = b.dtc.t;
    mergeFaultHistory(b.dtc.c.map((e) => ({ c: e.c, m: 'Двигун', from: t, to: t })));
    store.set('dtc', {
      t: b.dtc.t,
      c: b.dtc.c.map((e) => ({
        c: e.c,
        k: e.k || '',
        d: String(describeDtc(e.c)[0] || '').replace(/<[^>]*>/g, ''),
      })),
    });
  }
  const F = store.get('full', null);
  if (b.last && b.last.t > cut && (!F || b.last.t > F.t)) {
    store.set('full', b.last);
  }
  showKnown();
  updateOdometer();
}

export function showKnown() {
  const L = store.get('full', null);
  const D = store.get('dtc', null);
  if (L) {
    const v = L.v || decodeRaw(L.d || {});
    const o: Record<string, number> = { t: L.t };
    const P = store.get('last', null);
    ['soot', 'dist', 'avg', 'volt', 'cool', 'rpm', 'amb', 'fuel'].forEach((i) => {
      if (v[i] != null) {
        o[i] = +(+v[i]).toFixed(2);
      }
    });
    if (!P || L.t > P.t) {
      store.set('last', o);
    }
    if (app.mode !== 'on' && L.t > app.backgroundAt && !app.connecting) {
      app.backgroundAt = L.t;
      app.values = {};
      if (app.mode === 'demo') {
        app.history = {};
      }
      for (const i in v) {
        putValue(i, v[i], L.t);
      }
      app.hasBackground = 1;
      app.mode = 'off';
    }
  }
  if (D && app.mode !== 'on' && D.t > app.faultsShownAt) {
    app.faultsShownAt = D.t;
    app.faults = null;
    $('errs').innerHTML = D.c.map(faultCard).join('');
    $('eT').textContent = D.c.length ? 'Знайдено помилок: ' + D.c.length : 'Помилок немає';
    $('eS').textContent = 'Перевірено ' + dateTime(D.t) + '.';
    $('eR').style.setProperty('--c', D.c.length ? 'var(--warn)' : 'var(--ok)');
  }
  app.burnsKey = '';
  if (!app.connecting) {
    drawStatus();
  }
  drawTrips();
  render(true);
}

export function readBackground() {
  if (!native || !native.bg) {
    return;
  }
  let b;
  try {
    b = JSON.parse(native.bg());
  } catch {
    return;
  }
  const od = native.getDist();
  if (app.mode !== 'on' && od !== '' && b.last) {
    app.lastDistance = null;
    store.set('lastDist', +od);
  }
  absorb(b, cfg.scale);
  readRows();
  const L = b.last;
  app.backgroundNote = L
    ? `Останній запис у фоні: ${dateTime(L.t)}. Поїздок: ${(b.trips || []).length}, помилки: ${b.dtc ? b.dtc.c.length || 'немає' : 'ще не перевірялись'}.`
    : "Фонових записів ще немає. Вони з'являться після першої поїздки.";
  drawNative();
}

export function exportBackground() {
  const R = native
    .bgLog()
    .split('\n')
    .map((l) => {
      try {
        const x = JSON.parse(l);
        return {
          t: x.t,
          v: x.v ?? decodeRaw(x.d),
        };
      } catch {}
    })
    .filter(Boolean);
  if (!R.length) {
    return toast('Фонових записів ще немає');
  }
  const C = SENSORS.filter((s) => R.some((x) => x.v[s.id] != null));
  const q = (x) => (/[;"\n]/.test(x) ? '"' + String(x).replace(/"/g, '""') + '"' : x);
  shareFile(
    'astra-fon-' + new Date().toISOString().slice(0, 10) + '.csv',
    '﻿' +
      [
        ['Час', ...C.map((s) => s.n + (s.u ? ' (' + s.u + ')' : ''))],
        ...R.map((x) => [
          new Date(x.t).toLocaleString('uk-UA'),
          ...C.map((s) => (x.v[s.id] == null ? '' : String(+x.v[s.id].toFixed(3)).replace('.', ','))),
        ]),
      ]
        .map((l) => l.map(q).join(';'))
        .join('\n'),
  );
}

export function drawNative() {
  if (!native) {
    $('nat').innerHTML = /Android/.test(navigator.userAgent)
      ? '<p class="mut sm">Зараз це працює, лише поки програма відкрита на екрані. Для роботи у фоні й сповіщень про регенерацію потрібен Android-застосунок.</p><a class="btn w" style="color:#fff" href="https://github.com/Laz94/astra-monitor/raw/apk/astra-monitor.apk">Завантажити застосунок (APK)</a>'
      : '<p class="mut sm">Працює, поки програма відкрита.</p>';
    return;
  }
  const L = JSON.parse(native.log());
  $('nat').innerHTML =
    `<p class="mut sm">${cfg.auto ? 'Застосунок сам знаходить авто у фоні, записує всі датчики й поїздки та попереджає про регенерацію, перегрів, зарядку і помилки.' : 'Фонова робота й сповіщення вимкнені.'}</p>${native.bg ? `<p class="sm">${app.backgroundNote}</p><p class="sm">${recordedSummary()}</p><button class="btn w" id="nC">Забрати фоновий журнал (CSV)</button>` : '<p class="warn sm">Ця версія ще не записує дані у фоні. Онови застосунок.</p><a class="btn pri w" style="color:#fff" href="https://github.com/Laz94/astra-monitor/raw/apk/astra-monitor.apk">Завантажити оновлення (APK)</a>'}${native.free() ? '<p class="ok sm">Робота у фоні дозволена.</p>' : '<button class="btn pri w" id="nF">Дозволити роботу у фоні</button>'}<div class="btns"><button class="btn" id="nT">Тест сповіщення</button><button class="btn" id="nS">Дозволи телефона</button></div><p class="mut sm">На Xiaomi обов'язково: «Дозволи телефона» → увімкни «Автозапуск», а контроль батареї постав «Без обмежень».</p>${
      L.length
        ? '<h2 style="font-size:17px">Останні події</h2>' +
          L.slice(0, 10)
            .map(
              (x) => `<div class="li"><span>${escapeHtml(x.m)}<small>${dateTime(x.t)}</small></span></div>`,
            )
            .join('')
        : ''
    }`;
  if ($('nC')) {
    $('nC').onclick = exportBackground;
  }
  if ($('nF')) {
    $('nF').onclick = () => native.battery();
  }
  $('nT').onclick = () => native.test();
  $('nS').onclick = () => native.settings();
}

/** Команду й результат читаємо підряд, інакше їх не можна порівнювати. */
const PAIRS = ['0104', '010B', '22328A', '012C', '221152'];

/** Усі відомі коди, перевірені першими. Код, на який блок мовчить, служба сама відкладає. */
export const fullPlan = (): string[] =>
  [...new Set([...PAIRS, ...store.get('plan', []), ...SENSORS.flatMap((s) => s.c)])].filter(
    (c) => c !== 'ATRV',
  );

export function initBackground() {
  if (native && native.plan) {
    native.plan(JSON.stringify(fullPlan()));
  }
  drawNative();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      drawNative();
    }
  });
}

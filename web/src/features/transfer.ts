import { $, closeSheet, openSheet, toast } from '../app/dom';
import { isViewer, native } from '../app/platform';
import { render } from '../app/render';
import { app, lastSummary, store } from '../app/state';
import { dateTime, escapeHtml, fromBase64, toBase64 } from '../core/format';
import { drawTrips } from './trips';
import { publishState } from '../sync/sync';

export function makeTransferCode() {
  const l = (app.mode === 'on' && lastSummary()) || store.get('last', null);
  return (
    'ASTRA1:' +
    toBase64(
      JSON.stringify({
        v: 1,
        t: Date.now(),
        last: l,
        dtc: store.get('dtc', null),
        regs: app.burns,
        snaps: app.sootHistory,
        trips: app.trips,
      }),
    )
  );
}

export function initTransfer() {
  $('xfer').onclick = () => {
    const code = makeTransferCode();
    const L = store.get('last', null);
    const D = store.get('dtc', null);
    openSheet(
      `<div class="row"><h1>Перенести дані</h1><button class="btn" data-x>Закрити</button></div><p class="mut sm">У коді: останні показники${L ? ' (' + dateTime(L.t) + ')' : ' (ще немає — підключись до авто хоч раз)'}, помилки${D ? ' (' + dateTime(D.t) + ')' : ' (ще не зчитувались)'}, регенерацій ${app.burns.length}, точок сажі ${app.sootHistory.length}, поїздок ${app.trips.length}.</p><button class="btn pri w" id="xC">Скопіювати код</button><textarea id="xT" rows="3" readonly style="margin-top:10px;font-size:12px">${escapeHtml(code)}</textarea><p class="mut sm">Код не зашифрований: надсилай його лише тому, кому довіряєш.</p><h2>Вставити з іншого телефона</h2><textarea id="xI" rows="3" placeholder="ASTRA1:…"></textarea><button class="btn w" id="xL">Імпортувати</button>`,
    );
    $('xC').onclick = () => {
      let ok = 0;
      try {
        if (native && native.copy) {
          native.copy(code);
          ok = 1;
        }
      } catch {}
      if (!ok) {
        try {
          navigator.clipboard.writeText(code);
          ok = 1;
        } catch {}
      }
      if (!ok) {
        $('xT').select();
        document.execCommand('copy');
      }
      toast('Скопійовано');
    };
    $('xL').onclick = () => {
      const m = ($('xI').value || '').match(/ASTRA1:([A-Za-z0-9+/=]+)/);
      let d;
      try {
        d = m && JSON.parse(fromBase64(m[1]));
      } catch {}
      if (!d) {
        return toast('Код не розпізнано. Скопіюй ще раз');
      }
      const mg = (a, b) => {
        const x = new Map();
        [...a, ...(b || [])].forEach((o) => o && o.t && x.set(o.t, o));
        return [...x.values()];
      };
      app.burns = mg(app.burns, d.regs)
        .sort((a, b) => b.t - a.t)
        .slice(0, 60);
      store.set('regs', app.burns);
      app.sootHistory = mg(app.sootHistory, d.snaps)
        .sort((a, b) => a.t - b.t)
        .slice(-300);
      store.set('snaps', app.sootHistory);
      app.trips = mg(app.trips, d.trips)
        .sort((a, b) => b.t - a.t)
        .slice(0, 100);
      store.set('trips', app.trips);
      for (const k of ['last', 'dtc']) {
        const n = d[k];
        const o = store.get(k, null);
        if (n && n.t && (!o || n.t > o.t)) {
          store.set(k, n);
        }
      }
      toast('Дані перенесено');
      setTimeout(() => location.reload(), 800);
    };
  };
  $('wipe').onclick = () => {
    openSheet(
      `<h1>Очистити історію?</h1><p>Зникнуть регенерації, графік сажі й поїздки ${isViewer ? 'на цьому телефоні' : 'на всіх телефонах з обміном'}. Повернути їх не можна.</p><div class="btns"><button class="btn" data-x>Скасувати</button><button class="btn dan" id="wY">Очистити</button></div>`,
    );
    $('wY').onclick = () => {
      app.burns = [];
      app.sootHistory = [];
      app.trips = [];
      if (native && native.bgClear) {
        native.bgClear();
      }
      store.set('cut', Date.now());
      store.set('full', null);
      app.backgroundAt = 0;
      for (const k of ['regs', 'snaps', 'trips', 'lastDist']) {
        store.set(k, k === 'lastDist' ? null : []);
      }
      app.lastDistance = null;
      closeSheet();
      drawTrips();
      render(true);
      publishState(true);
      toast('Очищено');
    };
  };
}

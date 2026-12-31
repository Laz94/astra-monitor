import { $, closeSheet, copyText, openSheet, toast } from '../app/dom';
import { render } from '../app/render';
import { customSensors, app, formatValue, store, value } from '../app/state';
import { dateTime, escapeHtml } from '../core/format';
import { calc } from '../core/formula';
import { SENSORS, makeCustomSensor, sensorById } from '../core/sensors';
import { askPid } from '../obd/protocol';
import { exclusive, sendCommand } from '../obd/transport';

/* ---- адаптер, свої датчики, термінал ---- */
export function drawAdapter() {
  $('adp').innerHTML =
    app.mode === 'on'
      ? `${escapeHtml(app.adapter.name)}<br>${escapeHtml(app.adapter.ver || '')}<br>Протокол CAN, №${escapeHtml(app.adapter.proto)}. Датчиків доступно: ${Object.keys(app.chosenPids).length}.${app.adapter.vin ? '<br>VIN: ' + escapeHtml(app.adapter.vin) : ''}`
      : 'Не підключено.';
}

export const SCAN_BLOCKS = [32, 48, 50, 51, 35, 17, 21, 22, 28];

export const setScanText = (t) => {
  $('scT').hidden = !t;
  $('scT').textContent = t || '';
};

export function drawCustomSensors() {
  $('cust').innerHTML = customSensors.length
    ? customSensors
        .map(
          (o, i) =>
            `<div class="li"><span>${escapeHtml(o.n)}<small>${escapeHtml(o.code)}, ${escapeHtml(o.f)}</small></span><button class="btn" data-del="${i}">Прибрати</button></div>`,
        )
        .join('')
    : '<p class="mut" style="padding:8px 0">Якщо знайдеш новий код Opel, додай його тут.</p>';
}

export function initTools() {
  $('probe').onclick = async () => {
    if (app.mode !== 'on') {
      return toast('Спершу підключи адаптер');
    }
    $('prR').innerHTML = '<p>Перевіряю…</p>';
    const o = [];
    for (const s of SENSORS.filter((s) => s.g === 'DPF')) {
      for (const c of s.c) {
        const b = await exclusive(() => askPid(c)).catch(() => null);
        o.push([
          s.n,
          c,
          b
            ? b
                .map((x) => x.toString(16).padStart(2, '0'))
                .join(' ')
                .toUpperCase()
            : '',
          b ? formatValue(s, s.f(b, c)) + ' ' + s.u : 'немає',
        ]);
      }
    }
    $('prR').innerHTML =
      o
        .map(
          (x) =>
            `<div class="li"><span>${x[0]}<small>${x[1]}${x[2] ? ', байти ' + x[2] : ''}</small></span><b class="${x[2] ? 'ok' : 'mut'}">${escapeHtml(x[3])}</b></div>`,
        )
        .join('') + '<button class="btn w" id="prC">Скопіювати результат</button>';
    $('prC').onclick = () => copyText(o.map((x) => x.join(' | ')).join('\n'));
  };
  $('cmdB').onclick = async () => {
    const c = $('cmd').value.toUpperCase().replace(/\s/g, '');
    if (!/^(AT(I|RV|DP|DPN|@1)|0[12][0-9A-F]{2,4}|0[37A]|0[69][0-9A-F]{2}|22[0-9A-F]{4})$/.test(c)) {
      return toast('Дозволені лише команди читання');
    }
    if (app.mode !== 'on') {
      return toast('Спершу підключи адаптер');
    }
    try {
      $('out').textContent =
        c + '\n' + (await exclusive(() => sendCommand(c, 6000))).replace(/\r/g, '\n').trim();
    } catch (e) {
      $('out').textContent = e.message;
    }
  };
  if (app.scanResult) {
    setScanText('Минулого разу знайдено кодів: ' + app.scanResult.r.length + '.');
  }
  $('scB').onclick = async () => {
    if (app.scanning) {
      app.scanning = 0;
      return;
    }
    if (app.mode !== 'on') {
      return toast('Спершу підключи адаптер');
    }
    if (value('speed') > 0) {
      return toast('Спершу зупинись');
    }
    app.scanning = 1;
    app.pollPaused = 1;
    $('scB').textContent = 'Зупинити';
    const R = [];
    const t0 = Date.now();
    const all = SCAN_BLOCKS.length * 256;
    let i = 0;
    let err = 0;
    for (const h of SCAN_BLOCKS) {
      for (let l = 0; l < 256 && app.scanning && app.link && err < 8; l++) {
        const c = '22' + (h * 256 + l).toString(16).toUpperCase().padStart(4, '0');
        try {
          const b = await exclusive(() => askPid(c));
          if (b) {
            R.push([
              c,
              b
                .map((x) => x.toString(16).padStart(2, '0'))
                .join('')
                .toUpperCase(),
            ]);
          }
          err = 0;
        } catch {
          err++;
        }
        if (++i % 16 === 0) {
          setScanText(
            `Перевірено ${Math.round((i / all) * 100)}%, знайдено ${R.length}. Лишилось близько ${Math.max(1, Math.round((((Date.now() - t0) / i) * (all - i)) / 60000))} хв.`,
          );
        }
      }
    }
    app.pollPaused = 0;
    app.scanning = 0;
    $('scB').textContent = 'Почати пошук';
    app.scanResult = {
      t: Date.now(),
      r: R,
      v: SENSORS.filter((s) => app.values[s.id]).map(
        (s) => s.n + ': ' + formatValue(s, value(s.id)) + ' ' + s.u,
      ),
    };
    store.set('found', app.scanResult);
    setScanText(i < all ? `Зупинено. Знайдено ${R.length}.` : `Готово. Знайдено кодів: ${R.length}.`);
  };
  $('scC').onclick = () =>
    app.scanResult?.r.length
      ? copyText(
          'Astra Монітор, знайдені коди, ' +
            dateTime(app.scanResult.t) +
            '\n' +
            app.scanResult.r.map((x) => x.join(' ')).join('\n') +
            '\n\nПоказники тоді:\n' +
            app.scanResult.v.join('\n'),
        )
      : toast('Спершу запусти пошук');
  $('cust').onclick = (e) => {
    const i = e.target.dataset.del;
    if (i == null) {
      return;
    }
    const id = 'c_' + customSensors[i].code;
    customSensors.splice(i, 1);
    SENSORS.splice(
      SENSORS.findIndex((s) => s.id === id),
      1,
    );
    delete app.chosenPids[id];
    delete app.values[id];
    store.set('custom', customSensors);
    drawCustomSensors();
    render(true);
  };
  $('addP').onclick = () => {
    openSheet(
      `<h1>Новий датчик</h1><label>Назва<input id="pN" placeholder="Температура коробки"></label><label>Код (01XX або 22XXXX)<input id="pC" autocapitalize="characters" placeholder="22280D"></label><label>Формула, байти A, B, C, D<input id="pF" autocapitalize="characters" placeholder="A-40"></label><div class="btns"><label>Одиниця<input id="pU" placeholder="°C"></label><label>Максимум шкали<input id="pH" inputmode="numeric" placeholder="150"></label></div><div class="btns"><button class="btn" data-x>Скасувати</button><button class="btn pri" id="pS">Додати</button></div>`,
    );
    $('pS').onclick = async () => {
      const o = {
        n: $('pN').value.trim(),
        code: $('pC').value.toUpperCase().replace(/\s/g, ''),
        f: $('pF').value.trim(),
        u: $('pU').value.trim(),
        hi: $('pH').value,
      };
      if (!o.n) {
        return toast('Впиши назву');
      }
      if (!/^(01[0-9A-F]{2}|22[0-9A-F]{4})$/.test(o.code)) {
        return toast('Код має бути 01XX або 22XXXX');
      }
      try {
        if (!isFinite(calc(o.f, [1, 2, 3, 4, 5, 6, 7, 8]))) {
          throw 0;
        }
      } catch {
        return toast('Перевір формулу');
      }
      if (sensorById('c_' + o.code)) {
        return toast('Такий код уже є');
      }
      customSensors.push(o);
      store.set('custom', customSensors);
      const s = makeCustomSensor(o);
      SENSORS.push(s);
      closeSheet();
      drawCustomSensors();
      if (app.mode === 'on') {
        const b = await exclusive(() => askPid(o.code)).catch(() => null);
        if (b) {
          app.chosenPids[s.id] = o.code;
        }
        toast(b ? 'Додано, авто відповідає' : 'Додано, але авто на цей код не відповіло');
      } else {
        toast('Додано');
      }
      render(true);
    };
  };
}

import { daySeries } from '../features/recorder';
import { drawTimeChart } from './chart';
import { DEMO_BURNS, DEMO_SOOT } from './demo';
import { $, openSheet, patchHtml, setText, statusColor } from './dom';
import { SENSOR_ICON, icon } from './icons';
import { isViewer } from './platform';
import { navigate } from './router';
import { app, assess, cfg, formatValue, hasSensor, saveCfg, storedFaultCount, value } from './state';
import { escapeHtml } from '../core/format';
import { GROUP_ICON, SENSORS, sensorById } from '../core/sensors';
import { drawLogger } from '../features/logger';
import { tripFields } from '../features/trips';

export const sparkline = (id, c) => {
  const h = (app.history[id] || []).slice(-70);
  if (h.length < 3) {
    return '';
  }
  const v = h.map((x) => x[1]);
  const a = Math.min(...v);
  const b = Math.max(...v);
  if (b - a < (sensorById(id).hi - sensorById(id).lo) * 0.02) {
    return '';
  }
  const P = v
    .map((y, i) => ((i / (v.length - 1)) * 100).toFixed(1) + ' ' + (40 - ((y - a) / (b - a)) * 32).toFixed(1))
    .join('L');
  return `<svg class="sp" viewBox="0 0 100 46" preserveAspectRatio="none" aria-hidden="true"><path d="M${P}L100 46L0 46Z" fill="${c}" opacity=".16"></path><path d="M${P}" fill="none" stroke="${c}" stroke-width="1.6" vector-effect="non-scaling-stroke" opacity=".75"></path></svg>`;
};

export const sensorTile = (s) => {
  const v = value(s.id);
  const [c] = assess(s);
  return `<button class="tile" data-s="${s.id}">${sparkline(s.id, statusColor(c === 'ok' ? '' : c))}<small>${icon(SENSOR_ICON[s.id] || GROUP_ICON[s.g])}<span>${escapeHtml(s.n)}</span></small><span class="num ${c === 'ok' ? '' : c}">${formatValue(s, v)}<i>${escapeHtml(s.u)}</i></span></button>`;
};

export const sensorRow = (s) => {
  const [c, t] = assess(s);
  return `<button class="li" data-s="${s.id}"><span class="ic">${icon(SENSOR_ICON[s.id] || GROUP_ICON[s.g])}</span><span>${escapeHtml(s.n)}${t ? `<small class="${c === 'ok' ? '' : c}">${t}</small>` : ''}</span><span class="num">${formatValue(s, value(s.id))}<i>${escapeHtml(s.u)}</i></span></button>`;
};

export function openSensor(id: string) {
  const s = sensorById(id);
  if (!s) {
    return;
  }
  openSheet(
    `<div class="row"><h1>${escapeHtml(s.n)}</h1><button class="btn" data-x>Закрити</button></div><p class="num" id="xV" style="font-size:60px;font-weight:800;margin:12px 0 2px"></p><p id="xJ"></p><div id="xC" class="chart" style="margin:14px 0 6px"></div><p class="mut sm" id="xM"></p><div id="xH" hidden><h2>За дні</h2><div id="xD" class="chart"></div><p class="mut sm" id="xN"></p></div><p>${escapeHtml(s.info)}</p>${app.chosenPids[id] ? `<p class="mut sm">Код ${app.chosenPids[id]}${/^(22|1A)/.test(app.chosenPids[id]) ? '. Неофіційний, зі списків власників Opel і GM: звір з OPL Monitor.' : ''}</p>` : ''}<button class="btn w" id="xF"></button>`,
  );
  app.openSensorId = id;
  const fb = () => ($('xF').textContent = cfg.fav.includes(id) ? 'Прибрати з обраного' : 'Додати в обране');
  fb();
  $('xF').onclick = () => {
    cfg.fav = cfg.fav.includes(id) ? cfg.fav.filter((x) => x !== id) : [...cfg.fav, id];
    saveCfg();
    fb();
    render(true);
  };
  drawSensor();
  const days = daySeries(id);
  $('xH').hidden = !days.points.length;
  if (days.points.length) {
    drawTimeChart($('xD'), days.points, { height: 150, unit: s.u });
    $('xN').innerHTML = days.note;
  }
}

export function drawSensor() {
  const s = sensorById(app.openSensorId);
  if (!s) {
    return;
  }
  const [c, t] = assess(s);
  const h = (app.history[app.openSensorId] || []).slice(-500);
  $('xV').innerHTML =
    `${formatValue(s, value(app.openSensorId))} <span class="mut" style="font-size:24px;font-weight:500">${escapeHtml(s.u)}</span>`;
  $('xJ').className = c;
  $('xJ').textContent =
    t || (value(app.openSensorId) == null && app.mode !== 'demo' ? 'Авто не віддає це значення' : '');
  drawTimeChart($('xC'), h, { height: 170, unit: s.u });
  if (h.length) {
    const v = h.map((x) => x[1]);
    $('xM').textContent =
      `За цей час: мінімум ${formatValue(s, Math.min(...v))}, максимум ${formatValue(s, Math.max(...v))}${app.openSensorId === 'rate' && app.rateEstimated ? '. Значення розрахункове' : ''}`;
  }
}

export const gaugePoint = (v, r) => {
  const a = ((135 + v * 270) * Math.PI) / 180;
  return [150 + r * Math.cos(a), 150 + r * Math.sin(a)];
};

export const gaugeArc = (v, r) => {
  const [a, b] = gaugePoint(0, r);
  const [c, d] = gaugePoint(v, r);
  return `M${a.toFixed(1)} ${b.toFixed(1)}A${r} ${r} 0 ${v > 0.667 ? 1 : 0} 1 ${c.toFixed(1)} ${d.toFixed(1)}`;
};

export function drawGauge(v, c) {
  const p = Math.max(0.001, Math.min(1, (v || 0) / 100));
  const [x, y] = gaugePoint(p, 118);
  let t = '';
  for (let i = 0; i <= 40; i++) {
    const q = i / 40;
    const [a, b] = gaugePoint(q, i % 10 ? 96 : 92);
    const [d, e] = gaugePoint(q, 101);
    t += `<path d="M${a.toFixed(1)} ${b.toFixed(1)}L${d.toFixed(1)} ${e.toFixed(1)}" stroke="${q <= p && v != null ? c : '#ffffff'}" opacity="${q <= p && v != null ? 0.9 : 0.16}" stroke-width="${i % 10 ? 1.5 : 2.5}"></path>`;
  }
  patchHtml($('gg'), '');
  $('gg')._h = '';
  $('gg').innerHTML =
    `<defs><linearGradient id="gr" x1="0" y1="1" x2="1" y2="0"><stop stop-color="${c}" stop-opacity=".45"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><path d="${gaugeArc(1, 118)}" fill="none" stroke="#ffffff" stroke-opacity=".08" stroke-width="16" stroke-linecap="round"/><path d="${gaugeArc(0.999, 118)}" fill="none" stroke="#ff5f57" stroke-opacity=".0"/>${t}${v == null ? '' : `<path d="${gaugeArc(p, 118)}" fill="none" stroke="${c}" stroke-opacity=".16" stroke-width="30" stroke-linecap="round"/><path d="${gaugeArc(p, 118)}" fill="none" stroke="url(#gr)" stroke-width="16" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="4.500" fill="#fff"/>`}`;
}

export function render(force?: boolean) {
  if (app.tab === 'car') {
    const is = SENSORS.map((s) => [s, ...assess(s)] as const)
      .filter((x) => x[1] === 'bad' || x[1] === 'warn')
      .sort((a, b) => (a[1] === 'bad' ? 0 : 1) - (b[1] === 'bad' ? 0 : 1));
    const any = Object.keys(app.values).length;
    const E = storedFaultCount();
    const due = app.overdue.length;
    const okN = ['cool', 'volt', 'soot']
      .filter((k) => value(k) != null)
      .map(
        (k) =>
          ({
            cool: 'температура',
            volt: 'акумулятор',
            soot: 'фільтр DPF',
          })[k],
      );
    const clean = !is.length && !E;
    setText(
      'vT',
      !any
        ? 'Чекаю на дані'
        : E
          ? 'Є помилки двигуна'
          : is.length
            ? is[0][2]
            : due
              ? 'Пора на ТО'
              : 'Авто в нормі',
    );
    $('vT').className = E ? 'bad' : is[0]?.[1] || (any && due ? 'warn' : '');
    app.verdictTarget = any && E ? 'err' : any && clean && due ? 'gar' : '';
    $('vS').classList.toggle('go', !!app.verdictTarget);
    $('hero').style.setProperty(
      '--g',
      is[0]?.[1] === 'bad' ? '#d8392f' : is[0]?.[1] === 'warn' ? '#b9801c' : '#2b74e0',
    );
    setText(
      'vS',
      !any
        ? isViewer
          ? "Дані з'являться, щойно Android побуває в машині."
          : 'Підключи адаптер або увімкни запалювання.'
        : E
          ? 'Кодів: ' + E + '. Натисни, щоб побачити пояснення.'
          : clean && due
            ? app.overdue
                .slice(0, 3)
                .map((x) => x.it.name)
                .join(', ') +
              (due > 3 ? ' і ще ' + (due - 3) : '') +
              '. Відкрити план'
            : is.length > 1
              ? 'Ще: ' +
                is
                  .slice(1)
                  .map((x) => x[0].n.toLowerCase() + ', ' + x[2].toLowerCase())
                  .join('; ') +
                '.'
              : is.length
                ? is[0][0].n + '. Натисни на показник, щоб прочитати пояснення.'
                : okN.length
                  ? 'Без зауважень: ' + okN.join(', ') + '.'
                  : '',
    );
    patchHtml(
      $('homeTiles'),
      cfg.fav
        .map(sensorById)
        .filter((s) => s && (app.mode === 'demo' || value(s.id) != null))
        .map(sensorTile)
        .join(''),
    );
  }
  if (app.tab === 'dpf') {
    const s = sensorById('soot');
    const v = value('soot');
    const [c, t] = assess(s);
    const a =
      value('avg') ||
      (app.burns.length > 1
        ? app.burns.slice(0, 5).reduce((q, x) => q + x.km, 0) / Math.min(5, app.burns.length)
        : 0);
    const d = value('dist');
    const cc = statusColor(c === 'ok' ? '' : c);
    const gk = Math.round(v ?? -1) + cc;
    if (gk !== app.gaugeKey) {
      app.gaugeKey = gk;
      drawGauge(v, cc);
    }
    patchHtml($('dSoot'), v == null ? '—' : formatValue(s, v) + '<i>%</i>');
    setText('dJ', t);
    $('dJ').className = 'sm ' + c;
    $('nxt').hidden = d == null;
    setText('nK', d == null ? '' : Math.round(d) + ' км');
    setText('nA', a > 0 ? Math.round(a) + ' км' : '');
    $('nA').parentElement.hidden = !(a > 0);
    $('nB').style.width = Math.min(100, a > 0 && d != null ? (d / a) * 100 : 0) + '%';
    let m =
      v == null
        ? app.mode === 'on'
          ? 'Авто не віддало сажу. Запусти перевірку кодів у «Ще».'
          : 'Немає даних.'
        : value('regen') === 1
          ? 'Йде регенерація. Не глуши двигун.'
          : '';
    if (a > 50 && d != null && v != null && value('regen') !== 1) {
      m +=
        a > d
          ? `До наступного випалу орієнтовно ${Math.round((a - d) / 10) * 10} км.`
          : 'Випал може початись будь-коли.';
    }
    setText('dTxt', m);
    patchHtml(
      $('dList'),
      SENSORS.filter(
        (s) =>
          s.g === 'DPF' &&
          (app.mode === 'demo' || value(s.id) != null) &&
          !['soot', 'dist', 'avg'].includes(s.id),
      )
        .map(sensorRow)
        .join(''),
    );
    const R = app.mode === 'demo' && !app.burns.length ? DEMO_BURNS : app.burns;
    const Q = app.mode === 'demo' && !app.sootHistory.length ? DEMO_SOOT : app.sootHistory;
    const k = app.mode + R.length + Q.length;
    if (force || k !== app.burnsKey) {
      app.burnsKey = k;
      const mx = Math.max(1, ...R.map((r) => r.km));
      $('regs').className = R.length ? 'b' : '';
      $('regs').innerHTML = R.length
        ? R.slice(0, 6)
            .reverse()
            .map(
              (r) =>
                `<div><b>${r.km}</b><i style="height:${Math.max(6, (r.km / mx) * 92)}px"></i>${new Date(
                  r.t,
                ).toLocaleDateString('uk-UA', {
                  day: 'numeric',
                  month: 'numeric',
                })}</div>`,
            )
            .join('')
        : '';
      $('regN').textContent =
        app.mode === 'demo'
          ? "Кілометри між випалами. Це приклад, твої записи з'являться після підключення."
          : R.length
            ? 'Кілометри між випалами.'
            : "Поки порожньо. Запис з'явиться, коли лічильник кілометрів обнулиться.";
      drawTimeChart(
        $('sootCh'),
        Q.map((q): [number, number] => [q.t, q.v]),
        { height: 170, min: 0, max: 100, unit: '%' },
      );
    }
  }
  if (app.tab === 'data') {
    document
      .querySelectorAll<HTMLElement>('#dSeg button')
      .forEach((b) => b.classList.toggle('on', b.dataset.m === app.dataView));
    $('q').hidden = app.dataView !== 'all';
    const q = $('q').value.toLowerCase();
    const fv = cfg.fav.map(sensorById).filter(Boolean);
    if (app.dataView === 'all') {
      const A = SENSORS.filter(hasSensor);
      const L = A.filter((s) => s.n.toLowerCase().includes(q));
      patchHtml(
        $('dBody'),
        (q
          ? ''
          : `<p class="mut sm">${app.mode === 'demo' ? 'Демо-дані. Після підключення тут буде все, що віддає авто.' : 'Датчиків від твого авто: ' + A.length + '.'}</p>`) +
          [...new Set(L.map((s) => s.g))]
            .map(
              (g) =>
                `<h2>${g}</h2><div class="grp">${L.filter((s) => s.g === g)
                  .map(sensorRow)
                  .join('')}</div>`,
            )
            .join('') +
          (L.length ? '' : '<p class="mut">Нічого не знайдено.</p>'),
      );
    } else if (app.dataView === 'fav') {
      patchHtml(
        $('dBody'),
        `<div class="tiles">${fv.map(sensorTile).join('')}</div><p class="mut">Щоб додати датчик, відкрий його і натисни «Додати в обране».</p>`,
      );
    } else {
      patchHtml(
        $('dBody'),
        fv
          .map(
            (s) =>
              `<button class="gr" data-s="${s.id}"><span class="row"><span>${escapeHtml(s.n)}</span><span class="num" id="gv_${s.id}" style="font-size:20px;font-weight:700"></span></span><div id="g_${s.id}" class="chart" style="margin-top:8px"></div></button>`,
          )
          .join('') || '<p class="mut">Додай датчики в обране.</p>',
      );
      fv.forEach((s) => {
        setText('gv_' + s.id, formatValue(s, value(s.id)) + ' ' + s.u);
        drawTimeChart($('g_' + s.id), (app.history[s.id] || []).slice(-400), { height: 96, compact: true });
      });
    }
  }
  if (app.tab === 'more') {
    document
      .querySelectorAll<HTMLElement>('#mSeg button')
      .forEach((b) => b.classList.toggle('on', b.dataset.k === app.moreView));
    for (const k of ['trip', 'tool', 'set']) {
      $('m-' + k).hidden = k !== app.moreView;
    }
    patchHtml(
      $('trip'),
      tripFields(app.trip)
        .map(
          (x) =>
            `<div class="tile"><small>${icon(
              {
                Відстань: 'road',
                Час: 'time',
                Середня: 'speed',
                Витрата: 'fuel',
              }[x[0]],
            )}<span>${x[0]}</span></small><span class="num">${x[1]}<i>${x[2]}</i></span></div>`,
        )
        .join(''),
    );
    drawLogger();
  }
  if (app.openSensorId && !$('sh').hidden) {
    drawSensor();
  }
}

export function initRender() {
  $('dSeg').onclick = (e) => {
    if (e.target.dataset.m) {
      app.dataView = e.target.dataset.m;
      render(true);
    }
  };
  $('q').oninput = () => render(true);
  $('vS').onclick = () => {
    if (app.verdictTarget === 'gar') {
      app.garageTab = 'plan';
    }
    if (app.verdictTarget) {
      navigate(app.verdictTarget);
    }
  };
}

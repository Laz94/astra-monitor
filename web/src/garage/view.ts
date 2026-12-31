import { $, patchHtml, statusColor } from '../app/dom';
import { icon } from '../app/icons';
import { app, store } from '../app/state';
import {
  MONTHS,
  MONTHS_SHORT,
  dateDots,
  daysBetween,
  escapeOrEmpty,
  isoDate,
  longDate,
  money,
  thousands,
  toNumber,
  today,
} from '../core/format';
import { drawTrips } from '../features/trips';
import { PLAN_ICONS, category, hasGarage } from './model';
import {
  allEvents,
  allStatuses,
  averageConsumption,
  fuelSegments,
  kmPerDay,
  mileagePoints,
  nextDocuments,
  oneDecimal,
  planItem,
  scheduleReminders,
  season,
  seasonKey,
  sumAmounts,
} from './stats';

/* вигляд */
export const STATUS_LABEL = {
  bad: 'Пора',
  warn: 'Скоро',
  ok: 'Норма',
  none: 'Немає даних',
};

export const statusClass = (l) => (l === 'none' || l === 'ok' ? 'mut' : l);

export const dueText = (r) =>
  r.lv === 'none'
    ? 'Додай запис, коли міняв'
    : r.lv === 'bad'
      ? [
          r.kl != null && r.kl < 0 ? thousands(-r.kl) + ' км понад норму' : '',
          r.dl != null && r.dl < 0 ? 'термін минув ' + dateDots(r.due) : '',
        ]
          .filter(Boolean)
          .join(', ') || 'час замінити'
      : [
          r.kl != null
            ? r.kl >= 0
              ? 'ще ' + thousands(r.kl) + ' км'
              : thousands(-r.kl) + ' км понад норму'
            : '',
          r.dl != null ? (r.dl >= 0 ? 'до ' + dateDots(r.due) : 'термін минув ' + dateDots(r.due)) : '',
        ]
          .filter(Boolean)
          .join(', ');

export const progressBar = (p, l) =>
  `<span class="bar" style="display:block;height:5px;margin-top:8px"><i style="width:${Math.min(100, p * 100).toFixed(0)}%;background:${statusColor(l === 'ok' ? '' : l)}"></i></span>`;

export const planRow = (r) =>
  `<button class="li" data-g="item" data-i="${escapeOrEmpty(r.it.id)}"><span class="ic">${icon(PLAN_ICONS[r.it.id] || 'gau')}</span><span>${escapeOrEmpty(r.it.name)}<small>${dueText(r)}</small>${r.lv === 'none' ? '' : progressBar(r.p, r.lv)}</span><b class="sm ${statusClass(r.lv)}">${STATUS_LABEL[r.lv]}</b></button>`;

export const documentRow = (x) =>
  `<button class="li" data-g="doc" data-i="${escapeOrEmpty(x.d.id)}"><span class="ic">${icon('time')}</span><span>${escapeOrEmpty(x.d.title)}<small>${x.d.date ? dateDots(x.d.date) : 'Вкажи дату'}</small></span><b class="sm ${statusClass(x.lv)}">${x.d.date ? (x.l < 0 ? 'минуло ' + longDate(x.l) : longDate(x.l)) : '—'}</b></button>`;

export const moneyTile = (a: string, v: string, u: string, s?: string) =>
  `<div class="tile"><small><span>${a}</span></small><span class="num" style="font-size:24px">${v}<i>${u || ''}</i></span>${s ? `<span class="mut sm">${s}</span>` : ''}</div>`;

export function overviewHtml() {
  const c = app.garage.car;
  const st = allStatuses();
  const top = st.find((r) => r.lv !== 'none');
  const pc = kmPerDay();
  const ev = allEvents();
  const y = today().slice(0, 4);
  const m = today().slice(0, 7);
  const s = season();
  const L = app.garage.checklist[s] || [];
  const dn = app.garage.done[seasonKey(s)] || [];
  const k = L.filter((i) => dn.includes(i.id)).length;
  const co = averageConsumption();
  return `<button class="panel" data-g="km" style="width:100%"><span class="mut sm">Пробіг${c.auto ? ', рахується з поїздок' : ''}</span><br><span class="num" style="font-size:38px;font-weight:700">${thousands(c.mileage)}<i>км</i></span><br><span class="mut sm">${c.mileageDate ? 'Оновлено ' + dateDots(c.mileageDate) : ''}${pc ? '. У середньому ' + thousands(pc * 30.44) + ' км на місяць' : ''}</span></button>
 ${top ? `<h2>Наступне ТО</h2><div class="panel"><div class="row"><b style="font-size:18px">${escapeOrEmpty(top.it.name)}</b><b class="sm ${statusClass(top.lv)}">${STATUS_LABEL[top.lv]}</b></div><p class="mut" style="margin:4px 0 0">${dueText(top)}</p>${progressBar(top.p, top.lv)}<div class="btns"><button class="btn pri" data-g="svc" data-x1="${escapeOrEmpty(top.it.id)}">Виконано</button><button class="btn" data-g="item" data-i="${escapeOrEmpty(top.it.id)}">Докладніше</button></div></div>` : ''}
 ${
   st.length > 1
     ? `<div class="grp" style="margin-top:12px">${
         st
           .filter((r) => r.lv !== 'none' && r !== top)
           .slice(0, 3)
           .map(planRow)
           .join('') || '<p class="mut" style="padding:8px 0">Додай записи про заміни.</p>'
       }</div>`
     : ''
 }
 <h2>Гроші</h2><div class="tiles">${moneyTile(MONTHS[new Date().getMonth()], thousands(sumAmounts(ev, m)), 'zł')}${moneyTile(y + ' рік', thousands(sumAmounts(ev, y)), 'zł', co ? oneDecimal(co) + ' л/100 км' : '')}</div>
 <h2>Документи</h2><div class="grp">${app.garage.docs.map(nextDocuments).map(documentRow).join('') || '<p class="mut" style="padding:8px 0">Ще немає.</p>'}</div><button class="btn w" data-g="doc">Додати документ або дату</button>
 ${L.length ? `<h2>${s === 'winter' ? 'Підготовка до зими' : 'Підготовка до літа'}</h2><button class="panel" data-g="season" style="width:100%"><span class="row"><b>${k} з ${L.length} готово</b><span class="lk">Відкрити</span></span>${progressBar(k / L.length, 'ok')}</button>` : ''}
 <h2>Допомога</h2><div class="grp">${[
   ['mech', 'Порадник', 'Що перевірити за симптомами й даними', 'fire'],
   ['scan', 'Записати з чека', 'Прочитає фото просто в телефоні', 'out'],
   ['report', 'Історія для продажу', 'Польською та українською', 'time'],
   ['car', 'Дані авто', 'VIN, номер, дата купівлі', 'speed'],
   ['copy', 'Резервна копія', 'Файл під паролем або відновлення', 'gau'],
 ]
   .map(
     (q) =>
       `<button class="li" data-g="${q[0]}"><span class="ic">${icon(q[3])}</span><span>${q[1]}<small>${q[2]}</small></span><svg class="i mut" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>`,
   )
   .join('')}</div>`;
}

export function planHtml() {
  const st = allStatuses();
  return (
    ['bad', 'warn', 'ok', 'none']
      .map((l) => {
        const x = st.filter((r) => r.lv === l);
        if (x.length) {
          return `<h2 class="${statusClass(l)}">${
            {
              bad: 'Пора',
              warn: 'Скоро',
              ok: 'У нормі',
              none: 'Немає даних',
            }[l]
          }</h2><div class="grp">${x.map(planRow).join('')}</div>`;
        } else {
          return '';
        }
      })
      .join('') +
    '<button class="btn w" data-g="newitem">Додати свій пункт</button><button class="btn w" data-g="season">Сезонна підготовка</button>'
  );
}

export function journalHtml() {
  const l = allEvents().filter(
    (e) =>
      app.journalFilter === 'all' ||
      e.k === app.journalFilter ||
      (app.journalFilter === 'svc' && e.k === 'buy'),
  );
  let cur = '';
  let o = `<div class="seg">${[
    ['all', 'Усе'],
    ['fuel', 'Пальне'],
    ['svc', 'Сервіс'],
    ['exp', 'Інше'],
  ]
    .map(
      (f) => `<button data-gf="${f[0]}" class="${app.journalFilter === f[0] ? 'on' : ''}">${f[1]}</button>`,
    )
    .join('')}</div>`;
  let op = 0;
  for (const e of l) {
    const m = String(e.date).slice(0, 7);
    if (m !== cur) {
      if (op) {
        o += '</div>';
      }
      op = 1;
      cur = m;
      const s = sumAmounts(l, m);
      o += `<h2 class="row"><span>${MONTHS[+m.slice(5) - 1] || ''} ${m.slice(0, 4)}</span><span class="mut" style="font-size:16px">${s ? money(s, 0) : ''}</span></h2><div class="grp">`;
    }
    const ti =
      e.k === 'buy'
        ? 'Купівля авто'
        : e.k === 'diag'
          ? 'Діагностика'
          : e.k === 'svc'
            ? (e.items || []).map((i) => planItem(i)?.name || i).join(', ') || 'Сервіс'
            : category(e.cat);
    const sub = [
      dateDots(e.date),
      e.km ? thousands(e.km) + ' км' : '',
      e.liters ? String(e.liters).replace('.', ',') + ' л' + (e.full === false ? ' (неповний бак)' : '') : '',
      e.price ? String(e.price).replace('.', ',') + ' zł/л' : '',
      e.place,
    ]
      .filter(Boolean)
      .join(' · ');
    o += `<button class="li" data-g="${
      {
        fuel: 'fuel',
        exp: 'exp',
        svc: 'svc',
        buy: 'svc',
        diag: 'diag',
      }[e.k]
    }" data-i="${escapeOrEmpty(e.id)}"><span class="ic">${icon(
      {
        fuel: 'fuel',
        svc: 'oil',
        buy: 'speed',
        diag: 'dpf',
      }[e.k] || 'out',
    )}</span><span>${escapeOrEmpty(ti)}<small>${escapeOrEmpty(sub)}</small>${e.note ? `<small>${escapeOrEmpty(e.note)}</small>` : ''}</span>${e.a ? `<b style="white-space:nowrap">${money(e.a)}</b>` : ''}</button>`;
  }
  return o + (op ? '</div>' : '<p class="mut">Поки порожньо.</p>');
}

export function moneyHtml() {
  const all = allEvents();
  const y = today().slice(0, 4);
  const l = app.moneyPeriod === 'year' ? all.filter((e) => String(e.date).startsWith(y)) : all;
  const tot = l.reduce((s, e) => s + e.a, 0);
  const k = mileagePoints().filter((p) => app.moneyPeriod === 'all' || p.d.startsWith(y));
  const d = k.length > 1 ? k.at(-1).km - k[0].km : 0;
  const co = averageConsumption();
  const fu = l.filter((e) => e.k === 'fuel' && toNumber(e.liters));
  const pr = fu.length ? fu.reduce((s, e) => s + e.a, 0) / fu.reduce((s, e) => s + toNumber(e.liters), 0) : 0;
  const pc = kmPerDay();
  const ms = [];
  const n = new Date();
  for (let i = 11; i >= 0; i--) {
    const x = new Date(n.getFullYear(), n.getMonth() - i, 1);
    const p = isoDate(x).slice(0, 7);
    const q = all.filter((e) => String(e.date).startsWith(p));
    const S1 = (f) => q.filter(f).reduce((s, e) => s + e.a, 0);
    const sv = (e) => e.k === 'svc' || e.cat === 'service' || e.cat === 'parts';
    ms.push({
      m: MONTHS_SHORT[x.getMonth()],
      f: S1((e) => e.k === 'fuel'),
      s: S1(sv),
      o: S1((e) => e.k === 'exp' && !sv(e)),
    });
  }
  const mx = Math.max(1, ...ms.map((x) => x.f + x.s + x.o));
  const cat = {};
  l.forEach((e) => {
    if (e.a) {
      const c = e.k === 'svc' ? 'service' : e.k === 'buy' ? 'other' : e.cat;
      cat[c] = (cat[c] || 0) + e.a;
    }
  });
  const ks = Object.keys(cat).sort((a, b) => cat[b] - cat[a]);
  const sg1 = fuelSegments();
  return `<div class="seg"><button data-gp="year" class="${app.moneyPeriod === 'year' ? 'on' : ''}">${y} рік</button><button data-gp="all" class="${app.moneyPeriod === 'all' ? 'on' : ''}">Весь час</button></div>
 <div class="tiles">${moneyTile('Витрачено', thousands(tot), 'zł')}${moneyTile('1 км коштує', d > 100 ? (tot / d).toFixed(2).replace('.', ',') : '—', 'zł', d > 100 ? 'за ' + thousands(d) + ' км' : '')}${moneyTile('Витрата пального', co ? oneDecimal(co) : '—', 'л/100 км')}${moneyTile('Пробіг за місяць', pc ? thousands(pc * 30.44) : '—', 'км')}</div>
 <h2>12 місяців</h2><div class="panel"><div class="gch">${ms
   .map((x) => {
     const t = x.f + x.s + x.o;
     return `<div><span style="height:${Math.max(2, (t / mx) * 96).toFixed(0)}px">${[
       ['f', '#eef0ee'],
       ['s', '#7ea6c4'],
       ['o', '#62676d'],
     ]
       .map(([a, c]) => (x[a] ? `<i style="height:${(x[a] / t) * 100}%;background:${c}"></i>` : ''))
       .join('')}</span>${x.m}</div>`;
   })
   .join(
     '',
   )}</div><p class="mut sm"><b style="color:#eef0ee">■</b> пальне &nbsp;<b style="color:#7ea6c4">■</b> сервіс &nbsp;<b style="color:#8b9096">■</b> інше</p></div>
 ${ks.length ? `<h2>На що йдуть гроші</h2><div class="panel">${ks.map((c) => `<div style="margin:10px 0"><div class="row"><span>${category(c)}</span><b>${money(cat[c], 0)} <span class="mut sm">${Math.round((cat[c] / tot) * 100)}%</span></b></div>${progressBar(cat[c] / cat[ks[0]], '')}</div>`).join('')}</div>` : ''}
 ${
   sg1.length
     ? `<h2>Витрата між повними баками</h2><div class="grp">${sg1
         .slice(-6)
         .reverse()
         .map(
           (x) =>
             `<div class="li"><span>${dateDots(x.date)}<small>${thousands(x.d)} км, ${oneDecimal(x.l)} л</small></span><span class="num">${oneDecimal(x.c)}<i>л/100</i></span></div>`,
         )
         .join('')}</div>`
     : ''
 }${pr ? `<p class="mut">Середня ціна пального: ${pr.toFixed(2).replace('.', ',')} zł/л</p>` : ''}`;
}

export function drawRefuelHint() {
  const a = store.get('fa', null);
  const day = a && isoDate(new Date(a.t));
  const on =
    a &&
    hasGarage() &&
    Date.now() - a.t < 432000000 &&
    !app.garage.expenses.some((e) => e.cat === 'fuel' && Math.abs(daysBetween(e.date, day)) <= 1);
  patchHtml(
    $('ask'),
    on
      ? `<div class="panel note"><span class="ic">${icon('fuel')}</span><p style="flex:1"><b>Схоже, ти заправився</b><br><span class="mut sm">${dateDots(day)}, приблизно ${a.l} л</span></p><button class="btn pri" data-g="fuelA">Записати</button><button class="btn" id="aN" aria-label="Приховати">×</button></div>`
      : '',
  );
  if ($('aN')) {
    $('aN').onclick = () => {
      store.set('fa', null);
      drawRefuelHint();
    };
  }
}

export function drawGarage() {
  const B = $('gBody');
  if (!B) {
    return;
  }
  const has = hasGarage();
  app.overdue = has ? allStatuses().filter((x) => x.lv === 'bad') : [];
  const pz = toNumber(app.garage.fuelPrices.orlen?.price);
  const cz = has ? averageConsumption() : null;
  const kz = pz && cz ? (pz * cz) / 100 : 0;
  if (kz !== app.costPerKm) {
    app.costPerKm = kz;
    drawTrips();
  }
  drawRefuelHint();
  scheduleReminders();
  $('gSeg').hidden = $('gAdd').hidden = !has;
  $('gSeg')
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('on', b.dataset.gt === app.garageTab));
  const h = has
    ? {
        home: overviewHtml,
        plan: planHtml,
        log: journalHtml,
        money: moneyHtml,
      }[app.garageTab]()
    : `<div class="panel"><h1 style="font-size:24px">Гараж порожній</h1><p>Якщо вів «Мій гараж», відкрий його й натисни <b>«Перенести в Astra»</b>. Заправки, ТО й документи з'являться тут і на другому телефоні.</p><button class="btn w" data-g="copy">Відновити з копії</button><button class="btn w" data-g="car">Почати з нуля</button></div>`;
  if (h !== app.garageKey) {
    app.garageKey = h;
    B.innerHTML = h;
  }
  const top = has && allStatuses().find((r) => r.lv !== 'none');
  const dc = has && app.garage.docs.map(nextDocuments).filter((x) => x.lv === 'bad' || x.lv === 'warn')[0];
  $('homeG').innerHTML = has
    ? `<button class="li" data-go="gar"><span class="ic">${icon('speed')}</span><span>Пробіг<small>${app.garage.car.mileageDate ? dateDots(app.garage.car.mileageDate) : ''}</small></span><span class="num">${thousands(app.garage.car.mileage)}<i>км</i></span></button>${top ? planRow(top) : ''}${dc ? documentRow(dc) : ''}`
    : '';
  $('homeG').hidden = !has;
}

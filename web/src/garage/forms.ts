import { DEFAULT_CHECKLIST, DEFAULT_PLAN } from './defaults';
import { openAdvisor } from '../features/advisor';
import { openBackupSheet } from '../features/backup';
import { openReceiptScan } from '../features/receipt-scan';
import { $, closeSheet, copyText, openSheet, toast } from '../app/dom';
import { icon } from '../app/icons';
import { app, store } from '../app/state';
import { dateDots, escapeOrEmpty, isoDate, thousands, toNumber, today } from '../core/format';
import {
  CATEGORIES,
  STATIONS,
  category,
  findRecord,
  newId,
  removeRecord,
  updateGarage,
  upsert,
} from './model';
import { diagnosticTitle, itemStatus, planItem, season, seasonKey, setMileage } from './stats';
import { STATUS_LABEL, drawGarage, dueText, statusClass } from './view';

/* форми */
export const inputField = (l, n, v, a = '') =>
  `<label>${l}<input name="${n}" value="${escapeOrEmpty(v)}" ${a}></label>`;

export const NUMERIC = 'inputmode="decimal"';

export const DATE_INPUT = 'type="date"';

export const formButtons = (del) =>
  `<button class="btn pri w">Зберегти</button><button type="button" class="btn w" data-x>Скасувати</button>${del ? '<button type="button" class="btn w bad" id="gDel">Видалити</button>' : ''}`;

export function openForm(
  t: string,
  body: string,
  save: (get: (name: string) => string, data: FormData) => string | void,
  del?: any,
) {
  openSheet(`<form id="gFm"><h1>${t}</h1>${body}${formButtons(del)}</form>`);
  const f = $('gFm');
  f.onsubmit = (e) => {
    e.preventDefault();
    const d = new FormData(f);
    const g = (k) => (d.get(k) || '').toString().trim();
    const r = save(g, d);
    if (typeof r === 'string') {
      return toast(r);
    }
    closeSheet();
    toast('Збережено');
  };
  if (del) {
    $('gDel').onclick = (e) => {
      if (!e.target.dataset.s) {
        e.target.dataset.s = 1;
        e.target.textContent = 'Натисни ще раз, щоб видалити';
        return;
      }
      del();
      closeSheet();
      toast('Видалено');
    };
  }
}

export function openGarage(k: string, id?: string, x1?: string) {
  const c = app.garage.car;
  const km = toNumber(c.mileage) ? Math.round(c.mileage) : '';
  if (k === 'add') {
    openSheet(
      `<h1>Що додати?</h1><div class="tiles" style="margin-top:14px">${[
        ['fuel', 'Заправка', 'fuel'],
        ['svc', 'Сервіс', 'oil'],
        ['exp', 'Витрата', 'out'],
        ['km', 'Пробіг', 'speed'],
      ]
        .map(
          (a) =>
            `<button class="tile" data-g="${a[0]}"><small>${icon(a[2])}</small><b style="display:block;margin-top:10px;font-size:18px">${a[1]}</b></button>`,
        )
        .join('')}</div><button class="btn w" data-x>Закрити</button>`,
    );
    return;
  }
  if (k === 'km') {
    return openForm(
      'Пробіг зараз',
      inputField('Одометр, км', 'km', km, NUMERIC) +
        '<p class="mut sm">Далі пробіг росте сам після кожної записаної поїздки. Іноді звіряй з одометром.</p>',
      (g) => {
        const v = toNumber(g('km'));
        if (!v) {
          return 'Впиши пробіг';
        }
        updateGarage((G) => {
          G.car = {
            ...G.car,
            mileage: v,
            mileageDate: today(),
            odoT: Date.now(),
            auto: 0,
          };
          G.readings = G.readings.filter((r) => r.date !== today());
          G.readings.push({
            date: today(),
            km: v,
          });
        });
      },
    );
  }
  if (k === 'car') {
    return openForm(
      'Дані авто',
      inputField('Назва', 'name', c.name || 'Opel Astra J') +
        inputField('Двигун', 'engine', c.engine) +
        inputField('Рік', 'year', c.year) +
        inputField('Номер', 'plate', c.plate) +
        inputField('VIN', 'vin', c.vin) +
        inputField('Дата купівлі', 'purchaseDate', c.purchaseDate, DATE_INPUT) +
        (toNumber(c.mileage) ? '' : inputField('Пробіг, км', 'mileage', '', NUMERIC)),
      (g) => {
        updateGarage((G) => {
          const o: any = {
            ...G.car,
          };
          for (const f of ['name', 'engine', 'year', 'plate', 'vin', 'purchaseDate']) {
            o[f] = g(f);
          }
          G.car = o;
          if (!G.plan.length) G.plan = structuredClone(DEFAULT_PLAN);
          if (!G.checklist.winter?.length) G.checklist = structuredClone(DEFAULT_CHECKLIST);
          setMileage(G, g('mileage'));
        });
      },
    );
  }
  if (k === 'fuelA') {
    const a = store.get('fa', null);
    openGarage('fuel');
    if (a) {
      $('gFm').date.value = isoDate(new Date(a.t));
      $('gFm').liters.placeholder = 'приблизно ' + a.l;
      const price = toNumber($('gFm').price.value);
      if (price) $('gFm').amount.placeholder = 'приблизно ' + Math.round(a.l * price);
    }
    return;
  }
  if (k === 'fuel') {
    const e = findRecord('expenses', id) || {
      date: today(),
      km,
      full: true,
      station: 'orlen',
    };
    const P = app.garage.fuelPrices.orlen;
    openForm(
      'Заправка',
      `<label>Де<select name="station">${Object.keys(STATIONS)
        .map((s) => `<option value="${s}" ${e.station === s ? 'selected' : ''}>${STATIONS[s]}</option>`)
        .join(
          '',
        )}</select></label>${inputField('Сума, zł', 'amount', e.amount, NUMERIC)}${inputField('Ціна за літр', 'price', e.price ?? (P?.price || ''), NUMERIC)}${P && !id ? `<p class="mut sm">Остання ціна Orlen: ${P.price} zł, ${dateDots(P.date)}. Звір з чеком.</p>` : ''}${inputField('Літри (порахуються самі)', 'liters', e.liters, NUMERIC)}${inputField('Пробіг, км', 'km', e.km, NUMERIC)}${inputField('Дата', 'date', e.date, DATE_INPUT)}<label>Бак<select name="full"><option value="1">Повний</option><option value="0" ${e.full === false ? 'selected' : ''}>Неповний</option></select></label>${inputField('Примітка', 'note', e.note)}`,
      (g) => {
        const a = toNumber(g('amount'));
        const p = toNumber(g('price'));
        let l = toNumber(g('liters'));
        if (!a) {
          return 'Впиши суму';
        }
        if (!l && p) {
          l = Math.round((a / p) * 100) / 100;
        }
        if (!l) {
          return 'Впиши ціну або літри';
        }
        upsert('expenses', id, {
          cat: 'fuel',
          date: g('date') || today(),
          amount: a,
          price: p,
          liters: l,
          km: toNumber(g('km')),
          station: g('station'),
          full: g('full') === '1',
          note: g('note'),
        });
        if (p && g('station') === 'orlen' && (!P || P.date <= g('date'))) {
          updateGarage((G) => {
            G.fuelPrices = {
              ...G.fuelPrices,
              orlen: {
                price: p,
                date: g('date'),
              },
            };
          });
        }
      },
      id && removeRecord('expenses', id),
    );
    const f = $('gFm');
    let man = !!e.liters;
    f.oninput = (v) => {
      if (v.target.name === 'liters') {
        man = v.target.value !== '';
      } else if (!man || v.target.name === 'amount' || v.target.name === 'price') {
        const a = toNumber(f.amount.value);
        const p = toNumber(f.price.value);
        if (a && p && !id) {
          f.liters.value = Math.round((a / p) * 100) / 100;
        }
      }
    };
    return;
  }
  if (k === 'exp') {
    const e = findRecord('expenses', id) || {
      date: today(),
      cat: 'wash',
      km,
    };
    return openForm(
      'Витрата',
      `<label>На що<select name="cat">${Object.keys(CATEGORIES)
        .filter((x) => x !== 'fuel')
        .concat(CATEGORIES[e.cat] ? [] : [e.cat])
        .map(
          (x) =>
            `<option value="${escapeOrEmpty(x)}" ${e.cat === x ? 'selected' : ''}>${category(x)}</option>`,
        )
        .join(
          '',
        )}</select></label>${inputField('Сума, zł', 'amount', e.amount, NUMERIC)}${inputField('Дата', 'date', e.date, DATE_INPUT)}${inputField('Пробіг, км', 'km', e.km, NUMERIC)}${inputField('Примітка', 'note', e.note)}`,
      (g) => {
        const a = toNumber(g('amount'));
        if (a == null) {
          return 'Впиши суму';
        }
        upsert('expenses', id, {
          cat: g('cat'),
          amount: a,
          date: g('date') || today(),
          km: toNumber(g('km')),
          note: g('note'),
        });
      },
      id && removeRecord('expenses', id),
    );
  }
  if (k === 'svc') {
    const s = findRecord('services', id) || {
      date: today(),
      km,
      items: x1 ? [x1] : [],
    };
    const buy = s.type === 'purchase';
    return openForm(
      buy ? 'Купівля авто' : 'Сервіс',
      `${inputField('Дата', 'date', s.date, DATE_INPUT) + inputField('Пробіг, км', 'km', s.km, NUMERIC) + (buy ? '' : `<p class="mut sm" style="margin-top:14px">Що зроблено</p><div class="gck">${app.garage.plan.map((p) => `<label><input type="checkbox" name="items" value="${escapeOrEmpty(p.id)}" ${(s.items || []).includes(p.id) ? 'checked' : ''}><span>${escapeOrEmpty(p.name)}</span></label>`).join('')}</div>`)}<label>Деталі<textarea name="note" rows="3">${escapeOrEmpty(s.note)}</textarea></label>${inputField('Вартість, zł', 'cost', s.cost, NUMERIC)}${inputField('Де', 'place', s.place)}`,
      (g, d) => {
        const it = d.getAll('items');
        if (!buy && !it.length && !g('note')) {
          return 'Познач, що зроблено';
        }
        upsert('services', id, {
          date: g('date') || today(),
          km: toNumber(g('km')),
          items: it,
          note: g('note'),
          cost: toNumber(g('cost')),
          place: g('place'),
        });
      },
      id && removeRecord('services', id),
    );
  }
  if (k === 'doc') {
    const d = findRecord('docs', id) || {};
    return openForm(
      'Документ або дата',
      inputField('Що', 'title', d.title) + inputField('До якої дати', 'date', d.date, DATE_INPUT),
      (g) => {
        if (!g('title')) {
          return 'Впиши назву';
        }
        upsert('docs', id, {
          title: g('title'),
          date: g('date'),
        });
      },
      id && removeRecord('docs', id),
    );
  }
  if (k === 'item' || k === 'newitem') {
    const it = planItem(id) || {
      km: 0,
      months: 24,
    };
    const r = id ? itemStatus(it) : null;
    openForm(
      id ? escapeOrEmpty(it.name) : 'Свій пункт',
      (r
        ? `<p class="${statusClass(r.lv)}"><b>${STATUS_LABEL[r.lv]}</b>${r.lv === 'none' ? '' : '. ' + dueText(r)}</p>${r.next && r.lv !== 'bad' ? `<p class="mut">Орієнтовно ${dateDots(r.next)}</p>` : ''}<p class="mut sm">${r.last ? 'Востаннє: ' + dateDots(r.last.date) + (r.last.km ? ', ' + thousands(r.last.km) + ' км' : '') : it.since ? 'Не мінявся щонайменше з ' + dateDots(it.since) : 'Ще немає записів'}</p>${r.h
            .slice(1, 5)
            .map(
              (s) =>
                `<p class="mut sm">Раніше: ${dateDots(s.date)}${s.km ? ', ' + thousands(s.km) + ' км' : ''}</p>`,
            )
            .join(
              '',
            )}<button type="button" class="btn pri w" data-g="svc" data-x1="${escapeOrEmpty(id)}">Виконано</button>${it.part ? `<p>Деталь: <b>${escapeOrEmpty(it.part)}</b> <a target="_blank" rel="noopener" href="https://allegro.pl/listing?string=${encodeURIComponent(it.part.split('·')[0].trim())}">Знайти на Allegro</a></p>` : ''}<h2>Інтервал</h2>`
        : inputField('Назва', 'name', '')) +
        inputField('Кожні, км (0 — лише за часом)', 'km', it.km, NUMERIC) +
        inputField('Або місяців', 'months', it.months, NUMERIC) +
        inputField('Номер деталі', 'part', it.part),
      (g) => {
        const o: any = {
          km: toNumber(g('km')) || 0,
          months: toNumber(g('months')) || 0,
          part: g('part'),
        };
        if (!id) {
          if (!g('name')) {
            return 'Впиши назву';
          }
          o.name = g('name');
        }
        updateGarage((G) => {
          const x = G.plan.find((p) => p.id === id);
          if (x) {
            Object.assign(x, o);
          } else {
            G.plan.push({
              id: newId(),
              ...o,
            });
          }
        });
      },
      id && removeRecord('plan', id),
    );
    return;
  }
  if (k === 'diag') {
    const d = findRecord('diag', id);
    if (!d) {
      return;
    }
    openSheet(
      `<h1>Діагностика</h1><p class="mut">${dateDots(d.date)}${d.km ? ', ' + thousands(d.km) + ' км' : ''}</p><p>${escapeOrEmpty(diagnosticTitle(d))}</p>${toNumber(d.battOff) != null ? `<p>АКБ без двигуна: ${d.battOff} В</p>` : ''}${toNumber(d.battOn) != null ? `<p>АКБ із двигуном: ${d.battOn} В</p>` : ''}${(d.codes || []).map((c) => `<p><b>${escapeOrEmpty(c.c)}</b> ${escapeOrEmpty(c.d)}</p>`).join('')}<p class="mut sm">${escapeOrEmpty(d.note)}</p><button class="btn w" data-x>Закрити</button>`,
    );
    return;
  }
  if (k === 'season') {
    const s = app.garageSelection || season();
    const q = seasonKey(s);
    const L = app.garage.checklist[s] || [];
    const dn = app.garage.done[q] || [];
    openSheet(
      `<div class="row"><h1>Сезон</h1><button class="btn" data-x>Закрити</button></div><div class="seg"><button data-gs="winter" class="${s === 'winter' ? 'on' : ''}">Зима</button><button data-gs="summer" class="${s === 'summer' ? 'on' : ''}">Літо</button></div><div class="grp">${L.map((i) => `<button class="li" data-gk="${escapeOrEmpty(i.id)}"><span class="${dn.includes(i.id) ? 'mut' : ''}">${escapeOrEmpty(i.t)}</span><b class="${dn.includes(i.id) ? 'ok' : 'mut'}">${dn.includes(i.id) ? 'Готово' : 'Ні'}</b></button>`).join('') || '<p class="mut">Список порожній.</p>'}</div><button class="btn w" data-g="list">Редагувати список</button>`,
    );
    return;
  }
  if (k === 'list') {
    const s = app.garageSelection || season();
    return openForm(
      s === 'winter' ? 'Список: зима' : 'Список: літо',
      `<label>Кожен пункт з нового рядка<textarea name="t" rows="9">${escapeOrEmpty((app.garage.checklist[s] || []).map((i) => i.t).join('\n'))}</textarea></label>`,
      (g) =>
        updateGarage((G) => {
          const old = G.checklist[s] || [];
          G.checklist = {
            ...G.checklist,
            [s]: g('t')
              .split('\n')
              .map((t) => t.trim())
              .filter(Boolean)
              .map(
                (t) =>
                  old.find((x) => x.t === t) || {
                    id: newId(),
                    t,
                  },
              ),
          };
        }),
    );
  }
  if (k === 'report') {
    const mk = (pl) =>
      `${c.name || ''}${c.engine ? ' · ' + (pl ? String(c.engine).replace('к.с.', 'KM') : c.engine) : ''}${c.year ? ' · ' + c.year : ''}\n${pl ? 'Przebieg' : 'Пробіг'}: ${thousands(c.mileage)} km (${dateDots(c.mileageDate)})\n\n${pl ? 'Historia serwisowa' : 'Історія обслуговування'}:\n${[
        ...app.garage.services,
      ]
        .sort((a, b) => String(a.date).localeCompare(b.date))
        .map(
          (s) =>
            `\n• ${dateDots(s.date)}${s.km ? ' — ' + thousands(s.km) + ' km' : ''}\n  ${
              s.type === 'purchase'
                ? pl
                  ? 'Zakup auta'
                  : 'Купівля авто'
                : (s.items || [])
                    .map((i) => {
                      const p = planItem(i);
                      if (p) {
                        return (pl && p.pl) || p.name;
                      } else {
                        return i;
                      }
                    })
                    .join(', ')
            }${s.note && !pl ? '\n  ' + s.note : ''}${s.place ? '\n  ' + s.place : ''}\n`,
        )
        .join('')}`;
    const show = (pl) => {
      openSheet(
        `<div class="row"><h1>Історія</h1><button class="btn" data-x>Закрити</button></div><div class="seg"><button id="rP" class="${pl ? 'on' : ''}">Polski</button><button id="rU" class="${pl ? '' : 'on'}">Українська</button></div><pre class="panel" style="white-space:pre-wrap;font-size:13px;overflow-wrap:anywhere">${escapeOrEmpty(mk(pl))}</pre><button class="btn pri w" id="rC">Скопіювати</button>`,
      );
      $('rP').onclick = () => show(1);
      $('rU').onclick = () => show(0);
      $('rC').onclick = () => copyText(mk(pl));
    };
    return show(1);
  }
  if (k === 'copy') return openBackupSheet();
  if (k === 'scan') return openReceiptScan();
  if (k === 'mech') return openAdvisor();
}

export function initForms() {
  document.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-g],[data-gt],[data-gf],[data-gp],[data-gs],[data-gk]',
    );
    if (!t) {
      return;
    }
    const d = t.dataset;
    if (d.g) {
      return openGarage(d.g, d.i, d.x1);
    }
    if (d.gt) {
      app.garageTab = d.gt;
      scrollTo(0, 0);
    }
    if (d.gf) {
      app.journalFilter = d.gf;
    }
    if (d.gp) {
      app.moneyPeriod = d.gp;
    }
    if (d.gs) {
      app.garageSelection = d.gs;
      return openGarage('season');
    }
    if (d.gk) {
      const q = seasonKey(app.garageSelection || season());
      updateGarage((G) => {
        const a = G.done[q] || [];
        G.done = {
          ...G.done,
          [q]: a.includes(d.gk) ? a.filter((x) => x !== d.gk) : [...a, d.gk],
        };
      });
      return openGarage('season');
    }
    drawGarage();
  });
}

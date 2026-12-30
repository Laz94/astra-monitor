import { $, closeSheet, openSheet, toast } from '../app/dom';
import { native } from '../app/platform';
import { navigate } from '../app/router';
import { app, store } from '../app/state';
import { dateDots, escapeHtml, escapeOrEmpty, money, thousands, toNumber, today } from '../core/format';
import { CATEGORIES, LIST_NAMES, category, compareGarage, importGarage, upsert } from './model';
import { planItem } from './stats';
import { drawGarage } from './view';

/* посилання #g=…: стиснені дані гаража або окремий запис */
export async function inflate(t) {
  const b = Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  return JSON.parse(
    await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(),
  );
}

/* короткий запис із чату: #add=fuel;дата;сума;ціна;літри;км;1  або exp;дата;сума;категорія;примітка  або svc;дата;км;сума;пункти;примітка */
export function addFromLink(t) {
  const p = decodeURIComponent(t)
    .split(';')
    .map((x) => x.trim());
  const id =
    'ln-' +
    p
      .slice(0, 3)
      .join('-')
      .replace(/[^\w-]/g, '');
  const date = /^\d{4}-\d\d-\d\d$/.test(p[1]) ? p[1] : today();
  if (p[0] === 'fuel' && toNumber(p[2])) {
    return {
      l: 'expenses',
      x: {
        id,
        date,
        cat: 'fuel',
        amount: toNumber(p[2]),
        price: toNumber(p[3]),
        liters: toNumber(p[4]),
        km: toNumber(p[5]),
        full: p[6] !== '0',
        station: 'orlen',
        note: '',
      },
    };
  }
  if (p[0] === 'exp' && toNumber(p[2])) {
    return {
      l: 'expenses',
      x: {
        id,
        date,
        amount: toNumber(p[2]),
        cat: CATEGORIES[p[3]] ? p[3] : 'other',
        note: p[4] || '',
        km: null,
      },
    };
  }
  if (p[0] === 'svc') {
    return {
      l: 'services',
      x: {
        id,
        date,
        km: toNumber(p[2]),
        cost: toNumber(p[3]),
        items: (p[4] || '').split(',').filter((i) => planItem(i)),
        note: p[5] || '',
        place: '',
      },
    };
  }
}

export async function openLink(h) {
  const ad = String(h || '').match(/[#&]add=([^&]+)/);
  if (ad) {
    history.replaceState(null, '', location.pathname + (app.syncKey && !native ? '#k=' + app.syncKey : ''));
    let a;
    try {
      a = addFromLink(ad[1]);
    } catch {}
    if (!a) {
      return toast('Посилання пошкоджене');
    }
    openSheet(
      `<h1>Додати запис?</h1><p><b>${a.l === 'services' ? 'Сервіс' : category(a.x.cat)}</b>, ${dateDots(a.x.date)}</p><p>${[a.x.amount != null ? money(a.x.amount) : a.x.cost ? money(a.x.cost) : '', a.x.liters ? a.x.liters + ' л' : '', a.x.km ? thousands(a.x.km) + ' км' : '', a.x.note].filter(Boolean).map(escapeOrEmpty).join(' · ')}</p>${!native && !app.syncKey ? (/Android/.test(navigator.userAgent) ? `<a class="btn pri w" style="color:#fff" href="intent://garage/#add=${escapeHtml(ad[1])}#Intent;scheme=astra;package=pl.laz94.astra;end">Додати в Astra</a>` : '<p class="warn">Відкрий це посилання в Safari (значок компаса внизу), щоб запис потрапив у твою іконку Astra.</p>') : '<button class="btn pri w" id="aY">Додати</button>'}<button class="btn w" data-x>Скасувати</button>`,
    );
    if (!$('aY')) {
      history.replaceState(null, '', location.pathname + '#add=' + ad[1]);
      return;
    }
    $('aY').onclick = () => {
      upsert(a.l, a.x.id, a.x);
      closeSheet();
      navigate('gar');
      app.garageTab = 'log';
      drawGarage();
      toast('Додано');
    };
    return;
  }
  const m = String(h || '').match(/[#&]g=([\w-]+)/);
  if (!m) {
    return;
  }
  let d;
  try {
    d = await inflate(m[1]);
  } catch {
    return toast('Посилання пошкоджене');
  }
  importGarage(d);
  const ck = compareGarage(d);
  store.set('gCk', {
    t: Date.now(),
    bad: ck.bad.length,
  });
  history.replaceState(null, '', location.pathname + (app.syncKey && !native ? '#k=' + app.syncKey : ''));
  navigate('gar');
  if (native || app.syncKey) {
    openSheet(
      `<h1 class="${ck.bad.length ? 'warn' : 'ok'}">${ck.bad.length ? 'Є розбіжності' : 'Усе перенесено й звірено'}</h1><div class="grp" style="margin-top:12px">${Object.keys(
        ck.n,
      )
        .map((k) => `<div class="li"><span>${LIST_NAMES[k]}</span><b>${ck.n[k]}</b></div>`)
        .join(
          '',
        )}<div class="li"><span>Сума заправок і витрат</span><b>${money(ck.sumG)}</b></div></div>${ck.bad.length ? `<p class="warn">${ck.bad.slice(0, 12).map(escapeOrEmpty).join('<br>')}</p>` : '<p class="mut">Кожен запис порівняно з «Мій гараж» поле за полем. Далі дані самі перейдуть на інший телефон.</p>'}<button class="btn pri w" data-x>Зрозуміло</button>`,
    );
    return;
  }
  const and = /Android/.test(navigator.userAgent);
  openSheet(
    and
      ? `<h1>Лишився один крок</h1><p>Дані готові. Відкрий їх у застосунку Astra Монітор, і вони з'являться на обох телефонах.</p><a class="btn pri w" style="color:#fff" href="intent://garage/#g=${m[1]}#Intent;scheme=astra;package=pl.laz94.astra;end">Відкрити в Astra</a><button class="btn w" data-x>Закрити</button>`
      : `<h1>Відкрий у Safari</h1><p>Щоб дані потрапили в твою іконку Astra, це посилання треба відкрити в <b>Safari</b>, де ти сканував QR-код. Натисни значок компаса внизу екрана.</p><button class="btn pri w" data-x>Зрозуміло</button>`,
  );
  if (!and) {
    history.replaceState(null, '', location.pathname + '#g=' + m[1]);
  }
}

export function initLinks() {
  window.amLink = (h) => openLink(h);
}

import { $, closeSheet } from './dom';
import { ICON_PATHS } from './icons';
import { isViewer } from './platform';
import { openSensor, render } from './render';
import { app, store } from './state';
import { drawNative } from '../features/background';
import { openGarage } from '../garage/forms';
import { hasGarage } from '../garage/model';
import { drawGarage } from '../garage/view';

export const TABS = [
  [
    'car',
    'Авто',
    'M4 16v-3l1.500-5A2 2 0 0 1 7.400 6.500h9.200A2 2 0 0 1 18.500 8l1.500 5v3zM4 12.500h16M5 16v2.500h2.500V16M16.500 16v2.500H19V16M7.500 14.300h.1M16.400 14.300h.1',
  ],
  [
    'dpf',
    'DPF',
    'M2 12h3M19 12h3M7 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM9 9v6M12 9v6M15 9v6',
  ],
  ['gar', 'Гараж', 'M3 20V9l9-5 9 5v11M7 20v-7h10v7M7 16.500h10'],
  ['err', 'Помилки', 'M12 4l9 16H3zM12 10v4M12 17v.1'],
  ['more', 'Ще', 'M4 7h16M4 12h16M4 17h16'],
  ['data', 'Дані', ''],
];

export const TAB_TITLES = {
  gar: 'Гараж',
  car: 'Astra J',
  dpf: 'Фільтр DPF',
  data: 'Живі дані',
  err: 'Помилки',
  more: 'Ще',
};

const QUICK_ACTIONS: [id: string, name: string, path: string][] = [
  ['fuel', 'Заправка', ICON_PATHS.fuel],
  [
    'scan',
    'Чек',
    'M6 3v18l2-1.500 2 1.500 2-1.500 2 1.500 2-1.500 2 1.500V3l-2 1.500L14 3l-2 1.500L10 3 8 4.500zM9 9h6M9 13h6',
  ],
  [
    'mech',
    'Порадник',
    'M14.700 6.300a4 4 0 0 0-5.400 5.400L3 18v3h3l6.300-6.300a4 4 0 0 0 5.400-5.400l-2.600 2.600-2.400-.6-.6-2.400z',
  ],
  ['trip', 'Поїздки', ICON_PATHS.road],
];

export function navigate(t: string) {
  if (t !== app.tab || !$('t-' + t).classList.contains('in')) {
    document.querySelectorAll('section.in').forEach((x) => x.classList.remove('in'));
    void $('t-' + t).offsetWidth; // перезапускає анімацію появи
    $('t-' + t).classList.add('in');
    clearTimeout(app.enterTimer);
    app.enterTimer = setTimeout(() => $('t-' + t).classList.remove('in'), 1100);
  }
  if (isViewer && app.moreView === 'tool') {
    app.moreView = 'trip';
  }
  app.tab = t;
  $('ttl').textContent = TAB_TITLES[t];
  for (const n of TABS) {
    $('t-' + n[0]).hidden = n[0] !== t;
  }
  document
    .querySelectorAll<HTMLElement>('#nav button')
    .forEach((b) => b.classList.toggle('on', b.dataset.go === (t === 'data' ? 'car' : t)));
  if (t === 'gar') {
    drawGarage();
  }
  scrollTo(0, 0);
  store.set('tab', t);
  render(true);
}

export function initRouter() {
  window.amBack = () => {
    if (!$('sh').hidden) {
      closeSheet();
      return 1;
    }
    if (app.tab !== 'car') {
      navigate('car');
      return 1;
    }
    return 0;
  };
  $('nav').innerHTML = TABS.filter((n) => n[2])
    .map(
      (n) =>
        `<button data-go="${n[0]}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${n[2]}"/></svg>${n[1]}</button>`,
    )
    .join('');
  $('qa').innerHTML = QUICK_ACTIONS.map(
    ([id, name, path]) =>
      `<button data-q="${id}"><span><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></span>${name}</button>`,
  ).join('');
  $('qa').onclick = (e: Event) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-q]')?.dataset.q;
    if (id === 'trip') {
      app.moreView = 'trip';
      navigate('more');
    } else if (id === 'mech' || (id && hasGarage())) {
      openGarage(id);
    } else if (id) {
      navigate('gar');
    }
  };
  $('mSeg').onclick = (e) => {
    if (e.target.dataset.k) {
      app.moreView = e.target.dataset.k;
      if (app.moreView === 'set') {
        drawNative();
      }
      render(true);
    }
  };
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const g = target.closest<HTMLElement>('[data-go]');
    if (g) {
      navigate(g.dataset.go);
    }
    const s = target.closest<HTMLElement>('[data-s]');
    if (s) {
      openSensor(s.dataset.s);
    }
    if (target.closest('[data-x]') || target === $('sh')) {
      closeSheet();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeSheet();
    }
  });
  /* кнопка «Назад» на Android: спершу закриває вікно, потім вертає на головну */
  if (matchMedia('(display-mode:standalone)').matches) {
    history.pushState(1, '');
    addEventListener('popstate', () => {
      if (!$('sh').hidden) {
        closeSheet();
      } else if (app.tab !== 'car') {
        navigate('car');
      } else {
        return history.back();
      }
      history.pushState(1, '');
    });
  }
  addEventListener('scroll', () => $('bar').classList.toggle('s', scrollY > 6), {
    passive: true,
  });
}

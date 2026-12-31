import maskUrl from '../assets/car-mask.webp';
import { $, toast } from '../app/dom';
import { cfg, saveCfg, store } from '../app/state';
import { updateGarage } from '../garage/model';

export const PAINTS = [
  ['#ffffff', 'Срібло'],
  ['#6f7782', 'Графіт'],
  ['#34383f', 'Чорний'],
  ['#4f86d9', 'Синій'],
  ['#e0433a', 'Червоний'],
  ['#b08a5f', 'Бронза'],
];

export function drawLook() {
  const p = store.get('photo', null);
  $('tint').style.background = cfg.col;
  $('ph').hidden = !p;
  $('cw').hidden = !!p;
  if (p) {
    $('ph').src = p;
  }
  $('phX').disabled = !p;
  $('sw').innerHTML = PAINTS.map(
    (c) =>
      `<button data-c="${c[0]}" aria-label="${c[1]}" class="${c[0] === cfg.col ? 'on' : ''}" style="background:${c[0] === '#ffffff' ? '#c9ced4' : c[0]}"></button>`,
  ).join('');
}

export function initLook() {
  document.documentElement.style.setProperty('--mk', `url(${maskUrl})`);
  $('sw').onclick = (e) => {
    const c = e.target.dataset.c;
    if (c) {
      cfg.col = c;
      saveCfg();
      drawLook();
      toast('Колір змінено');
    }
  };
  $('phB').onclick = () => $('phF').click();
  $('phX').onclick = () => {
    store.set('photo', null);
    drawLook();
    updateGarage((g) => {
      g.photo = {};
    });
  };
  $('phF').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) {
      return;
    }
    const u = URL.createObjectURL(f);
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 1000 / im.width);
      const c = document.createElement('canvas');
      c.width = im.width * k;
      c.height = im.height * k;
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      store.set('photo', c.toDataURL('image/jpeg', 0.72));
      drawLook();
      updateGarage((g) => {
        g.photo = {
          d: store.get('photo', ''),
        };
      });
      URL.revokeObjectURL(u);
      toast(store.get('photo', null) ? 'Фото на головному екрані' : 'Фото не збереглось у цьому браузері');
    };
    im.onerror = () => toast('Не вдалося відкрити фото');
    im.src = u;
    e.target.value = '';
  };
  drawLook();
}

import { $ } from '../app/dom';
import { native } from '../app/platform';
import { app, cfg, saveCfg } from '../app/state';
import { drawNative } from './background';
import { autoConnect } from '../obd/session';
import { openPrivacy } from '../sync/sync';

/** Чи все потрібне для роботи без інтернету вже лежить у телефоні. */
async function offlineState(): Promise<string> {
  if (native?.version) return 'Усі файли в застосунку';
  const ready = 'caches' in window && (await caches.keys()).some((k) => k.startsWith('astra-app-'));
  return ready ? 'Готово' : 'Відкрий раз з інтернетом';
}

async function drawAbout(): Promise<void> {
  const row = (name: string, text: string) =>
    `<div class="li"><span>${name}</span><b class="mut sm">${text}</b></div>`;
  $('about').innerHTML =
    row('Версія', native?.version ? native.version() : 'від ' + __BUILD_DATE__) +
    row('Без інтернету', await offlineState()) +
    '<button class="li" id="abP"><span>Приватність<small>Де лежать дані й що виходить у мережу</small></span><span class="lk">Відкрити</span></button>' +
    '<a class="li" target="_blank" rel="noopener" href="https://github.com/Laz94/astra-monitor"><span>Код програми<small>Відкритий, на GitHub</small></span><span class="lk">Відкрити</span></a>';
  $('abP').onclick = openPrivacy;
}

export function initSettings() {
  void drawAbout();
  $('sScale').value = String(cfg.scale);
  $('sSnd').value = String(cfg.snd);
  $('sTank').value = cfg.tank;
  if (native) {
    cfg.auto = native.auto() ? 1 : 0;
  }
  $('sAuto').value = String(cfg.auto);
  $('sAuto').onchange = (e) => {
    cfg.auto = +e.target.value;
    saveCfg();
    native?.setAuto(!!cfg.auto);
    drawNative();
    if (cfg.auto) {
      app.manualDisconnect = 0;
      autoConnect();
    }
  };
  $('sScale').onchange = (e) => {
    cfg.scale = +e.target.value;
    saveCfg();
    if (native && native.scale) {
      native.scale(String(cfg.scale));
    }
  };
  $('sSnd').onchange = (e) => {
    cfg.snd = +e.target.value;
    saveCfg();
    native?.voice?.(!!cfg.snd);
  };
  $('sTank').onchange = (e) => {
    const v = +e.target.value;
    if (v > 10 && v < 150) {
      cfg.tank = v;
      saveCfg();
    } else {
      e.target.value = cfg.tank;
    }
  };
}

import { demo, initDemo } from './app/demo';
import { $, initDom } from './app/dom';
import { isViewer, native } from './app/platform';
import { initRender, render } from './app/render';
import { TABS, initRouter, navigate } from './app/router';
import { app, cfg, derive, store } from './app/state';
import { initBackground, readBackground, showKnown } from './features/background';
import { initFaults } from './features/faults';
import { initLogger } from './features/logger';
import { initLook } from './features/look';
import { watch } from './features/monitor';
import { checkFuel, recordLive } from './features/recorder';
import { initSettings } from './features/settings';
import { checkUpdate } from './features/update';
import { drawCustomSensors, initTools } from './features/tools';
import { drawDiagnosis } from './features/advisor';
import { initAutoCheck } from './features/autocheck';
import { initCarScanner } from './features/carscanner';
import { initTransfer } from './features/transfer';
import { drawTrips, initTrips, measureAcceleration, tick } from './features/trips';
import { initForms } from './garage/forms';
import { initLinks, openLink } from './garage/links';
import { saveGarage } from './garage/model';
import { updateOdometer } from './garage/stats';
import { autoConnect, initSession } from './obd/session';
import { drawStatus, initStatus } from './obd/status';
import { initTransport } from './obd/transport';
import { drawSync, initSync, startSync } from './sync/sync';

export function start() {
  initTransport();
  initRouter();
  initSession();
  initLogger();
  initTrips();
  initFaults();
  initTools();
  initStatus();
  initRender();
  initLook();
  initSettings();
  initSync();
  initBackground();
  initTransfer();
  initCarScanner();
  initAutoCheck();
  initDemo();
  initForms();
  initLinks();
  initDom();
  setTimeout(autoConnect, 900);
  drawTrips();
  drawCustomSensors();
  showKnown();
  readBackground();
  drawSync();
  if (native && native.scale) {
    native.scale(String(cfg.scale));
  }
  if ((native || store.get('sk', '') || /[#&]k=[0-9a-f]{32}/.test(location.hash)) && app.mode === 'demo') {
    app.values = {};
    app.history = {};
    app.mode = 'off';
  }
  if (isViewer) {
    document.body.classList.add('view');
  }
  if (isViewer && !store.get('dtc', null)) {
    $('eS').textContent = "Android ще не надіслав перевірку. Результат з'явиться тут сам після поїздки.";
  }
  saveGarage();
  drawStatus();
  startSync().then(() => openLink(location.hash));
  const st = store.get('tab', 'car');
  navigate(TABS.some((n) => n[0] === st) ? st : 'car');
  setInterval(() => {
    updateOdometer();
    checkFuel();
  }, 60000);
  setTimeout(checkFuel, 3000);
  setInterval(() => {
    if (app.mode === 'demo') {
      demo();
    }
    derive();
    watch();
    measureAcceleration();
    if (!document.hidden) {
      render();
    }
  }, 300);
  setInterval(tick, 1000);
  setInterval(recordLive, 5000);
  drawDiagnosis();
  setInterval(() => !document.hidden && drawDiagnosis(), 3000);
  void checkUpdate();
  // просимо браузер не стирати дані, коли бракує місця
  void navigator.storage?.persist?.();
  addEventListener('resize', () => render(true));
}

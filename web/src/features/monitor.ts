import { $, toast } from '../app/dom';
import { native } from '../app/platform';
import { app, cfg, formatValue, isBurning, lastSummary, store, value } from '../app/state';
import { sensorById } from '../core/sensors';

export function beep() {
  if (!+cfg.snd || !app.audio) {
    return;
  }
  try {
    app.audio.resume();
    [0, 0.25, 0.5].forEach((d) => {
      const o = app.audio.createOscillator();
      const g = app.audio.createGain();
      g.gain.value = 0.2;
      o.frequency.value = 880;
      o.connect(g).connect(app.audio.destination);
      o.start(app.audio.currentTime + d);
      o.stop(app.audio.currentTime + d + 0.14);
    });
  } catch {}
}

export function watch() {
  if (app.mode === 'on') {
    const d = value('dist');
    const s = value('soot');
    if (d != null) {
      const prev = app.lastDistance ?? store.get('lastDist', null);
      if (prev != null && prev > 30 && d < prev - 25) {
        app.burns.unshift({
          t: Date.now(),
          km: Math.round(prev),
        });
        app.burns = app.burns.slice(0, 60);
        store.set('regs', app.burns);
        app.burnsKey = '';
      }
      if (app.lastDistance !== d) {
        app.lastDistance = d;
        store.set('lastDist', d);
        if (native && native.plan) {
          native.setDist(Math.round(d));
        }
      }
    }
    if (s != null && Date.now() - app.lastSootAt > 900000) {
      app.lastSootAt = Date.now();
      app.sootHistory.push({
        t: Date.now(),
        v: Math.round(s),
      });
      app.sootHistory = app.sootHistory.slice(-300);
      store.set('snaps', app.sootHistory);
      app.burnsKey = '';
    }
    if (Date.now() - app.lastSavedAt > 60000) {
      const o = lastSummary();
      if (o) {
        app.lastSavedAt = Date.now();
        store.set('last', o);
      }
    }
  }
  let k = '';
  let m = '';
  if (value('cool') > 108) {
    k = 'hot';
    m = 'Перегрів двигуна: ' + Math.round(value('cool')) + ' °C. Зупинись безпечно й заглуши.';
  } else if (isBurning()) {
    k = 'reg';
    m = 'Йде регенерація DPF. Не глуши двигун, їдь рівно.';
  } else if (app.mode === 'on' && value('rpm') > 400 && value('volt') < 12.2) {
    k = 'v';
    m = 'Генератор не заряджає: ' + formatValue(sensorById('volt'), value('volt')) + ' В';
  }
  if (k !== app.alertKey) {
    if (k) {
      beep();
    } else if (app.alertKey === 'reg' && app.mode === 'on') {
      toast(
        value('rpm') > 300
          ? 'Регенерація завершилась або зупинилась'
          : 'Двигун заглушено під час регенерації',
      );
    }
    app.alertKey = k;
  }
  $('alert').hidden = !k;
  $('alert').textContent = m;
}

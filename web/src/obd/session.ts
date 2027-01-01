import { fullPlan } from '../features/background';
import { hasGarage, updateGarage } from '../garage/model';
import { $, closeSheet, openSheet, sleep, toast } from '../app/dom';
import { browser, hasSerial, native } from '../app/platform';
import { render } from '../app/render';
import { app, cfg, newTrip, putValue, store } from '../app/state';
import { escapeHtml } from '../core/format';
import { SENSORS } from '../core/sensors';
import { finishLog } from '../features/logger';
import { drawAdapter } from '../features/tools';
import { endTrip } from '../features/trips';
import { askPid, parseFrames } from './protocol';
import { drawStatus, explainMissingPort, explainBlockedBluetooth } from './status';
import { exclusive, knownPorts, openBle, openNative, openSerial, sendCommand } from './transport';

export async function autoConnect() {
  if (!cfg.auto || app.connecting || app.link || app.manualDisconnect || document.hidden || !$('sh').hidden) {
    return;
  }
  if (native) {
    connect('nat', true);
  } else if (browser.serial && hasSerial() && (await knownPorts()).length) {
    connect('spp', true);
  }
}

export async function connect(kind: string, quiet = false) {
  if (app.connecting) {
    if (!quiet) {
      toast('Уже підключаюсь…');
    }
    return;
  }
  app.connecting = 1;
  try {
    await openSession(kind, quiet);
  } finally {
    app.connecting = 0;
  }
}

export async function openSession(kind: string, quiet: boolean) {
  if (!quiet) {
    closeSheet();
    app.manualDisconnect = 0;
  }
  try {
    app.audio ??= new (window.AudioContext || (window as any).webkitAudioContext)();
  } catch {}
  try {
    drawStatus('off', 'Підключаюсь…', native ? 'Шукаю V-LINK' : 'Обери адаптер у списку');
    app.link = await (kind === 'nat'
      ? openNative()
      : kind === 'spp' || kind === 'new' || kind === 'any'
        ? openSerial(kind === 'any' ? 'any' : kind === 'new')
        : openBle(kind === 'all'));
  } catch (e) {
    app.link = null;
    drawStatus();
    if (quiet) {
      return;
    }
    if (e.name === 'NotFoundError') {
      if (/^(spp|new|any)$/.test(kind)) {
        return explainMissingPort();
      } else {
        return toast('Адаптер не вибрано');
      }
    }
    if (e.name === 'SecurityError') {
      return explainBlockedBluetooth();
    }
    return openSheet(
      `<h1>Не вдалося підключитись</h1><p>${escapeHtml(e.message)}</p><button class="btn pri w" data-x>Зрозуміло</button>`,
    );
  }
  try {
    drawStatus('off', 'Адаптер знайдено', 'Запускаю обмін з авто');
    await exclusive(async () => {
      try {
        app.adapter.ver = (await sendCommand('ATZ', 5000)).replace(/ATZ|[\r\n]/g, ' ').trim();
      } catch {
        app.adapter.ver = (await sendCommand('ATI', 4000)).trim();
      }
      for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH1', 'ATCAF1', 'ATAT1', 'ATSP6', 'ATSH7E0']) {
        await sendCommand(c);
      }
      let a = await sendCommand('0100', 6000);
      if (!parseFrames(a).length) {
        await sendCommand('ATSP0');
        await sendCommand('ATSH7DF').catch(() => {});
        a = await sendCommand('0100', 15000);
        app.protocol = (await sendCommand('ATDPN')).replace(/[^0-9A-F]/gi, '').slice(-1);
      }
      if (!parseFrames(a).length) {
        throw Error('Адаптер працює, але авто мовчить. Увімкни запалювання і спробуй ще раз.');
      }
      if (!'68'.includes(app.protocol)) {
        throw Error('Протокол цього авто не підтримується.');
      }
      await sendCommand('ATSH7E0');
      app.adapter.name = app.link.name;
      app.adapter.proto = app.protocol;
      const sup = new Set<number>();
      for (const base of [0, 32, 64, 96, 128, 160]) {
        const b = await askPid('01' + base.toString(16).padStart(2, '0').toUpperCase());
        if (!b) {
          break;
        }
        b.slice(0, 4).forEach((x, i) => {
          for (let j = 0; j < 8; j++) {
            if (x & (128 >> j)) {
              sup.add(base + i * 8 + j + 1);
            }
          }
        });
        if (!sup.has(base + 32)) {
          break;
        }
      }
      app.adapter.sup = sup;
      app.chosenPids = {};
      let told = 0;
      for (const s of SENSORS) {
        for (const c of s.c) {
          if (c === 'ATRV') {
            app.chosenPids[s.id] = c;
            break;
          }
          if (c.startsWith('01')) {
            if (sup.has(parseInt(c.slice(2), 16))) {
              if (s.x) {
                const b = await askPid(c).catch(() => null);
                let v;
                try {
                  v = b && s.f(b, c);
                } catch {}
                if (v == null || !isFinite(v)) {
                  continue;
                }
              }
              app.chosenPids[s.id] = c;
              break;
            }
            continue;
          }
          if (s.x && !told) {
            told = 1;
            drawStatus('off', 'Адаптер знайдено', 'Шукаю всі датчики…');
          }
          const b = await askPid(c).catch(() => null);
          if (b) {
            if (s.x) {
              let v;
              try {
                v = s.f(b, c);
              } catch {}
              if (v == null || !isFinite(v) || v < s.lo || v > s.hi) {
                continue;
              }
            }
            app.chosenPids[s.id] = c;
            break;
          }
        }
      }
      const vb = await askPid('0902', 4000).catch(() => null);
      if (vb) {
        app.adapter.vin = String.fromCharCode(...vb.filter((x) => x > 31)).slice(-17);
        const vin = app.adapter.vin;
        if (/^[A-HJ-NPR-Z0-9]{17}$/.test(vin) && hasGarage() && !app.garage.car.vin) {
          updateGarage((g) => (g.car = { ...g.car, vin }));
        }
      }
    });
    app.values = {};
    app.history = {};
    app.mode = 'on';
    app.trip = newTrip();
    app.lastDistance = null;
    app.lastSootAt = 0;
    finishLog();
    app.faults = null;
    $('errs').innerHTML = '';
    $('clr').hidden = true;
    drawStatus();
    drawAdapter();
    render(true);
    poll(++app.pollId);
    keepAwake();
    if (native && native.plan) {
      const p = [...new Set(Object.values(app.chosenPids))].filter((c) => c !== 'ATRV');
      store.set('plan', p);
      native.plan(JSON.stringify(fullPlan()));
    }
    toast('Підключено. Датчиків: ' + Object.keys(app.chosenPids).length);
  } catch (e) {
    const l = app.link;
    app.link = null;
    try {
      await l?.close();
    } catch {}
    if (quiet) {
      return drawStatus();
    }
    app.mode = app.hasBackground || native || app.syncKey ? 'off' : 'demo';
    drawStatus();
    openSheet(
      `<h1>Не вдалося підключитись</h1><p>${escapeHtml(e.message)}</p><p class="mut">Перевір, чи закриті Car Scanner і OPL Monitor: адаптер тримає лише одне з'єднання.</p><button class="btn pri w" data-x>Зрозуміло</button>`,
    );
  }
}

export const keepAwake = () => {
  native?.keep(app.mode === 'on');
  if (app.mode === 'on' && !document.hidden) {
    navigator.wakeLock?.request('screen').catch(() => {});
  }
};

export function connectionLost() {
  if (!app.link) {
    return;
  }
  app.link = null;
  app.pollId++;
  app.pending = null;
  if (app.mode !== 'on') {
    return;
  }
  endTrip(true);
  finishLog();
  app.mode = 'off';
  drawStatus();
  keepAwake();
  render(true);
  if (!app.manualDisconnect) {
    toast("Зв'язок з адаптером втрачено");
  }
}

/** Після стількох мовчань датчик питаємо рідше, а якщо мовчать усі — вважаємо зв'язок втраченим. */
const SLOW_AFTER = 2;
const LOST_AFTER = 5;

export async function poll(me: number) {
  const due: Record<string, number> = {};
  const bad: Record<string, number> = {};
  while (me === app.pollId && app.link) {
    if (app.pollPaused) {
      await sleep(200);
      continue;
    }
    const now = Date.now();
    const act = SENSORS.filter((s) => app.chosenPids[s.id]).sort(
      (a, b) => (due[a.id] || 0) - (due[b.id] || 0),
    );
    const s = act[0];
    if (!s) {
      await sleep(500);
      continue;
    }
    if ((due[s.id] || 0) > now) {
      await sleep(Math.min(200, due[s.id] - now));
      continue;
    }
    const see =
      (app.tab === 'dpf' && s.g === 'DPF') ||
      app.tab === 'data' ||
      app.openSensorId === s.id ||
      cfg.fav.includes(s.id);
    const gap = s.x
      ? app.openSensorId === s.id
        ? 300
        : see
          ? s.pr === 3
            ? 15000
            : 2500
          : 40000
      : [0, 150, 1500, 12000][app.tab === 'dpf' && s.g === 'DPF' ? 1 : s.pr];
    try {
      const c = app.chosenPids[s.id];
      if (c === 'ATRV') {
        const v = parseFloat((await exclusive(() => sendCommand(c))).match(/\d+\.\d+/)?.[0]);
        putValue(s.id, v);
      } else {
        const b = await exclusive(() => askPid(c));
        if (b) {
          for (const z of act) {
            if (app.chosenPids[z.id] === c) {
              putValue(z.id, z.f(b, c));
              bad[z.id] = 0;
              if (z !== s) {
                due[z.id] = Date.now() + (z.x ? 2500 : 1500);
              }
            }
          }
        }
        if (!b) {
          bad[s.id] = (bad[s.id] || 0) + 1;
        }
      }
    } catch {
      bad[s.id] = (bad[s.id] || 0) + 1;
    }
    due[s.id] = Date.now() + gap * (bad[s.id] >= SLOW_AFTER ? 20 : 1);
    if (
      me === app.pollId &&
      app.link &&
      SENSORS.every((s) => !app.values[s.id] || Date.now() - app.values[s.id].t > 20000) &&
      Object.values(bad).some((x) => x >= LOST_AFTER)
    ) {
      const l = app.link;
      connectionLost();
      try {
        l.close();
      } catch {}
    }
  }
}

export function initSession() {
  setInterval(autoConnect, 20000);
  document.addEventListener('visibilitychange', keepAwake);
}

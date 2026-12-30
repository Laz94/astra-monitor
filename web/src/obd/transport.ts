import { sleep, toast } from '../app/dom';
import { browser, native } from '../app/platform';
import { app } from '../app/state';
import { decoder, encoder } from '../core/bytes';
import { readBackground } from '../features/background';
import { autoConnect, connectionLost } from './session';
import { drawStatus } from './status';

export const SERVICE_IDS = [
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '000018f0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
];

export const receive = (s: string) => {
  app.buffer += s.replace(/\0/g, '');
  if (app.buffer.includes('>')) {
    const r = app.buffer.slice(0, app.buffer.indexOf('>'));
    app.buffer = '';
    app.pending?.(r);
  }
};

export const NAME_PREFIXES = [
  'IOS-V',
  'iOS-V',
  'Android-V',
  'V-LINK',
  'V-Link',
  'VLINK',
  'Vlink',
  'vLink',
  'Vgate',
  'VGATE',
  'vGate',
  'OBD',
  'Obd',
  'obd',
  'ELM',
  'Elm',
  'elm',
  'VEEPEAK',
  'Veepeak',
  'Viecar',
  'VIECAR',
  'LELink',
  'Carista',
  'KONNWEI',
];

export async function openBle(all) {
  const d = await browser.bluetooth.requestDevice(
    all
      ? {
          acceptAllDevices: true,
          optionalServices: SERVICE_IDS,
        }
      : {
          filters: [
            ...NAME_PREFIXES.map((namePrefix) => ({
              namePrefix,
            })),
            ...SERVICE_IDS.map((u) => ({
              services: [u],
            })),
          ],
          optionalServices: SERVICE_IDS,
        },
  );
  const g = await d.gatt.connect();
  let wr;
  let nt;
  for (const u of SERVICE_IDS) {
    let sv;
    try {
      sv = await g.getPrimaryService(u);
    } catch {
      continue;
    }
    const cs = await sv.getCharacteristics();
    nt = cs.find((c) => c.properties.notify || c.properties.indicate);
    wr = cs.find((c) => c.properties.writeWithoutResponse || c.properties.write);
    if (nt && wr) {
      break;
    }
  }
  if (!nt || !wr) {
    g.disconnect();
    throw Error('Це не схоже на ELM327 з Bluetooth LE. Обери пристрій IOS-Vlink, OBDII або подібний.');
  }
  nt.addEventListener('characteristicvaluechanged', (e) => receive(decoder.decode(e.target.value)));
  await nt.startNotifications();
  d.addEventListener('gattserverdisconnected', () => connectionLost());
  return {
    name: d.name || 'ELM327',
    async write(s) {
      const a = encoder.encode(s);
      for (let i = 0; i < a.length; i += 20) {
        const p = a.slice(i, i + 20);
        if (wr.properties.writeWithoutResponse && wr.writeValueWithoutResponse) {
          await wr.writeValueWithoutResponse(p);
        } else {
          await (wr.writeValueWithResponse ? wr.writeValueWithResponse(p) : wr.writeValue(p));
        }
      }
    },
    close() {
      g.disconnect();
    },
  };
}

export const SPP_UUID = '00001101-0000-1000-8000-00805f9b34fb';

export async function openNative() {
  let ok;
  let no;
  let shut = false;
  const p = new Promise((a, b) => {
    ok = a;
    no = b;
  });
  app.nativeListener = {
    open: ok,
    fail: (m) => no(Error(m)),
    data: receive,
    close() {
      no(Error("Зв'язок перервано"));
      if (!shut) {
        connectionLost();
      }
    },
  };
  native.connect();
  const name = await p;
  return {
    name,
    write: async (x) => native.write(x),
    close() {
      shut = true;
      native.close();
    },
  };
}

export const knownPorts = async () => {
  try {
    return (await browser.serial.getPorts()).filter((p) => {
      const u = p.getInfo?.().bluetoothServiceClassId;
      return u == null || String(u).toLowerCase() === SPP_UUID || u === 4353;
    });
  } catch {
    return [];
  }
};

export async function openSerial(pickNew) {
  let p = pickNew ? null : (await knownPorts())[0];
  if (!p) {
    p = await browser.serial.requestPort(
      pickNew === 'any'
        ? {
            allowedBluetoothServiceClassIds: [SPP_UUID],
          }
        : {
            allowedBluetoothServiceClassIds: [SPP_UUID],
            filters: [
              {
                bluetoothServiceClassId: SPP_UUID,
              },
            ],
          },
    );
  }
  drawStatus('off', 'Підключаюсь…', "З'єднуюсь з адаптером");
  for (let n = 0; ; n++) {
    try {
      await p.open({
        baudRate: 38400,
        bufferSize: 4096,
      });
      break;
    } catch (e) {
      if (e.name === 'InvalidStateError' && p.readable) {
        break;
      }
      if (n >= 2) {
        throw Error(
          "Адаптер не відкрився. Закрий Car Scanner і OPL Monitor, перевір, що V-LINK спарений у налаштуваннях Bluetooth, і що він вставлений у роз'єм.",
          { cause: e },
        );
      }
      await sleep(900);
    }
  }
  const wr = p.writable.getWriter();
  const rd = p.readable.getReader();
  let shut = false;
  const reading = (async () => {
    try {
      while (true) {
        const { value, done } = await rd.read();
        if (done) {
          break;
        }
        receive(decoder.decode(value));
      }
    } catch {
    } finally {
      try {
        rd.releaseLock();
      } catch {}
    }
    if (!shut) {
      connectionLost();
      try {
        wr.releaseLock();
      } catch {}
      p.close().catch(() => {});
    }
  })();
  return {
    name: 'V-LINK (Bluetooth)',
    write: (x) => wr.write(encoder.encode(x)),
    async close() {
      shut = true;
      try {
        await rd.cancel();
      } catch {}
      await reading;
      try {
        wr.releaseLock();
      } catch {}
      try {
        await p.close();
      } catch {}
    },
  };
}

export async function sendCommand(cmd: string, ms = 3000): Promise<string> {
  if (!app.link) {
    throw Error("Немає зв'язку");
  }
  app.buffer = '';
  const p = new Promise<string>((ok, no) => {
    const t = setTimeout(() => {
      app.pending = null;
      no(Error('Адаптер не відповів'));
    }, ms);
    app.pending = (r) => {
      clearTimeout(t);
      app.pending = null;
      ok(r);
    };
  });
  p.catch(() => {});
  await app.link.write(cmd + '\r');
  return p;
}

/** Адаптер відповідає на одну команду за раз, тож усі розмови з ним стають у чергу. */
export const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
  const r = app.queue.then(fn, fn);
  app.queue = r.catch(() => {});
  return r;
};

export function initTransport() {
  window.amN = (t, d) => {
    if (t === 'toast') {
      toast(d);
    } else if (t === 'resume') {
      readBackground();
      setTimeout(readBackground, 2500);
      setTimeout(autoConnect, 600);
    } else {
      app.nativeListener?.[t]?.(d);
    }
  };
}

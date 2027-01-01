import { drawStatus } from '../obd/status';
import { $, closeSheet, copyText, openSheet, toast } from '../app/dom';
import { browser, isViewer, native } from '../app/platform';
import { app, cfg, liveSnapshot, store, type Socket } from '../app/state';
import { randomHex } from '../core/bytes';
import { cipherOf, open, seal, topicOf } from '../core/crypto';
import { dateTime } from '../core/format';
import {
  BROKERS,
  PacketReader,
  PacketType,
  connectPacket,
  pingPacket,
  publishPacket,
  subscribePacket,
} from '../core/mqtt';
import { absorb } from '../features/background';
import { faultHistory } from '../features/faults';
import { importedDays } from '../features/recorder';
import { hasGarage } from '../garage/model';

/**
 * Обмін між телефонами без акаунтів і власного сервера.
 *
 * Кожен пристрій пише у свою гілку теми й читає всі. Через публічні MQTT-сервери йде
 * лише шифротекст AES-256-GCM. Ключ є тільки в телефонах: він народжується на Android
 * і переходить на iPhone в частині адреси після `#`, яку браузер нікуди не надсилає.
 */
const PUSH_EVERY = 55_000;
const PING_EVERY = 20_000;
const HOME = 'https://laz94.github.io/astra-monitor/';

/** Теми, у яких є збережені на серверах дані. Потрібні, щоб їх стерти. */
const seenTopics = new Set<string>();

export const syncEnabled = (): boolean => !store.get('syncOff', 0);

export async function startSync(): Promise<void> {
  const fromLink = location.hash.match(/[#&]k=([0-9a-f]{32})/)?.[1];
  app.syncKey = fromLink ?? store.get('sk', '');
  if (fromLink) store.set('syncOff', 0);
  if (!app.syncKey && native) app.syncKey = randomHex(16);
  if (app.syncKey) store.set('sk', app.syncKey);
  native?.voice?.(!!+cfg.snd);
  await applyKey();
  if (fromLink) suggestHomeScreen();
}

/** Під'єднує обмін із поточним ключем або повністю вимикає його, разом із фоновою передачею. */
async function applyKey(): Promise<void> {
  disconnect();
  const active = !!app.syncKey && syncEnabled() && window.isSecureContext;
  native?.setSync?.(active ? app.syncKey : '');
  app.cipherKey = null;
  if (active) {
    app.topic = await topicOf(app.syncKey);
    app.cipherKey = await cipherOf(app.syncKey);
    app.sockets = BROKERS.map((url) => ({ url, ready: false, ws: null }));
    app.sockets.forEach(dial);
  }
  drawStatus();
  drawSync();
}

function disconnect(): void {
  for (const s of app.sockets) {
    s.ready = false;
    const ws = s.ws;
    s.ws = null;
    ws?.close();
  }
}

function dial(s: Socket): void {
  const busy = s.ws && s.ws.readyState < WebSocket.CLOSING;
  if (!app.cipherKey || document.hidden || busy) return;
  s.ready = false;
  let ws: WebSocket;
  try {
    ws = s.ws = new WebSocket(s.url, 'mqtt');
  } catch {
    return;
  }
  const reader = new PacketReader();
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => ws.send(connectPacket('am' + randomHex(8)));
  ws.onclose = () => {
    if (s.ws !== ws) return;
    s.ready = false;
    drawSync();
  };
  ws.onmessage = (e) => {
    for (const p of reader.push(new Uint8Array(e.data))) {
      if (p.type === PacketType.Publish) {
        void receive(p.topic, p.payload);
      } else if (p.type === PacketType.Connack) {
        if (p.code) return ws.close();
        s.ready = true;
        ws.send(subscribePacket(app.topic + '+'));
        drawSync();
        setTimeout(() => {
          void publishState(true);
          void publishGarage();
          void publishHistory();
        }, 1500);
      }
    }
  };
}

const redial = (): void => {
  disconnect();
  app.sockets.forEach(dial);
};

async function receive(topic: string, payload: Uint8Array<ArrayBuffer>): Promise<void> {
  if (!app.cipherKey || !payload.length) return;
  let data: any;
  try {
    data = await open(app.cipherKey, payload);
  } catch {
    return; // чужі або пошкоджені дані на публічному сервері
  }
  seenTopics.add(topic);
  app.receivedAt = Date.now();
  store.set('syncT', app.receivedAt);
  absorb(data);
  drawSync();
}

/** Випадковий ідентифікатор цього телефона в темі. Не пов'язаний ні з людиною, ні з пристроєм. */
export function deviceId(): string {
  let id = store.get('dev', '');
  if (!id) store.set('dev', (id = randomHex(4)));
  return id;
}

const readySockets = () => app.sockets.filter((s) => s.ready && s.ws?.readyState === WebSocket.OPEN);

async function publish(branch: string, data: unknown): Promise<void> {
  if (!app.cipherKey) return;
  const topic = app.topic + deviceId() + branch;
  seenTopics.add(topic);
  const message = publishPacket(topic, await seal(app.cipherKey, data));
  readySockets().forEach((s) => s.ws!.send(message));
}

/** Стан авто й поїздки. Телефон, який лише дивиться, їх не надсилає. */
export async function publishState(force = false): Promise<void> {
  if (isViewer || !readySockets().length || (!force && Date.now() - app.sentAt < PUSH_EVERY)) return;
  if (app.mode === 'on') {
    const live = liveSnapshot();
    if (live) store.set('full', live);
  }
  const last = store.get('full', null);
  const cut = store.get('cut', 0);
  if (!last && !app.trips.length && !cut) return;
  app.sentAt = Date.now();
  await publish('', {
    v: 1,
    cut,
    regs: app.burns,
    snaps: app.sootHistory,
    trips: app.trips,
    dtc: store.get('dtc', null),
    last,
  });
}

/** Історія, додана з файлу, й список колишніх помилок. */
export async function publishHistory(): Promise<void> {
  const days = importedDays();
  const faults = faultHistory();
  if (isViewer || !readySockets().length || !(faults.length || Object.keys(days).length)) return;
  await publish('h', { v: 1, h: { days, faults } });
}

export async function publishGarage(): Promise<void> {
  if (!hasGarage() || !readySockets().length) return;
  await publish('g', { v: 1, by: deviceId(), g: app.garage });
}

export const reconnect = (): void => {
  if (!app.cipherKey) return;
  toast('Оновлюю…');
  redial();
};

export const shareLink = (): string => `${HOME}#k=${app.syncKey}`;

export function drawSync(): void {
  const box = $('syn');
  if (!app.syncKey) {
    box.innerHTML =
      '<p class="mut sm" style="margin-top:0">На Android відкрий Astra Монітор: Ще → Налаштування → «Показати на iPhone». Наведи камеру цього телефона на QR-код.</p>';
    return;
  }
  const enabled = syncEnabled();
  const connected = readySockets().length > 0;
  const received = store.get('syncT', 0);
  const check = store.get('gEq', null);
  const status = !enabled
    ? 'Обмін вимкнено. Дані лишаються тільки в цьому телефоні.'
    : connected
      ? 'Обмін працює.'
      : "Немає зв'язку з сервером обміну. Програма працює далі, дані передадуться пізніше.";
  const compared = check?.ok
    ? `Гараж звірено з іншим телефоном: усе однакове. Витрат: ${app.garage.expenses.length}, записів сервісу: ${app.garage.services.length}`
    : 'Гараж ще оновлюється на іншому телефоні';
  box.innerHTML = `<p class="sm ${enabled && connected ? 'ok' : 'mut'}" style="margin-top:0">${status}${enabled && isViewer && received ? ` Отримано ${dateTime(received)}.` : ''}</p>
    ${enabled && check && hasGarage() ? `<p class="sm ${check.ok ? 'ok' : 'mut'}">${compared} (${dateTime(check.t)}).</p>` : ''}
    ${enabled ? `<button class="btn ${native ? 'pri ' : ''}w" id="syQ">${native ? 'Показати на iPhone' : 'Додати ще телефон'}</button>` : ''}
    <button class="btn w" id="syP">Приватність</button>`;
  if (enabled) $('syQ').onclick = openQr;
  $('syP').onclick = openPrivacy;
}

async function openQr(): Promise<void> {
  openSheet(
    `<div class="row"><h1>Дані на iPhone</h1><button class="btn" data-x>Закрити</button></div><ol class="steps"><li>Наведи камеру iPhone на код і відкрий посилання.</li><li>Поділитися → <b>На екран «Початок»</b> → Додати.</li></ol><div id="qr" class="qr"></div><p class="mut sm">Більше нічого робити не треба. Код відкриває дані твого авто, тож показуй його лише своїм.</p><button class="btn w" id="syK">Скопіювати посилання</button>`,
  );
  $('syK').onclick = () => copyText(shareLink());
  const { default: qrcode } = await import('qrcode-generator');
  const code = qrcode(0, 'M');
  code.addData(shareLink());
  code.make();
  if ($('qr')) $('qr').innerHTML = code.createSvgTag({ scalable: true, margin: 2 });
}

export function openPrivacy(): void {
  const enabled = syncEnabled();
  openSheet(`<div class="row"><h1>Приватність</h1><button class="btn" data-x>Закрити</button></div>
    <div class="grp" style="margin-top:14px">
      <div class="li"><span>Де лежать дані<small>Лише в твоїх телефонах. Акаунтів, реклами й статистики немає.</small></span></div>
      <div class="li"><span>Обмін між телефонами<small>Через публічні сервери йде лише шифротекст AES-256. Сервер бачить час, розмір і твою IP-адресу, але не вміст.</small></span></div>
      <div class="li"><span>Claude, Google, Allegro<small>Відкриваються, лише коли сам натиснеш. Що передається, видно перед відправкою.</small></span></div>
    </div>
    <button class="btn w" id="pvT">${enabled ? 'Вимкнути обмін між телефонами' : 'Увімкнути обмін між телефонами'}</button>
    ${enabled ? `<button class="btn w bad" id="pvR">${isViewer ? "Від'єднати цей телефон" : 'Стерти дані на серверах і змінити ключ'}</button><p class="mut sm">${isViewer ? 'Дані автомобіля зникнуть із цього телефона.' : 'Старий QR-код і посилання перестануть працювати. iPhone треба буде під’єднати новим кодом. Дані в телефонах лишаться.'}</p>` : ''}`);
  $('pvT').onclick = async () => {
    store.set('syncOff', enabled ? 1 : 0);
    if (enabled && !isViewer) await wipeServers();
    await applyKey();
    closeSheet();
    toast(enabled ? 'Обмін вимкнено' : 'Обмін увімкнено');
  };
  if (!enabled) return;
  $('pvR').onclick = async (e: Event) => {
    const button = e.currentTarget as HTMLButtonElement;
    if (!button.dataset.sure) {
      button.dataset.sure = '1';
      button.textContent = 'Натисни ще раз, щоб підтвердити';
      return;
    }
    if (isViewer) return forgetThisPhone();
    const erased = await wipeServers();
    app.syncKey = randomHex(16);
    store.set('sk', app.syncKey);
    store.set('gEq', null);
    await applyKey();
    closeSheet();
    toast(
      erased ? 'Ключ змінено, старі дані стерто' : 'Ключ змінено. Старі дані на сервері лишились нечитними',
    );
  };
}

/** Порожня публікація з retain прибирає збережене повідомлення. Повертає, чи був зв'язок. */
async function wipeServers(): Promise<boolean> {
  native?.setSync?.('');
  const targets = readySockets();
  if (!targets.length) return false;
  for (const branch of ['', 'g', 'h']) seenTopics.add(app.topic + deviceId() + branch);
  for (const branch of ['bg', 'bgr']) seenTopics.add(app.topic + branch);
  for (const topic of seenTopics) {
    targets.forEach((s) => s.ws!.send(publishPacket(topic, new Uint8Array(0))));
  }
  seenTopics.clear();
  await new Promise((r) => setTimeout(r, 600));
  return true;
}

function forgetThisPhone(): void {
  disconnect();
  Object.keys(localStorage)
    .filter((k) => k.startsWith('am_'))
    .forEach((k) => localStorage.removeItem(k));
  location.replace(location.pathname);
}

function suggestHomeScreen(): void {
  const installed = browser.standalone || matchMedia('(display-mode:standalone)').matches;
  if (!isViewer || installed || store.get('ico', 0)) return;
  store.set('ico', 1);
  openSheet(
    '<h1>Телефон під\'єднано</h1><p>Щоб мати їх на головному екрані, у Safari натисни <b>Поділитися</b> → <b>На екран «Початок»</b> → <b>Додати</b>.</p><p class="mut sm">Іконку додавай саме з цієї сторінки: ключ до даних у її адресі.</p><button class="btn pri w" data-x>Зрозуміло</button>',
  );
}

export function initSync(): void {
  setInterval(() => {
    if (!app.cipherKey || document.hidden) return;
    for (const s of app.sockets) {
      if (s.ready && s.ws?.readyState === WebSocket.OPEN) s.ws.send(pingPacket());
      else dial(s);
    }
    if (app.mode === 'on') void publishState();
  }, PING_EVERY);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && app.cipherKey) redial();
  });
}

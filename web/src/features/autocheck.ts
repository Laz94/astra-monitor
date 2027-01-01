import { $, copyText, toast } from '../app/dom';
import { native } from '../app/platform';
import { app, formatValue, store, value } from '../app/state';
import { toHex } from '../core/bytes';
import { SCAN_SIZE, addAnswer, isDue, mergeNative, scanCode, type Discovery } from '../core/discovery';
import { dateTime } from '../core/format';
import { SENSORS } from '../core/sensors';
import { askPid } from '../obd/protocol';
import { exclusive } from '../obd/transport';
import { autoScanFaults, autoScanModules, modulesCheckedAt } from './faults';
import { startLog } from './logger';
import { probeDpf } from './tools';

/**
 * Усе, що колись вимагало кнопок, після підключення робиться саме: журнал, помилки двигуна
 * й інших блоків, коди DPF і пошук прихованих даних. Лише читання.
 */
const SETTLE_MS = 6000;
const STEP_MS = 600;
const SAVE_EVERY = 25;
const DAY = 86_400_000;

let session = 0;
let since = 0;
let checked = false;
let busy = false;

/** Результат старих версій був списком пар. */
function load(): Discovery {
  const saved = store.get('found', null);
  if (!saved) return { at: 0, t: 0, r: {} };
  if (Array.isArray(saved.r)) return { at: 0, t: 0, r: Object.fromEntries(saved.r) };
  return saved;
}
let discovery = load();

const standing = () => app.values.speed && value('speed') === 0;

async function explore(): Promise<void> {
  if (!isDue(discovery, Date.now())) return;
  const code = scanCode(discovery.at >= SCAN_SIZE ? 0 : discovery.at);
  let bytes: number[] | null;
  try {
    bytes = await exclusive(() => askPid(code));
  } catch {
    return; // зв'язок пропав: цей код спитаємо наступного разу
  }
  discovery = addAnswer(
    discovery,
    bytes?.length ? toHex(new Uint8Array(bytes)).toUpperCase() : null,
    Date.now(),
  );
  if (discovery.at % SAVE_EVERY === 0 || discovery.at === SCAN_SIZE) store.set('found', discovery);
}

async function step(): Promise<void> {
  if (app.mode !== 'on' || !app.link || app.pollPaused || busy) return;
  if (session !== app.pollId) {
    session = app.pollId;
    since = Date.now();
    checked = false;
  }
  if (Date.now() - since < SETTLE_MS) return;
  startLog();
  if (!standing()) return;
  busy = true;
  try {
    if (!checked) {
      checked = true;
      await autoScanFaults();
      await probeDpf();
      if (Date.now() - modulesCheckedAt() > DAY && standing()) await autoScanModules();
    } else await explore();
  } catch {
    // обрив зв'язку: перевірки повторяться після наступного підключення
  }
  busy = false;
}

export function drawDiscovery(): void {
  if (native?.found) discovery = mergeNative(discovery, native.found());
  const count = Object.keys(discovery.r).length;
  const share = Math.floor((discovery.at / SCAN_SIZE) * 100);
  $('scT').textContent =
    (discovery.at >= SCAN_SIZE ? `Перевірено все ${dateTime(discovery.t)}.` : `Перевірено ${share} %.`) +
    ` Знайдено кодів: ${count}.`;
}

export function initAutoCheck(): void {
  drawDiscovery();
  setInterval(() => void step(), STEP_MS);
  setInterval(() => !document.hidden && drawDiscovery(), 5000);
  $('scC').onclick = () => {
    const codes = Object.entries(discovery.r).sort(([a], [b]) => (a < b ? -1 : 1));
    if (!codes.length) return toast('Ще нічого не знайдено');
    const now = SENSORS.filter((s) => app.values[s.id]).map(
      (s) => `${s.n}: ${formatValue(s, value(s.id))} ${s.u}`,
    );
    copyText(
      `Astra Монітор, знайдені коди\n${codes.map((x) => x.join(' ')).join('\n')}\n\nПоказники:\n${now.join('\n')}`,
    );
  };
}

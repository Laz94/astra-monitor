import { $ } from '../app/dom';
import { formatValue, store } from '../app/state';
import {
  monitorName,
  readChecksums,
  readCounters,
  readTests,
  readTexts,
  supportedIds,
  type EcuTest,
  type MonitorCounters,
} from '../core/ecu';
import { dateTime, escapeHtml, thousands } from '../core/format';
import { matchReply } from '../core/isotp';
import { SENSORS } from '../core/sensors';
import { askPid, parseFrames } from '../obd/protocol';
import { sendCommand } from '../obd/transport';

/** Усе, що блок двигуна розповідає про себе: ідентифікатори, лічильники, внутрішні тести. */
export interface EcuReport {
  t: number;
  vin?: string;
  name?: string;
  calibrations: string[];
  checksums: string[];
  counters?: MonitorCounters;
  tests: EcuTest[];
}

const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');

/** Обходить маски підтримки XX00, XX20, XX40… */
async function supportedBy(ask: (base: number) => Promise<number[] | null>): Promise<number[]> {
  const out: number[] = [];
  for (let base = 0; base < 0x100; base += 0x20) {
    const mask = await ask(base);
    if (!mask) break;
    const ids = supportedIds(base, mask);
    out.push(...ids.filter((id) => id !== base + 0x20));
    if (!ids.includes(base + 0x20)) break;
  }
  return out;
}

/** Викликати всередині `exclusive`. Лише сервіси читання 06 і 09. */
export async function readEcu(): Promise<EcuReport> {
  const ask = (pid: string) => askPid(pid, 4000).catch(() => null);
  const report: EcuReport = { t: Date.now(), calibrations: [], checksums: [], tests: [] };
  const known = await supportedBy((base) => ask('09' + hex(base)));
  const read = async (id: number) => (known.includes(id) ? await ask('09' + hex(id)) : null);

  const vin = await read(0x02);
  if (vin) report.vin = readTexts(vin, 17)[0];
  const calibrations = await read(0x04);
  if (calibrations) report.calibrations = readTexts(calibrations, 16);
  const checksums = await read(0x06);
  if (checksums) report.checksums = readChecksums(checksums);
  const name = await read(0x0a);
  if (name) report.name = readTexts(name, 20)[0];
  const counters = await read(0x0b);
  if (counters) report.counters = readCounters(counters);

  for (const id of await supportedBy((base) => ask('06' + hex(base)))) {
    report.tests.push(...readTests(parseFrames(await sendCommand('06' + hex(id), 4000))));
  }
  return report;
}

/** Повний стоп-кадр: усі показники, які блок зберіг у момент помилки. */
export async function readFreezeFrame(): Promise<string[]> {
  const ask = async (id: number) => {
    const found = matchReply('02' + hex(id), parseFrames(await sendCommand(`02${hex(id)}00`)));
    return found && found.length > 1 ? found.slice(1) : null;
  };
  const out: string[] = [];
  for (const id of await supportedBy(ask)) {
    const pid = '01' + hex(id);
    const sensor = SENSORS.find((s) => s.f && s.c.includes(pid));
    const bytes = sensor && (await ask(id));
    if (!bytes) continue;
    const v = sensor.f!(bytes, pid) as number;
    if (isFinite(Number(v))) out.push(row(escapeHtml(sensor.n), `${formatValue(sensor, v)} ${sensor.u}`));
  }
  return out;
}

const row = (title: string, text: string, note = '', level = '') =>
  `<div class="li"><span>${title}${note ? `<small>${note}</small>` : ''}</span><b class="nw ${level}">${text}</b></div>`;

const wide = (title: string, text: string) =>
  `<div class="li"><span>${title}<small style="overflow-wrap:anywhere">${escapeHtml(text)}</small></span></div>`;

export function drawEcu(report?: EcuReport): void {
  const r: EcuReport | null = report ?? store.get('ecu', null);
  if (!r) return;
  const failed = r.tests.filter((t) => !t.passed);
  const groups = [...new Set(r.tests.map((t) => t.monitor))];
  $('ecuT').innerHTML = r.tests.length
    ? groups
        .map((id) => {
          const own = r.tests.filter((t) => t.monitor === id);
          const bad = own.filter((t) => !t.passed).length;
          return `<details><summary>${monitorName(id)}<span class="sm ${bad ? 'warn' : 'mut'}" style="margin:0 12px 0 auto">${bad ? 'Поза межами: ' + bad : 'У межах'}</span></summary>${own
            .map((t) =>
              row('Тест ' + hex(t.test), String(t.value), `межі ${t.min}…${t.max}`, t.passed ? '' : 'warn'),
            )
            .join('')}</details>`;
        })
        .join('')
    : '<p class="mut" style="padding:8px 0">Цей блок результатів тестів не віддає.</p>';
  $('ecuS').textContent = !r.tests.length
    ? ''
    : failed.length
      ? 'Результат поза межами ще не означає помилку: блок запише код, якщо це повториться.'
      : 'Числа в одиницях самого блока.';
  const facts = [
    r.vin && wide('VIN', r.vin),
    r.name && wide('Блок', r.name),
    r.calibrations.length && wide('Прошивка', r.calibrations.join(', ')),
    r.checksums.length && wide('Контрольна сума', r.checksums.join(', ')),
    r.counters?.starts && row('Запусків двигуна', thousands(r.counters.starts), 'лічильник блока'),
    ...(r.counters?.systems ?? []).map((s) =>
      row(s.name, `${s.done} з ${s.possible}`, 'перевірок завершено'),
    ),
  ].filter(Boolean);
  $('ecuI').innerHTML =
    (facts.join('') || '<p class="mut" style="padding:8px 0">Блок не віддає ідентифікаторів.</p>') +
    `<p class="mut sm">Зчитано ${dateTime(r.t)}</p>`;
  $('ecu').hidden = false;
}

import { $, closeSheet, openSheet, sleep, toast } from '../app/dom';
import { TABS } from '../app/router';
import { app, store, value } from '../app/state';
import { hexId, toHex, uint } from '../core/bytes';
import { describeDtc, dtcCode, loadStandardNames } from '../core/dtc';
import { addFaults, type FaultRecord } from '../core/carscanner';
import { FAULT_MODES, mergeFaults, readCodes, readReadiness } from '../core/faults';
import { dateDots, dateTime, escapeHtml, isoDate } from '../core/format';
import type { Fault } from '../core/types';
import { copyReport } from './logger';
import { drawEcu, readEcu, readFreezeFrame } from './ecu';
import { askPid, parseFrames } from '../obd/protocol';
import { exclusive, sendCommand } from '../obd/transport';

const SHIELD_OK = 'M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6zM9 12l2 2 4-4';

export const faultCard = (e) => {
  const n = describeDtc(e.c);
  return `<div class="dtc"><div class="row"><span class="num">${e.c}</span>${e.k ? `<span class="chip">${escapeHtml(e.k)}</span>` : ''}</div><p><b>${n[0]}</b></p><p class="mut sm">${n[1]}</p><a class="sm" target="_blank" rel="noopener" href="https://www.google.com/search?q=${e.c}+Opel+Astra+J+1.6+CDTI">Шукати ${e.c} для Astra J</a></div>`;
};

/* GMLAN: запит 24X, відповідь 64X, список помилок окремими кадрами 54X. Лише читання. */
interface ScanResult {
  faults: Fault[];
  monitors: number[] | null;
  frozen: string[];
}

const DEMO_SCAN: ScanResult = {
  faults: [{ c: 'P0401', k: 'очікує' }],
  monitors: [0, 15, 235, 64],
  frozen: [],
};

/** Повна перевірка двигуна. Лише читання. */
const scanEngine = (): Promise<ScanResult> =>
  exclusive(async () => {
    const groups: { label: string; codes: string[] }[] = [];
    let answered = false;
    await sendCommand('ATSH7DF');
    try {
      for (const [mode, label] of FAULT_MODES) {
        const replies = parseFrames(await sendCommand(mode, 5000));
        if (mode === '03') answered = replies.some((x) => x.b[0] === 0x43);
        groups.push({ label, codes: readCodes(mode, replies) });
      }
    } finally {
      await sendCommand('ATSH7E0');
    }
    if (!answered) throw Error('Блок двигуна не відповів. Перевір запалювання і спробуй ще раз.');
    const faults = mergeFaults(groups);
    const monitors = await askPid('0101').catch(() => null);
    return { faults, monitors, frozen: faults.length ? await readFreezeFrame() : [] };
  });

function drawReadiness(monitors: number[]): void {
  const { lamp, tests } = readReadiness(monitors);
  const row = (name: string, level: string, text: string) =>
    `<div class="li"><span>${name}</span><b class="${level}">${text}</b></div>`;
  $('ready').innerHTML =
    row('Лампа Check Engine', lamp ? 'bad' : 'ok', lamp ? 'Горить' : 'Не горить') +
    tests.map((t) => row(t.name, t.done ? 'ok' : 'warn', t.done ? 'Готово' : 'Ще не завершено')).join('') +
    '<p class="mut sm">Після стирання помилок ці тести обнуляються і проходять самі за кілька поїздок.</p>';
}

function drawScan({ faults, monitors, frozen }: ScanResult): void {
  const count = faults.length;
  $('errs').innerHTML =
    faults.map(faultCard).join('') +
    (frozen.length ? `<h2>Стан у момент помилки</h2><div class="grp">${frozen.join('')}</div>` : '') +
    (app.mode === 'demo' ? '<p class="mut sm">Приклад із демо, не з твоєї машини.</p>' : '');
  $('clr').hidden = !count;
  if (monitors) drawReadiness(monitors);
  $('eR').style.setProperty('--c', count ? 'var(--warn)' : 'var(--ok)');
  $('eI').setAttribute('d', count ? TABS[3][2] : SHIELD_OK);
  $('eT').textContent = count ? 'Знайдено помилок: ' + count : 'Помилок немає';
  $('eS').textContent = count
    ? 'Нижче пояснення і з чого почати.'
    : 'Блок двигуна відповів, кодів не зберігає.';
}

async function scan(): Promise<void> {
  if (app.mode === 'off') return toast('Спершу підключись');
  const button = $('scan');
  button.disabled = true;
  button.textContent = 'Читаю…';
  $('eR').className = 'go';
  $('eR').style.setProperty('--c', 'var(--acc)');
  $('errs').innerHTML = '';
  try {
    const demo = app.mode === 'demo';
    if (demo) await sleep(500);
    const result = demo ? DEMO_SCAN : await scanEngine();
    app.faults = result.faults;
    if (!demo) {
      const c = result.faults.map((e) => ({ c: e.c, k: e.k, d: describeDtc(e.c)[0] }));
      store.set('dtc', { t: Date.now(), c });
      rememberFaults(result.faults.map((e) => [e.c, 'Двигун']));
    }
    await loadStandardNames().catch(() => {});
    drawScan(result);
    if (!demo) {
      button.textContent = 'Читаю тести блока…';
      const report = await exclusive(readEcu);
      store.set('ecu', report);
      drawEcu(report);
    }
  } catch (e) {
    $('errs').innerHTML = `<p class="bad">${escapeHtml(e.message || 'Не вдалося зчитати')}</p>`;
  }
  $('eR').className = '';
  button.disabled = false;
  button.textContent = 'Зчитати ще раз';
}

/**
 * Інші блоки по GMLAN: запит на адресу 24X, відповідь на 64X, список помилок
 * окремими кадрами на 54X. Лише читання.
 */
const MODULES: [name: string, address: number][] = [
  ['Гальма (ABS)', 0x243],
  ['Кермо (EPS)', 0x242],
  ['Фари', 0x249],
  ['Кузов (BCM)', 0x241],
];
const REPLY_OFFSET = 0x400;
const FAULTS_OFFSET = 0x300;

interface ModuleReport {
  name: string;
  part?: number;
  software?: number;
  flashed?: string;
  answered: boolean;
  codes: string[];
}

async function readModule(name: string, address: number): Promise<ModuleReport> {
  const report: ModuleReport = { name, answered: false, codes: [] };
  const id = hexId(address);
  const setup = [
    'ATSH' + id,
    'ATCRA' + hexId(address + REPLY_OFFSET),
    'ATFCSH' + id,
    'ATFCSD300000',
    'ATFCSM1',
  ];
  for (const c of setup) await sendCommand(c);

  const readId = async (did: string) => {
    const replies = parseFrames(await sendCommand('1A' + did));
    const b = replies.find((x) => x.b[0] === 0x5a && x.b[1] === parseInt(did, 16))?.b.slice(2, 6);
    return b?.length === 4 ? b : undefined;
  };
  const part = (await readId('CB')) ?? (await readId('CC'));
  const software = await readId('C1');
  const flashed = await readId('99');
  report.part = part && uint(part);
  report.software = software && uint(software);
  report.flashed = flashed && toHex(new Uint8Array(flashed)).replace(/(....)(..)(..)/, '$3.$2.$1');

  await sendCommand('ATCAF0');
  const from = hexId(address + FAULTS_OFFSET);
  await sendCommand('ATCRA' + from);
  await sendCommand('ATST96');
  const text = await sendCommand('03A98112', 6000);
  await sendCommand('ATCAF1');
  await sendCommand('ATST32');
  for (const raw of text.toUpperCase().split(/[\r\n]+/)) {
    const line = raw.replace(/\s/g, '');
    if (!line.startsWith(from + '81') || line.length < 13) continue;
    const [a, b, symptom] = line
      .slice(5)
      .match(/../g)!
      .map((x) => parseInt(x, 16));
    report.answered = true;
    if (a || b) report.codes.push(`${dtcCode(a, b)}-${toHex(new Uint8Array([symptom])).toUpperCase()}`);
  }
  return report;
}

function moduleRow(m: ModuleReport): string {
  const facts = [
    m.part ? '№ ' + m.part : 'Номер не прочитано',
    m.software ? 'ПЗ ' + m.software : '',
    m.flashed ? 'прошито ' + m.flashed : '',
  ];
  const [level, text] = !m.answered
    ? ['mut', 'Помилки не прочитано']
    : m.codes.length
      ? ['warn', 'Помилок: ' + m.codes.length]
      : ['ok', 'Без помилок'];
  return `<div class="li"><span>${m.name}<small>${facts.filter(Boolean).join(', ')}</small>${m.codes.length ? `<small class="warn">${m.codes.map((c) => `${c}: ${escapeHtml(describeDtc(c)[0])}`).join('<br>')}</small>` : ''}</span><b class="${level}">${text}</b></div>`;
}

async function scanModules(): Promise<void> {
  if (app.mode !== 'on') return toast('Спершу підключи адаптер');
  if (value('speed') > 0) return toast('Спершу зупинись');
  if (app.pollPaused) return;
  const button = $('mods');
  button.disabled = true;
  app.pollPaused = 1;
  const reports: ModuleReport[] = [];
  await loadStandardNames().catch(() => {});
  try {
    await exclusive(async () => {
      try {
        for (const [name, address] of MODULES) {
          button.textContent = `Читаю: ${name}…`;
          reports.push(await readModule(name, address));
        }
      } finally {
        for (const c of ['ATCAF1', 'ATST32', 'ATFCSM0', 'ATAR', 'ATSH7E0']) {
          await sendCommand(c).catch(() => {});
        }
      }
    });
  } catch (e) {
    toast(e.message);
  }
  app.pollPaused = 0;
  rememberFaults(
    reports.flatMap((m) =>
      m.codes.map((c): [string, string] => [c.replace(/-00$/, ''), m.name.replace(/ \(.*/, '')]),
    ),
  );
  button.disabled = false;
  button.textContent = 'Перевірити ще раз';
  if (reports.some((m) => m.answered)) store.set('mods', { t: Date.now(), m: reports });
  drawModules(reports);
}

const drawModules = (reports: ModuleReport[], t = Date.now()) => {
  $('modR').innerHTML = `${reports.map(moduleRow).join('')}<p class="mut sm">Перевірено ${dateTime(t)}.</p>`;
};
export const modulesCheckedAt = (): number => store.get('mods', null)?.t ?? 0;

export const autoScanModules = scanModules;
export const autoScanFaults = async (): Promise<void> => {
  if (!$('scan').disabled) await scan();
};

export const faultHistory = (): FaultRecord[] => store.get('dtcH', []);

function rememberFaults(found: [code: string, module: string][], t = Date.now()): void {
  if (!found.length) return;
  saveFaultHistory(addFaults(faultHistory(), found, t));
}

/** Додає чужу історію до своєї: з логу Car Scanner або резервної копії. */
export function mergeFaultHistory(records: FaultRecord[]): void {
  if (!records.length) return;
  let history = faultHistory();
  for (const r of records) {
    history = addFaults(history, [[r.c, r.m]], r.from);
    history = addFaults(history, [[r.c, r.m]], r.to);
  }
  saveFaultHistory(history);
}

function saveFaultHistory(history: FaultRecord[]): void {
  store.set('dtcH', history);
  drawFaultHistory();
}

/** Найновіші перші. Старий запис не означає, що помилка є зараз. */
function drawFaultHistory(): void {
  const byModule = new Map<string, FaultRecord[]>();
  for (const f of faultHistory()) byModule.set(f.m, [...(byModule.get(f.m) ?? []), f]);
  const date = (t: number) => dateDots(isoDate(new Date(t)));
  $('errH').hidden = !byModule.size;
  $('errL').innerHTML = [...byModule]
    .map(
      ([name, list]) =>
        `<details><summary>${escapeHtml(name)}<span class="sm mut" style="margin:0 12px 0 auto">${list.length}</span></summary>${list
          .map(
            (f) =>
              `<div class="li"><span>${escapeHtml(f.c)}<small>${escapeHtml(describeDtc(f.c)[0])}</small></span><span class="sm mut nw" style="flex:none;margin-left:auto">${date(f.to)}</span></div>`,
          )
          .join('')}</details>`,
    )
    .join('');
}

export function initFaults(): void {
  drawEcu();
  drawFaultHistory();
  const modules = store.get('mods', null);
  if (modules) drawModules(modules.m, modules.t);
  void loadStandardNames()
    .then(drawFaultHistory)
    .catch(() => {});
  $('scan').onclick = scan;
  $('mods').onclick = scanModules;
  $('rep').onclick = copyReport;
  $('clr').onclick = () => {
    if (app.mode === 'demo') {
      return toast('У демо нічого стирати');
    }
    if (value('rpm') > 0) {
      return toast('Заглуши двигун, запалювання лиши увімкненим');
    }
    openSheet(
      `<h1>Стерти помилки?</h1><p>Згасне Check Engine, зітруться стан у момент помилки й тести готовності. Повернути їх не можна. Причину це не усуває: якщо вона є, код повернеться.</p><p class="mut">Спершу скопіюй звіт, якщо їдеш у сервіс.</p><div class="btns"><button class="btn" data-x>Скасувати</button><button class="btn dan" id="clrY">Стерти</button></div>`,
    );
    $('clrY').onclick = async () => {
      closeSheet();
      try {
        const ok = await exclusive(async () => {
          await sendCommand('ATSH7DF');
          try {
            return parseFrames(await sendCommand('04', 6000)).some((x) => x.b[0] === 68);
          } finally {
            await sendCommand('ATSH7E0');
          }
        });
        toast(ok ? 'Стерто. Зчитую ще раз' : 'Блок відмовив у стиранні');
        if (ok) {
          $('scan').click();
        }
      } catch (e) {
        toast(e.message);
      }
    };
  };
}

import { $, closeSheet, openSheet, shareFile, toast } from '../app/dom';
import { app, cfg, saveCfg, store } from '../app/state';
import { isBackup, openBackup, sealBackup } from '../core/crypto';
import { today } from '../core/format';
import { inflate } from '../garage/links';
import { hasGarage, importGarage } from '../garage/model';
import { absorb } from './background';
import { faultHistory, mergeFaultHistory } from './faults';
import { addHistory, dayHistory } from './recorder';

const MIN_PASSWORD = 8;

/** Усі дані авто, крім ключа обміну: копія не дає доступу до твоїх телефонів. */
const snapshot = () => ({
  app: 'astra',
  v: 1,
  saved: Date.now(),
  garage: app.garage,
  cfg,
  custom: store.get('custom', []),
  regs: app.burns,
  snaps: app.sootHistory,
  trips: app.trips,
  dtc: store.get('dtc', null),
  days: dayHistory(),
  faults: faultHistory(),
  last: store.get('full', null),
});

function restore(data: ReturnType<typeof snapshot>): void {
  if (data?.app !== 'astra' || !data.garage) throw new Error('У файлі немає даних Astra');
  importGarage(data.garage);
  absorb({ regs: data.regs, snaps: data.snaps, trips: data.trips, dtc: data.dtc, last: data.last });
  addHistory(data.days ?? {});
  mergeFaultHistory(data.faults ?? []);
  Object.assign(cfg, data.cfg);
  saveCfg();
  if (!store.get('custom', []).length) store.set('custom', data.custom ?? []);
}

export function openBackupSheet(): void {
  openSheet(`<div class="row"><h1>Резервна копія</h1><button class="btn" data-x>Закрити</button></div>
    ${
      hasGarage()
        ? `<form id="bkS"><p class="mut">Файл з усіма даними, зашифрований твоїм паролем. Без пароля його не відкриє ніхто, тож запиши пароль.</p>
    <label>Пароль, щонайменше ${MIN_PASSWORD} знаків<input id="bkP" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD}" required></label>
    <button class="btn pri w">Зберегти файл</button></form><h2>Відновити</h2>`
        : ''
    }
    <form id="bkR"><label>Файл копії<input id="bkF" type="file"></label>
    <label>Пароль від файлу<input id="bkQ" type="password" autocomplete="off"></label>
    <details><summary>Або вставити текст чи посилання</summary><label><textarea id="bkT" rows="4"></textarea></label></details>
    <button class="btn w">Відновити</button></form>`);
  if ($('bkS')) $('bkS').onsubmit = save;
  $('bkR').onsubmit = load;
}

async function save(e: Event): Promise<void> {
  e.preventDefault();
  const button = (e.target as HTMLElement).querySelector('button')!;
  button.disabled = true;
  button.textContent = 'Шифрую…';
  const text = await sealBackup($('bkP').value, snapshot());
  await shareFile(`astra-${today()}.astra`, text, 'application/octet-stream');
  closeSheet();
}

async function load(e: Event): Promise<void> {
  e.preventDefault();
  try {
    const file: File | undefined = $('bkF').files[0];
    const text: string = file ? await file.text() : $('bkT').value.trim();
    if (!text) return toast('Вибери файл або встав дані');
    if (isBackup(text)) restore(await openBackup($('bkQ').value, text));
    else importGarage(await parsePlain(text));
    closeSheet();
    toast('Дані відновлено');
  } catch (error) {
    toast(error instanceof SyntaxError ? 'Не схоже на дані Astra' : error.message);
  }
}

/** Посилання «Перенести в Astra» або старий текстовий експорт. */
async function parsePlain(text: string): Promise<any> {
  const link = text.match(/#g=([\w-]+)/);
  const data = link ? await inflate(link[1]) : JSON.parse(text);
  if (!Array.isArray(data?.expenses) && !Array.isArray(data?.plan)) throw new SyntaxError();
  return data;
}

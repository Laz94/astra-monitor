import { $, toast } from '../app/dom';
import { app } from '../app/state';
import { parseCarScanner } from '../core/carscanner';
import { dateDots, isoDate } from '../core/format';
import { mergeFaultHistory } from './faults';
import { publishHistory } from '../sync/sync';
import { importDays } from './recorder';

/** Історія авто з логу Car Scanner. Файл нікуди не надсилається. */
export function initCarScanner(): void {
  const button = $('csB');
  const input = $('csF');
  button.onclick = () => input.click();
  input.onchange = async () => {
    const file: File | undefined = input.files[0];
    input.value = '';
    if (!file) return;
    button.disabled = true;
    button.textContent = 'Читаю файл…';
    try {
      const text = await file.text();
      await new Promise((done) => setTimeout(done, 50)); // дати екрану показати напис
      const log = parseCarScanner(text, app.garage.car.vin ?? '');
      if (!log.used) throw new Error('У файлі немає сеансів цього авто');
      importDays(log.days);
      mergeFaultHistory(log.faults);
      void publishHistory();
      const date = (t: number) => dateDots(isoDate(new Date(t)));
      $('csN').textContent =
        `Додано: днів ${Object.keys(log.days).length}, помилок ${log.faults.length}, з ${date(log.from)} до ${date(log.to)}.` +
        (log.foreign ? ` Сеансів інших авто пропущено: ${log.foreign}.` : '');
      toast('Історію додано');
    } catch (error) {
      toast(error.message || 'Не вдалося прочитати файл');
    }
    button.disabled = false;
    button.textContent = 'Додати історію з Car Scanner';
  };
}

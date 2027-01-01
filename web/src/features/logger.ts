import { $, copyText, shareFile, toast } from '../app/dom';
import { app, formatValue, value } from '../app/state';
import { dateTime } from '../core/format';
import { SENSORS, sensorById } from '../core/sensors';

const currentLog = () => app.recording || app.finishedLog;

export const drawLogger = () => {
  const log = currentLog();
  $('logS').textContent = app.recording
    ? `Пишеться: ${log.length} рядків, ${log.ids.length} датчиків.`
    : log
      ? `Остання поїздка: ${log.length} рядків.`
      : 'Почнеться після підключення.';
};

/** Щосекундний журнал поїздки. Починається сам і закінчується разом зі з'єднанням. */
export function startLog(): void {
  if (app.recording) return;
  app.recording = [];
  app.recording.ids = SENSORS.filter((s) => app.values[s.id] || app.chosenPids[s.id]).map((s) => s.id);
}

export function finishLog(): void {
  if (app.recording?.length) app.finishedLog = app.recording;
  app.recording = null;
}

export const copyReport = () => {
  const l = [
    `Astra Монітор, ${dateTime(Date.now())}${app.mode === 'demo' ? ' (ДЕМО, дані вигадані)' : app.mode === 'off' ? ' (останні дані перед відключенням)' : ''}`,
  ];
  SENSORS.forEach((s) => {
    if (app.values[s.id]) {
      l.push(`${s.n}: ${formatValue(s, value(s.id))} ${s.u}`.trim());
    }
  });
  if (app.mode !== 'demo') {
    if (app.burns.length) {
      l.push(
        'Регенерації: ' +
          app.burns
            .slice(0, 8)
            .map((r) => dateTime(r.t) + ' після ' + r.km + ' км')
            .join('; '),
      );
    }
  }
  if (app.faults) {
    l.push(
      'Помилки: ' + (app.faults.length ? app.faults.map((e) => e.c + ' (' + e.k + ')').join(', ') : 'немає'),
    );
  }
  copyText(l.join('\n'));
};

export function initLogger() {
  $('logC').onclick = () => {
    const r = currentLog();
    if (!r?.length) {
      return toast('Логу ще немає');
    }
    shareFile(
      'astra-log.csv',
      [
        [
          'Час',
          ...r.ids.map((i) =>
            sensorById(i) ? sensorById(i).n + (sensorById(i).u ? ' (' + sensorById(i).u + ')' : '') : i,
          ),
        ],
        ...r,
      ]
        .map((x) =>
          x.map((c) => (/[;"\n]/.test(c) ? '"' + String(c).replace(/"/g, '""') + '"' : c)).join(';'),
        )
        .join('\n'),
    );
  };
}

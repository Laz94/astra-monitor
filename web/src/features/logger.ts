import { $, copyText, shareFile, toast } from '../app/dom';
import { app, formatValue, value } from '../app/state';
import { dateTime } from '../core/format';
import { SENSORS, sensorById } from '../core/sensors';

export const drawLogger = () => {
  $('logB').textContent = app.recording ? 'Зупинити запис' : 'Почати запис';
  $('logS').textContent = app.recording
    ? `Іде запис: ${app.recording.length} рядків, ${app.recording.ids.length} датчиків${app.mode === 'demo' ? ' (демо)' : ''}.`
    : app.finishedLog
      ? `Готово: ${app.finishedLog.length} рядків.`
      : 'Запис вимкнено. Пише всі активні датчики щосекунди.';
};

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
  $('logB').onclick = () => {
    if (app.recording && !app.recording.stop) {
      const r = app.recording;
      app.finishedLog = r;
      app.recording = null;
      $('logB').textContent = 'Почати запис';
    } else {
      if (app.mode === 'off') {
        return toast('Спершу підключись');
      }
      app.recording = [];
      app.recording.ids = SENSORS.filter((s) => app.values[s.id]).map((s) => s.id);
      app.finishedLog = null;
      $('logB').textContent = 'Зупинити запис';
    }
    drawLogger();
  };
  $('logC').onclick = () => {
    const r = app.recording || app.finishedLog;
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

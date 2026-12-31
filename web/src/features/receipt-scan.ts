import type { Worker } from 'tesseract.js';
import { $, openSheet } from '../app/dom';
import { native } from '../app/platform';
import { app } from '../app/state';
import { today } from '../core/format';
import { readReceipt, type Receipt } from '../core/receipt';
import { openGarage } from '../garage/forms';

/**
 * Фото чека читає рушій Tesseract просто в телефоні. Ні фото, ні текст нікуди не передаються.
 * Рушій важкий, тому вантажиться лише коли справді потрібен.
 */
const MAX_SIDE = 2000;

export function openReceiptScan(): void {
  openSheet(`<h1>Чек</h1><p class="mut">Сфотографуй чек рівно й близько, без тіней. Програма прочитає дату, суму й літри, а ти перевіриш перед збереженням.</p>
    <input type="file" accept="image/*" id="rcF" hidden>
    <button class="btn pri w" id="rcB">${native ? 'Вибрати фото' : 'Вибрати або зробити фото'}</button>
    <div id="rcS" hidden><p id="rcT" class="mut"></p><div class="bar"><i id="rcP" style="width:0"></i></div></div>
    <p class="mut sm">Працює в телефоні. Фото нікуди не надсилається.</p>
    <button class="btn w" data-x>Закрити</button>`);
  $('rcB').onclick = () => $('rcF').click();
  $('rcF').onchange = async (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    $('rcB').disabled = true;
    $('rcS').hidden = false;
    try {
      showResult(readReceipt(await recognize(file)));
    } catch {
      if (!$('rcT')) return;
      $('rcT').textContent =
        'Не вдалося прочитати. Якщо це перший раз, потрібен інтернет, щоб завантажити рушій. Далі працює і без нього.';
      $('rcB').disabled = false;
    }
  };
}

const progress = (text: string, part: number): void => {
  if (!$('rcT')) return; // вікно закрили, поки йшло розпізнавання
  $('rcT').textContent = text;
  $('rcP').style.width = `${Math.round(part * 100)}%`;
};

async function recognize(file: File): Promise<string> {
  progress('Готую фото…', 0.05);
  const image = await prepare(file);
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const base = new URL('./ocr/', document.baseURI).href;
  let worker: Worker | undefined;
  try {
    worker = await createWorker('pol', OEM.LSTM_ONLY, {
      workerPath: base + 'worker.min.js',
      corePath: base + 'tesseract-core-simd-lstm.wasm.js',
      langPath: base.replace(/\/$/, ''),
      // словник стиснений, але без «.gz» у назві: збирач Android такі файли розпаковує й перейменовує
      gzip: false,
      workerBlobURL: false,
      cacheMethod: 'none',
      logger: (m) => {
        const reading = m.status === 'recognizing text';
        progress(
          reading ? 'Читаю чек…' : 'Запускаю рушій…',
          reading ? 0.3 + m.progress * 0.7 : 0.1 + m.progress * 0.2,
        );
      },
    });
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_COLUMN });
    return (await worker.recognize(image)).data.text;
  } finally {
    await worker?.terminate();
  }
}

/** Зменшує фото й підсилює контраст: чеки бліді, а телефонні фото завеликі. */
async function prepare(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const longest = Math.max(bitmap.width, bitmap.height);
  const scale = Math.min(MAX_SIDE / longest, 2);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const picture = context.getImageData(0, 0, canvas.width, canvas.height);
  stretchContrast(picture.data);
  context.putImageData(picture, 0, 0);
  return canvas;
}

function stretchContrast(pixels: Uint8ClampedArray): void {
  const histogram = new Uint32Array(256);
  const gray = new Uint8Array(pixels.length / 4);
  for (let i = 0; i < gray.length; i++) {
    const at = i * 4;
    gray[i] = 0.299 * pixels[at] + 0.587 * pixels[at + 1] + 0.114 * pixels[at + 2];
    histogram[gray[i]]++;
  }
  const level = (share: number) => {
    let seen = 0;
    return histogram.findIndex((n) => (seen += n) >= gray.length * share);
  };
  const dark = level(0.02);
  const range = Math.max(1, level(0.9) - dark);
  gray.forEach((g, i) => pixels.fill(((g - dark) / range) * 255, i * 4, i * 4 + 3));
}

function showResult(receipt: Receipt | null): void {
  if (!$('rcT')) return;
  if (!receipt) {
    $('rcT').textContent = 'Суми не видно. Спробуй ще раз ближче й рівніше або впиши вручну.';
    $('rcB').disabled = false;
    $('rcB').textContent = 'Інше фото';
    return;
  }
  openGarage(receipt.kind === 'fuel' ? 'fuel' : 'exp');
  const form = $('gFm');
  const fill = (name: string, v: unknown) => {
    if (v != null && form[name]) form[name].value = String(v);
  };
  fill('date', receipt.date ?? today());
  fill('amount', receipt.amount);
  if (receipt.kind === 'fuel') {
    fill('liters', receipt.liters);
    fill('price', receipt.price);
    fill('station', receipt.station === 'ORLEN' ? 'orlen' : 'other');
    if (receipt.station && receipt.station !== 'ORLEN') fill('note', receipt.station);
  } else {
    fill('cat', receipt.category);
  }
  form
    .querySelector('h1')
    .insertAdjacentHTML(
      'afterend',
      '<p class="note-line">Прочитано з фото. Звір з чеком, перш ніж зберегти.</p>',
    );
  app.openSensorId = null;
}

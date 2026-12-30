import { fromHex } from './bytes';

/** Відповідь одного блока: `id` — адреса на шині, `b` — корисні байти. */
export interface Reply {
  id: string;
  b: number[];
}

/** 11-бітні адреси займають 3 знаки, 29-бітні (протоколи 7 і 9) — 8. */
const headerLength = (protocol: string) => (protocol === '7' || protocol === '9' ? 8 : 3);

/** Збирає багатокадрові відповіді ISO-TP з тексту адаптера (заголовки ввімкнені). */
export function parseFrames(text: string, protocol = '6'): Reply[] {
  const header = headerLength(protocol);
  const open: Record<string, { length: number; b: number[] }> = {};
  const out: Reply[] = [];
  for (const raw of text.toUpperCase().split(/[\r\n]+/)) {
    const line = raw.replace(/\s/g, '');
    const isFrame = /^[0-9A-F]+$/.test(line) && line.length >= header + 4 && (line.length - header) % 2 === 0;
    if (!isFrame) continue;
    const id = line.slice(0, header);
    const b = fromHex(line.slice(header));
    const kind = b[0] >> 4;
    if (kind === 0) {
      out.push({ id, b: b.slice(1, 1 + (b[0] & 15)) });
    } else if (kind === 1) {
      open[id] = { length: (b[0] & 15) * 256 + b[1], b: b.slice(2) };
    } else if (kind === 2 && open[id]) {
      const message = open[id];
      message.b.push(...b.slice(1));
      if (message.b.length >= message.length) {
        out.push({ id, b: message.b.slice(0, message.length) });
        delete open[id];
      }
    }
  }
  return out;
}

/** Скільки байтів займає код у відповіді: сервіс 22 має двобайтні коди. */
const codeBytes = (service: number) => (service === 0x22 ? 2 : 1);

/** Байти даних з відповіді саме на цей запит, без повтору сервісу й коду. */
export function matchReply(pid: string, replies: Reply[]): number[] | null {
  const service = parseInt(pid.slice(0, 2), 16);
  const skip = 1 + codeBytes(service);
  const want = fromHex(pid.slice(2, 2 + codeBytes(service) * 2));
  const found = replies.find(
    ({ b }) => b.length > skip && b[0] === service + 0x40 && want.every((x, i) => b[i + 1] === x),
  );
  return found ? found.b.slice(skip) : null;
}

/** «1» у кінці просить адаптер не чекати другої відповіді. Маски підтримки (0100, 0120…) чекаємо повністю. */
export const fastQuery = (pid: string): string =>
  /^01[0-5]/.test(pid) && !/^01[024]0$/.test(pid) ? pid + '1' : pid;

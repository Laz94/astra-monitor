import { addStats, dayOf, type Stats } from './blackbox';
import { dtcCode } from './dtc';
import { readCodes } from './faults';
import { matchReply, parseFrames, type Reply } from './isotp';
import { SENSORS, decode } from './sensors';
import type { Sensor } from './types';

/**
 * Лог адаптера з Car Scanner: увесь обмін з авто за роки. Забираємо з нього те, на що відповіла
 * сама машина: показники за дні й помилки. Часу окремих вимірів у файлі немає, лише початок сеансу.
 */
export interface FaultRecord {
  c: string;
  /** Блок, у якому знайдено */
  m: string;
  /** Коли бачили вперше й востаннє */
  from: number;
  to: number;
}
export interface CarScannerLog {
  days: Record<string, Stats>;
  faults: FaultRecord[];
  /** Скільки сеансів узято й скільки належать іншому авто. Сеанси без відповіді не рахуємо. */
  used: number;
  foreign: number;
  from: number;
  to: number;
}

const ENGINE = '7E8';
const MODULE_NAMES: Record<string, string> = {
  '541': 'Кузов',
  '542': 'Кермо',
  '543': 'Гальма',
  '549': 'Фари',
  '5E8': 'Двигун',
};
const SESSION = /===== LOG STARTED: (\d\d)\.(\d\d)\.(\d{4}) (\d\d):(\d\d):(\d\d)/;
const COMMAND =
  /^(AT[A-Z0-9]+|01([0-9A-F]{2}){1,6}[0-9A-F]?|0[37A]|0902\d?|1A[0-9A-F]{2}|22[0-9A-F]{4,5}|03A981[0-9A-F]{2}F?)$/;

/** Скільки байтів даних у коді сервісу 01: потрібно, коли в одній відповіді кілька кодів. */
const DATA_BYTES: Record<string, number> = {
  '0C': 2,
  '10': 2,
  '1F': 2,
  '21': 2,
  '23': 2,
  '31': 2,
  '42': 2,
};

const BY_PID = new Map<string, Sensor[]>();
for (const s of SENSORS) for (const pid of s.c) BY_PID.set(pid, [...(BY_PID.get(pid) ?? []), s]);

interface Exchange {
  command: string;
  lines: string[];
}

function exchanges(session: string): Exchange[] {
  const out: Exchange[] = [];
  for (const chunk of session.split('>')) {
    const lines = chunk.split(/[\r\n\0]+/).map((l) => l.trim());
    let at = lines.length - 1;
    while (at >= 0 && !COMMAND.test(lines[at])) at--;
    if (at >= 0) out.push({ command: lines[at], lines: lines.slice(at + 1) });
  }
  return out;
}

/** Відповідь на один код або на кілька кодів сервісу 01 за раз. */
function* readings(command: string, replies: Reply[]): Generator<[pid: string, bytes: number[]]> {
  if (!/^(01|22|1A)/.test(command)) return;
  const pid = command.length % 2 ? command.slice(0, -1) : command;
  if (!pid.startsWith('01') || pid.length === 4) {
    const bytes = matchReply(pid, replies);
    if (bytes) yield [pid, bytes];
    return;
  }
  const asked = new Set(pid.slice(2).match(/../g));
  for (const { b } of replies.filter((r) => r.b[0] === 0x41)) {
    for (let i = 1; i < b.length;) {
      const id = b[i].toString(16).toUpperCase().padStart(2, '0');
      const size = DATA_BYTES[id] ?? 1;
      if (!asked.has(id) || i + size >= b.length) break;
      yield ['01' + id, b.slice(i + 1, i + 1 + size)];
      i += 1 + size;
    }
  }
}

interface Session {
  t: number;
  vin: string;
  /** Маска підтримуваних кодів: за нею впізнаємо авто, якщо VIN у сеансі не читали */
  mask: string;
  stats: Stats;
  faults: [code: string, module: string][];
}

function readSession(text: string): Session | null {
  const head = SESSION.exec(text);
  if (!head) return null;
  const [day, month, year, hour, minute, second] = head.slice(1).map(Number);
  const session: Session = {
    t: +new Date(year, month - 1, day, hour, minute, second),
    vin: '',
    mask: '',
    stats: {},
    faults: [],
  };
  for (const { command, lines } of exchanges(text)) {
    if (command.startsWith('AT')) continue;
    if (command.startsWith('03A981')) {
      // Той самий запит, що й у нашій програмі; решта повертає ще й не пройдені тести
      if (!command.startsWith('03A98112')) continue;
      for (const line of lines) {
        const m = /^(5[0-9A-F]{2})81([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})/.exec(line);
        if (!m || !MODULE_NAMES[m[1]] || m[2] + m[3] === '0000') continue;
        const code = dtcCode(parseInt(m[2], 16), parseInt(m[3], 16));
        session.faults.push([m[4] === '00' ? code : `${code}-${m[4]}`, MODULE_NAMES[m[1]]]);
      }
      continue;
    }
    const replies = parseFrames(lines.join('\n')).filter((r) => r.id === ENGINE);
    if (!replies.length) continue;
    if (/^0[37A]$/.test(command)) {
      for (const code of readCodes(command, replies)) session.faults.push([code, 'Двигун']);
    } else if (command.startsWith('0902')) {
      const vin = String.fromCharCode(...(matchReply('0902', replies) ?? []).slice(1)).replace(/[^\w]/g, '');
      if (vin.length === 17) session.vin = vin;
    } else {
      if (command === '0100') session.mask ||= (matchReply('0100', replies) ?? []).join();
      for (const [pid, bytes] of readings(command, replies)) {
        for (const s of BY_PID.get(pid) ?? []) {
          const v = decode(s, bytes, pid);
          if (v != null && v >= s.lo && v <= s.hi) addStats(session.stats, { [s.id]: v });
        }
      }
    }
  }
  return session;
}

const mostCommon = (list: string[]): string => {
  const count = new Map<string, number>();
  for (const x of list) count.set(x, (count.get(x) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
};

/** Об'єднує статистику двох сеансів одного дня. */
function joinStats(a: Stats, b: Stats): Stats {
  const out = { ...a };
  for (const [id, s] of Object.entries(b)) {
    const o = out[id];
    const count = (o?.[3] ?? 0) + s[3];
    out[id] = o
      ? [Math.min(o[0], s[0]), (o[1] * o[3] + s[1] * s[3]) / count, Math.max(o[2], s[2]), count, o[4], s[5]]
      : s;
  }
  return out;
}

/**
 * Car Scanner зберігає всі авто в одному файлі. Беремо сеанси з нашим VIN, а без VIN лише ті,
 * де блок підтримує точно той самий набір кодів.
 */
export function parseCarScanner(text: string, garageVin = ''): CarScannerLog {
  const sessions = text
    .split(/(?====== LOG STARTED: )/)
    .flatMap((part) => readSession(part) ?? [])
    .sort((a, b) => a.t - b.t);
  const vins = sessions.map((s) => s.vin).filter(Boolean);
  const own = vins.includes(garageVin.toUpperCase()) ? garageVin.toUpperCase() : mostCommon(vins);
  const masks = new Set(sessions.filter((s) => s.vin === own && s.mask).map((s) => s.mask));
  const isOurs = (s: Session) => (s.vin ? s.vin === own : !own || masks.has(s.mask));
  const answered = sessions.filter((s) => s.mask);
  const ours = answered.filter(isOurs);

  const days: Record<string, Stats> = {};
  let faults: FaultRecord[] = [];
  for (const s of ours) {
    const day = dayOf(s.t);
    if (Object.keys(s.stats).length) days[day] = joinStats(days[day] ?? {}, s.stats);
    faults = addFaults(faults, s.faults, s.t);
  }
  for (const stats of Object.values(days)) {
    for (const s of Object.values(stats)) s[1] = Math.round(s[1] * 100) / 100;
  }
  return {
    days,
    faults,
    used: ours.length,
    foreign: answered.length - ours.length,
    from: ours[0]?.t ?? 0,
    to: ours.at(-1)?.t ?? 0,
  };
}

const MAX_FAULTS = 200;

/** Один запис на код і блок: коли бачили вперше й востаннє. */
export function addFaults(
  history: FaultRecord[],
  found: [code: string, module: string][],
  t: number,
): FaultRecord[] {
  const out = history.map((f) => ({ ...f }));
  for (const [c, m] of found) {
    const known = out.find((f) => f.c === c && f.m === m);
    if (known) {
      known.from = Math.min(known.from, t);
      known.to = Math.max(known.to, t);
    } else out.push({ c, m, from: t, to: t });
  }
  return out.sort((a, b) => b.to - a.to).slice(0, MAX_FAULTS);
}

/**
 * Віртуальна Astra з адаптером ELM327. Працює всередині сторінки замість Android-мосту:
 * програма надсилає справжні команди й отримує справжні кадри шини.
 */
export interface CarOptions {
  /** Відповіді блока: код запиту → байти даних */
  data?: Record<string, string>;
  /** Коди сервісу 03, по два байти */
  faults?: string;
  /** Фоновий запис оболонки */
  background?: unknown;
  /** Рядки фонового журналу */
  log?: { t: number; d: Record<string, string> }[];
  /** Чи спарений адаптер */
  paired?: boolean;
}

export const DEFAULT_DATA: Record<string, string> = {
  '010C': '0D20', // 840 об/хв
  '010D': '00',
  '0105': '82', // 90 °C
  '012F': '80', // 50 %
  '0142': '3778', // 14,2 В
  '0146': '2B',
  '0101': '010FEB00',
  '22336A': '40', // сажа 64 %
  '223039': '00D2', // 210 км після випалу
  '2220FA': '00',
};

declare global {
  interface Window {
    car: { sent: string[]; saved: { name: string; text: string }[]; unplug(): void };
  }
}

export function installCar({
  data,
  faults,
  background,
  log = [],
  paired = true,
}: CarOptions & { data: Record<string, string> }) {
  const sent: string[] = [];
  const saved: { name: string; text: string }[] = [];
  const emit = (type: string, text = '') => setTimeout(() => window.amN?.(type, text), 1);
  const store = (key: string) => localStorage.getItem('native_' + key) ?? '';
  let open = false;

  /** Кадри ISO-TP з адресою блока двигуна. */
  const frames = (hex: string): string => {
    const length = hex.length / 2;
    if (length <= 7) return '7E8' + length.toString(16).padStart(2, '0') + hex;
    const lines = ['7E81' + length.toString(16).padStart(3, '0') + hex.slice(0, 12)];
    for (let i = 12, n = 1; i < hex.length; i += 14, n = (n + 1) % 16) {
      lines.push('7E82' + n.toString(16) + hex.slice(i, i + 14).padEnd(14, '0'));
    }
    return lines.join('\r');
  };
  const supported = (base: number): string => {
    const has = (pid: number) =>
      Object.keys(data).some((k) => k === '01' + pid.toString(16).toUpperCase().padStart(2, '0'));
    let bits = '';
    for (let i = 1; i <= 32; i++) bits += has(base + i) || (i === 32 && base < 0x40) ? '1' : '0';
    return parseInt(bits, 2).toString(16).toUpperCase().padStart(8, '0');
  };
  const answer = (cmd: string): string => {
    if (cmd === 'ATZ') return 'ELM327 v2.1';
    if (cmd.startsWith('AT')) return 'OK';
    if (cmd === '03')
      return frames(faults ? '43' + (faults.length / 4).toString(16).padStart(2, '0') + faults : '4300');
    if (cmd === '07' || cmd === '0A') return frames(cmd === '07' ? '4700' : '4A00');
    if (/^01[024]0$/.test(cmd)) return frames('41' + cmd.slice(2) + supported(parseInt(cmd.slice(2), 16)));
    const pid = cmd.startsWith('01') ? cmd.slice(0, 4) : cmd;
    if (!(pid in data)) return cmd.startsWith('22') ? frames('7F2231') : 'NO DATA';
    return frames(
      (parseInt(pid.slice(0, 2), 16) + 0x40).toString(16).toUpperCase() + pid.slice(2) + data[pid],
    );
  };

  window.car = {
    sent,
    saved,
    unplug: () => {
      open = false;
      emit('close');
    },
  };
  window.AstraNative = {
    connect: () => {
      open = paired;
      if (paired) emit('open', 'V-LINK');
      else emit('fail', 'Серед спарених пристроїв немає V-LINK.');
    },
    write: (text) => {
      const cmd = text.trim();
      sent.push(cmd);
      if (open) emit('data', answer(cmd) + '\r\r>');
    },
    close: () => (open = false),
    keep: () => {},
    auto: () => false,
    setAuto: () => {},
    log: () => '[]',
    bg: () => JSON.stringify(background ?? {}),
    bgLog: () => log.map((r) => JSON.stringify(r)).join('\n'),
    bgSince: (time) =>
      log
        .filter((r) => r.t > +time)
        .map((r) => JSON.stringify(r))
        .join('\n'),
    row: (json) => void log.push(JSON.parse(json)),
    bgClear: () => {},
    plan: () => {},
    setDist: (km) => localStorage.setItem('native_dist', String(km)),
    getDist: () => store('dist'),
    setSync: (key) => localStorage.setItem('native_sync', key),
    remind: () => {},
    voice: () => {},
    scale: () => {},
    save: (name, text) => {
      saved.push({ name, text });
      return 'Завантаження/' + name;
    },
    devices: () => JSON.stringify(paired ? [{ n: 'V-LINK', a: '00:11', on: true }] : []),
    choose: () => {},
    free: () => true,
    battery: () => {},
    settings: () => {},
    test: () => {},
    copy: () => {},
  };
}

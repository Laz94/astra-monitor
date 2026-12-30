import { readFileSync } from 'node:fs';

/** Справжня розмітка програми: функції гаража після зміни даних перемальовують екран. */
const html = readFileSync('index.html', 'utf8');
document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));

let sent = '[]';
window.AstraNative = { remind: (list: string) => void (sent = list) } as unknown as AstraNative;
/** Останній список нагадувань, переданий Android-оболонці. */
export const reminders = (): { k: string; x: string; at: number }[] => JSON.parse(sent);

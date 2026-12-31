import { $, patchHtml } from '../app/dom';
import { native } from '../app/platform';
import { store } from '../app/state';
import { isNewer } from '../core/version';

const CHECK_EVERY = 86_400_000;
const RELEASE = 'https://raw.githubusercontent.com/Laz94/astra-monitor/apk/version.json';
export const APK = 'https://github.com/Laz94/astra-monitor/raw/apk/astra-monitor.apk';

/** Android-застосунок везе код у собі, тож раз на день питає GitHub, чи є новіша збірка. */
export async function checkUpdate(): Promise<void> {
  if (!native?.version) return;
  draw(store.get('newest', ''));
  if (Date.now() - store.get('updT', 0) < CHECK_EVERY) return;
  try {
    const response = await fetch(RELEASE, { cache: 'no-store', credentials: 'omit' });
    const { version } = await response.json();
    store.set('updT', Date.now());
    store.set('newest', String(version));
    draw(String(version));
  } catch {
    // без інтернету перевіримо наступного разу
  }
}

function draw(newest: string): void {
  const current = native!.version!();
  patchHtml(
    $('upd'),
    newest && isNewer(newest, current)
      ? `<a class="panel note" href="${APK}"><p style="flex:1"><b>Є нова версія ${newest.replace(/[^\d.]/g, '')}</b><br><span class="mut sm">У тебе ${current}. Встановлюється поверх, дані лишаються.</span></p><span class="btn pri">Оновити</span></a>`
      : '',
  );
}

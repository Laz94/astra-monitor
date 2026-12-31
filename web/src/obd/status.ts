import { openGuide } from '../features/guide';
import { $, openSheet } from '../app/dom';
import { browser, hasSerial, isViewer, native } from '../app/platform';
import { render } from '../app/render';
import { navigate } from '../app/router';
import { app, store } from '../app/state';
import { dateTime, escapeHtml } from '../core/format';
import { connect, connectionLost } from './session';
import { knownPorts } from './transport';
import { reconnect } from '../sync/sync';

const REFRESH = 'M20 11a8 8 0 1 0-2 6.5M20 5v6h-6';

export function drawStatus(dot?: string, title?: string, note?: string) {
  const d = {
    demo: ['', 'Підключити адаптер', 'Зараз демо, цифри вигадані', 'Демо'],
    on: ['on', app.adapter.name || 'Підключено', 'Живі дані. Натисни, щоб відключити', "На зв'язку"],
    off: [
      'off',
      isViewer ? 'Оновити дані' : 'Підключити знову',
      app.backgroundAt
        ? 'Дані за ' + dateTime(app.backgroundAt)
        : Object.keys(app.values).length
          ? 'Показані останні відомі дані'
          : 'Даних ще немає',
      isViewer ? 'Перегляд' : 'Офлайн',
    ],
  }[app.mode];
  if (isViewer && app.mode === 'demo') {
    d[1] = app.syncKey ? 'Оновити дані' : 'Як побачити дані авто';
    if (app.syncKey) {
      d[2] = 'Чекаю на перші дані з Android';
    }
  }
  if (isViewer) $('conI').setAttribute('d', REFRESH);
  document.body.classList.toggle('m-off', app.mode === 'off');
  $('dot').className = dot ?? d[0];
  $('stT').textContent = title ?? d[1];
  $('stS').textContent = note ?? d[2];
  $('pT').textContent = title ? "З'єднання" : d[3];
  // велика кнопка лише там, де без неї нічого не почнеться; далі це рядок стану
  $('conBtn').className = app.mode === 'on' || Object.keys(app.values).length ? 'q' : 'pri';
  if (app.mode === 'demo') $('conBtn').className = 'pri';
}

export const explainMissingPort = () => {
  openSheet(
    `<h1>V-LINK не було у списку?</h1><p>Найчастіше Chrome бракує дозволу, про який він сам не питає.</p><ol style="padding-left:20px;margin:12px 0;line-height:1.6"><li>Налаштування телефона → Програми → Chrome → Дозволи → <b>Пристрої поблизу</b> → Дозволити.</li><li>Налаштування → Bluetooth: V-LINK має бути серед <b>спарених</b>. Якщо ні, спар, PIN 1234 або 0000.</li><li>Повністю закрий Chrome і відкрий знову.</li></ol><button class="btn pri w" id="nA">Спробувати ще раз</button><button class="btn w" id="nB2">Шукати без фільтра</button><button class="btn w" data-x>Закрити</button>`,
  );
  $('nA').onclick = () => connect('new');
  $('nB2').onclick = () => connect('any');
};

export const explainBlockedBluetooth = () =>
  openSheet(
    `<h1>Тут Bluetooth закритий</h1><p>Ця сторінка не має доступу до адаптера. Це обмеження браузера, з адаптером усе гаразд.</p><p>Відкрий додаток у <b>Chrome на Android</b> за його власною адресою, а тут можна дивитись демо.</p><button class="btn pri w" data-x>Зрозуміло</button>`,
  );

export async function openConnectSheet() {
  if (native) {
    const D = JSON.parse(native.devices());
    const cur = D.find((d) => d.on);
    openSheet(
      `<h1>Підключення</h1><p>${cur ? 'Адаптер: <b>' + escapeHtml(cur.n || cur.a) + '</b>. Увімкни запалювання, закрий Car Scanner і OPL Monitor.' : 'Спар V-LINK у налаштуваннях Bluetooth телефона, PIN 1234 або 0000, і повернись сюди.'}</p><button class="btn pri w" id="cS">Підключити</button>${D.length > 1 ? `<label>Інший адаптер<select id="cD">${D.map((d) => `<option value="${escapeHtml(d.a)}" ${d.on ? 'selected' : ''}>${escapeHtml(d.n || d.a)}</option>`).join('')}</select></label>` : ''}<button class="btn w" data-x>Закрити</button>`,
    );
    $('cS').onclick = () => connect('nat');
    if ($('cD')) {
      $('cD').onchange = (e) => native.choose(e.target.value);
    }
    return;
  }
  const spp = hasSerial();
  const and = /Android/.test(navigator.userAgent);
  const ble = !!browser.bluetooth;
  if (!spp && browser.serial) {
    return explainBlockedBluetooth();
  }
  if (!spp && !ble) {
    return openSheet(
      `<h1>Потрібен Chrome на Android</h1><p>${and ? 'Цей браузер не вміє працювати з V-LINK. Онови <b>Chrome</b> до версії 138 або новішої й відкрий додаток у ньому.' : 'V-LINK має класичний Bluetooth, тому додаток працює з ним лише на Android у Chrome 138 або новішому.'}</p><button class="btn pri w" data-x>Зрозуміло</button>`,
    );
  }
  const known = spp ? (await knownPorts()).length : 0;
  openSheet(
    `<h1>Підключення</h1>${spp ? `${known ? '<p>Адаптер уже знайомий. Увімкни запалювання, закрий Car Scanner і OPL Monitor.</p>' : `<ol style="padding-left:20px;margin:12px 0;line-height:1.6"><li>Встав адаптер, увімкни запалювання.</li><li>У налаштуваннях Bluetooth телефона спар <b>V-LINK</b>. PIN зазвичай 1234 або 0000.</li><li>Закрий Car Scanner і OPL Monitor.</li><li>Натисни кнопку й вибери V-LINK.</li></ol>`}<button class="btn pri w" id="cS">Підключити V-LINK</button>${known ? '<button class="btn w" id="cN">Вибрати інший адаптер</button>' : ''}` : ''}${ble ? `<details style="margin-top:14px"><summary>Адаптер з Bluetooth LE</summary><p>Для адаптерів, що називаються IOS-Vlink або подібно.</p><button class="btn w" id="cB">Шукати LE-адаптер</button><button class="btn w" id="cA" style="margin-bottom:14px">Показати всі пристрої</button></details>` : ''}<button class="btn w" data-x>Закрити</button>`,
  );
  for (const [i, k] of [
    ['cS', 'spp'],
    ['cN', 'new'],
    ['cB', 'ble'],
    ['cA', 'all'],
  ]) {
    if ($(i)) {
      $(i).onclick = () => connect(k);
    }
  }
}

export function initStatus() {
  $('hlp').onclick = () =>
    openGuide(
      app.tab === 'car' && app.mode !== 'on'
        ? 'con'
        : app.tab === 'more' && app.moreView === 'tool'
          ? 'find'
          : app.tab,
    );
  $('first').onclick = () => openGuide('con');
  $('first').hidden =
    !!native ||
    !!store.get('gd', 0) ||
    !!store.get('sk', '') ||
    !!store.get('gar', null) ||
    !!/[#&]k=/.test(location.hash);
  $('pill').onclick = () => $('conBtn').click();
  $('conBtn').onclick = () => {
    if (app.mode === 'on') {
      app.manualDisconnect = 1;
      const l = app.link;
      connectionLost();
      try {
        l?.close();
      } catch {}
      return;
    }
    if (isViewer) {
      if (app.syncKey) {
        return reconnect();
      }
      navigate('more');
      app.moreView = 'set';
      return render(true);
    }
    openConnectSheet();
  };
}

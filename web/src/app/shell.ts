import { $ } from './dom';
import { native } from './platform';
import { app } from './state';

const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent);

/** Робота без інтернету й іконка на головному екрані. */
export function installShell(): void {
  // iPhone без маніфесту зберігає в іконці всю адресу разом із ключем обміну після #
  if (!isApple && !native) {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = './manifest.webmanifest';
    document.head.append(link);
  }
  const workers = navigator.serviceWorker;
  if (!workers || !import.meta.env.PROD) return;
  if (native?.version) {
    // новіший застосунок везе всі файли в собі, кеш браузера йому лише заважав би
    void workers.getRegistrations().then((all) => all.forEach((r) => r.unregister()));
  } else {
    keepFresh(workers);
  }
}

/** Не перериваємо людину: відкрите вікно, набір тексту або живе з'єднання з авто. */
const isBusy = () =>
  app.mode === 'on' ||
  !$('sh').hidden ||
  /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '');

/**
 * Іконка на iPhone днями не перезапускається, а лише прокидається. Тому нову версію
 * шукаємо після кожного пробудження і одразу на неї переходимо.
 */
function keepFresh(workers: ServiceWorkerContainer): void {
  let isInstalled = !!workers.controller;
  let isWaiting = false;
  const apply = () => {
    if (isWaiting && !isBusy()) {
      isWaiting = false;
      location.reload();
    }
  };
  workers.addEventListener('controllerchange', () => {
    isWaiting = isInstalled;
    isInstalled = true;
    apply();
  });
  setInterval(apply, 5000);
  void workers
    .register('./sw.js', { updateViaCache: 'none' })
    .then((registration?: ServiceWorkerRegistration) => {
      const check = () => {
        if (document.visibilityState === 'visible') registration?.update().catch(() => {});
      };
      document.addEventListener('visibilitychange', check);
      window.addEventListener('pageshow', check);
      setInterval(check, 30 * 60_000);
    })
    .catch(() => {});
}

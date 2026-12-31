import { native } from './platform';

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
    void workers.register('./sw.js').catch(() => {});
  }
}

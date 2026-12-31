import { native } from './platform';
import { app } from './state';
import { escapeHtml } from '../core/format';

/** Елемент за id. Розмітка статична, тож тип звужує той, хто викликає. */
export const $ = (id: string): any => document.getElementById(id);

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function shareFile(name: string, text: string, type = 'text/csv') {
  if (native && native.save) {
    const p = native.save(name, text);
    return toast(p ? 'Збережено: ' + p : 'Не вдалося зберегти файл');
  }
  try {
    const f = new File([text], name, {
      type,
    });
    if (
      navigator.canShare?.({
        files: [f],
      })
    ) {
      await navigator.share({
        files: [f],
      });
      return;
    }
  } catch (e) {
    if (e.name === 'AbortError') {
      return;
    }
  }
  copyText(text);
}

export async function copyText(t: string) {
  if (native) {
    native.copy(t);
    return toast('Скопійовано');
  }
  try {
    await navigator.clipboard.writeText(t);
    toast('Скопійовано');
  } catch {
    openSheet(
      `<h1>Скопіюй вручну</h1><textarea rows="12" id="cpT">${escapeHtml(t)}</textarea><button class="btn w" data-x>Закрити</button>`,
    );
    $('cpT').select();
  }
}

export function openSheet(h: string) {
  app.openSensorId = null;
  $('shB').innerHTML = h;
  $('sh').hidden = false;
}

export function closeSheet() {
  $('sh').hidden = true;
  app.openSensorId = null;
}

export function toast(m: string) {
  $('toast').textContent = m;
  $('toast').hidden = false;
  clearTimeout(app.toastTimer);
  app.toastTimer = setTimeout(() => ($('toast').hidden = true), 3200);
}

export const setText = (i, t) => {
  if ($(i).textContent !== t) {
    $(i).textContent = t;
  }
};

export const statusColor = (c) =>
  ({
    ok: '#7fd1a0',
    warn: '#f2b33d',
    bad: '#ff6a5c',
  })[c] || '#c9cdd1';

export function morph(a, b) {
  const x = [...a.childNodes];
  const y = [...b.childNodes];
  y.forEach((n, i) => {
    const o = x[i];
    if (!o) {
      return a.append(n);
    }
    if (o.nodeName !== n.nodeName || (o.nodeType === 1 && o.dataset?.s !== n.dataset?.s)) {
      return o.replaceWith(n);
    }
    if (n.nodeType === 3) {
      if (o.data !== n.data) {
        o.data = n.data;
      }
      return;
    }
    for (const t of n.attributes || []) {
      if (o.getAttribute(t.name) !== t.value) {
        o.setAttribute(t.name, t.value);
      }
    }
    morph(o, n);
  });
  x.slice(y.length).forEach((n) => n.remove());
}

export function patchHtml(el, h) {
  if (el._h === h) {
    return;
  }
  el._h = h;
  const t = document.createElement('template');
  t.innerHTML = h;
  morph(el, t.content);
}

export function initDom() {
  /* шторку можна змахнути вниз */
  {
    const B = $('shB').parentElement === $('sh') ? $('shB') : $('sh').firstElementChild;
    let y = 0;
    let d = 0;
    let on = false;
    B.addEventListener(
      'touchstart',
      (e) => {
        on = B.scrollTop <= 0 && !e.target.closest('input,select,textarea');
        y = e.touches[0].clientY;
        d = 0;
      },
      {
        passive: true,
      },
    );
    B.addEventListener(
      'touchmove',
      (e) => {
        if (!on) {
          return;
        }
        d = e.touches[0].clientY - y;
        if (d > 0 && B.scrollTop <= 0) {
          B.style.transform = `translateY(${d}px)`;
          B.style.transition = 'none';
        } else {
          d = 0;
          B.style.transform = '';
        }
      },
      {
        passive: true,
      },
    );
    const end = () => {
      if (!on) {
        return;
      }
      B.style.transition = 'transform .22s';
      if (d > 110) {
        B.style.transform = 'translateY(100%)';
        setTimeout(() => {
          closeSheet();
          B.style.transform = B.style.transition = '';
        }, 200);
      } else {
        B.style.transform = '';
      }
      on = false;
    };
    B.addEventListener('touchend', end);
    B.addEventListener('touchcancel', end);
  }
}

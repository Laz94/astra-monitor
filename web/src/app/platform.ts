/* Android-застосунок: Bluetooth дає власна оболонка, а не браузер */
export const native = window.AstraNative;

/** Нестандартні API браузера, яких немає в типах TypeScript. */
export const browser = navigator as any;

export const hasSerial = (): boolean => {
  if (!browser.serial) {
    return false;
  }
  const d = document as any;
  const p = d.permissionsPolicy || d.featurePolicy;
  try {
    return !p || !p.features().includes('serial') || p.allowsFeature('serial');
  } catch {
    return true;
  }
};

/* ---- обмін між телефонами: зашифровані дані через відкриті MQTT-сервери, без акаунтів.
   Кожен пристрій пише у свою гілку теми й читає всі. Ключ є лише в телефонах (посилання після #k=) ---- */
export const isViewer = !native && !browser.bluetooth && !hasSerial();

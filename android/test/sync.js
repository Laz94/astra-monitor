// Жива перевірка: сторінка у браузері отримує запис, який щойно відправив MqttTest.java
const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' });
  const p = await c.newPage(); p.on('pageerror', e => console.log('PAGE ERR', e.message)); p.on('console', m => console.log('LOG', m.text().slice(0, 200)));
  await p.addInitScript(() => { for (const k of ['bluetooth', 'serial']) Object.defineProperty(Navigator.prototype, k, { value: undefined }); });
  await p.goto('http://localhost:8123/index.html#k=00112233445566778899aabbccddeeff'); await p.waitForTimeout(10000);
  console.log('SYNC', await p.evaluate(() => [document.getElementById('syn').innerText.split('\n')[0], document.getElementById('stS').textContent, localStorage.am_trips, localStorage.am_full, socks.map(q => q.u + ' ' + !!q.ok).join(' ')].join(' | ')));
  await p.click('[data-x]').catch(() => {}); await p.waitForTimeout(500); await p.screenshot({ path: 'out/sync.png' }); await b.close();
})().catch(e => { console.log('SYNC FAIL', e.message); process.exit(0); });

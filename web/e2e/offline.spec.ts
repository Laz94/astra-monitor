import { expect, tab, test } from './support/phones';

test('після першого відкриття працює без інтернету й не звертається до чужих сайтів', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const foreign: string[] = [];
  context.on('request', (r) => {
    const { origin, protocol } = new URL(r.url());
    if (protocol.startsWith('http') && origin !== 'http://localhost:4173') foreign.push(r.url());
  });
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() =>
      page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('astra-app')).length),
    )
    .toBe(1);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#nav')).toBeVisible();
  for (const name of ['DPF', 'Гараж', 'Помилки', 'Ще', 'Авто']) await tab(page, name);
  await expect(page.locator('#carImg')).toHaveJSProperty('complete', true);
  expect(await page.locator('#carImg').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('16px "Sofia Sans Variable"', 'Їжак'))).toBe(true);
  expect(foreign).toEqual([]);
  await context.close();
});

test('політика безпеки не дає виконати чужий код', async ({ page }) => {
  await page.goto('/');
  const ran = await page.evaluate(async () => {
    const script = document.createElement('script');
    script.textContent = 'window.hacked = 1';
    document.body.append(script);
    const blocked = await fetch('https://example.com').then(
      () => false,
      () => true,
    );
    return { inline: 'hacked' in window, blocked };
  });
  expect(ran).toEqual({ inline: false, blocked: true });
});

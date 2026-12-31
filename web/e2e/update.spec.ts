import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { expect, test } from '@playwright/test';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

/** Сайт, який можна «оновити» посеред тесту. */
async function site() {
  let release = 1;
  const server = createServer(async (request, response) => {
    const name = new URL(request.url!, 'http://x').pathname.replace(/^\/$/, '/index.html');
    try {
      let body: Buffer | string = await readFile(join('dist', name));
      if (name === '/index.html') body = body.toString().replace('<body', `<body data-release="${release}"`);
      if (name === '/sw.js') body = body.toString().replaceAll('astra-app-', `astra-app-r${release}-`);
      response.setHeader('content-type', TYPES[extname(name)] ?? 'application/octet-stream');
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((done) => server.listen(0, done));
  const { port } = server.address() as { port: number };
  return { url: `http://localhost:${port}/`, publish: () => release++, close: () => server.close() };
}

test('після пробудження програма сама переходить на нову версію, але не з-під рук', async ({ page }) => {
  const { url, publish, close } = await site();
  const wake = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const release = (n: number) => page.locator(`body[data-release="${n}"]`);

  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.evaluate(() => localStorage.setItem('am_test', '1'));
  publish();
  await wake();
  await expect(release(2)).toBeAttached({ timeout: 15_000 });
  expect(await page.evaluate(() => localStorage.getItem('am_test'))).toBe('1');

  await page.getByRole('button', { name: 'Порадник' }).click();
  publish();
  await wake();
  await expect
    .poll(() => page.evaluate(async () => (await caches.keys()).some((k) => k.includes('-r3-'))))
    .toBe(true);
  await page.waitForTimeout(6000);
  await expect(release(2)).toBeAttached();
  await page.locator('#sh [data-x]').first().click();
  await expect(release(3)).toBeAttached({ timeout: 15_000 });
  close();
});

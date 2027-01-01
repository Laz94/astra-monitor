import { expect, tab, test } from './support/phones';

const session = (date: string, avg: string, extra = '') =>
  `===== LOG STARTED: ${date} 10:00:00=====\n0100\n7E8064100983B0013\n\n>2220F7\n7E8056220F7${avg}\n\n>0105\n7E803410578\n\n>${extra}`;
/** Вигаданий лог: інтервал між випалами 360 км, через рік 300 км, і стара помилка свічки */
const LOG = session('20.08.2025', '0168', '03\n7E80443010672\n\n>') + session('10.08.2026', '012C');

test('лог Car Scanner стає історією в програмі й на iPhone', async ({ android, iphone }) => {
  const page = await android({}, '/#k=0123456789abcdef0123456789abcdef');
  await tab(page, 'Ще');
  await page.locator('#mSeg [data-k="set"]').click();
  await page
    .locator('#csF')
    .setInputFiles({ name: 'log.txt', mimeType: 'text/plain', buffer: Buffer.from(LOG) });
  await expect(page.locator('#csN')).toContainText('днів 2, помилок 1');

  await tab(page, 'DPF');
  await expect(page.locator('#dpfT')).toContainText('360 → 300');
  await tab(page, 'Помилки');
  await page.locator('#errL summary').click();
  await expect(page.locator('#errL')).toContainText('P0672');

  const phone = await iphone('/#k=0123456789abcdef0123456789abcdef');
  await expect.poll(() => phone.evaluate(() => localStorage.getItem('am_dtcH'))).toContain('P0672');
  await expect(phone.locator('#dpfT')).toContainText('360 → 300');
});

import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { seedGarage } from './support/phones';

/** Справжні публічні сервери з вигаданими даними. Потребує інтернету, тому лише за LIVE_BROKERS. */
test.skip(!process.env.LIVE_BROKERS, 'потрібен інтернет і LIVE_BROKERS=1');

test('два телефони обмінюються через справжні сервери', async ({ browser }) => {
  const link = `/#k=${randomBytes(16).toString('hex')}`;
  const [first, second] = await Promise.all(
    [1, 2].map(async () => (await browser.newContext({ serviceWorkers: 'block' })).newPage()),
  );
  await first.goto(link);
  await seedGarage(first);
  await expect(first.locator('#syn')).toContainText('Обмін працює', { timeout: 20_000 });
  await first.waitForTimeout(3000);
  await second.goto(link);
  await expect(second.locator('#homeG')).toContainText(/150\s000/, { timeout: 25_000 });

  // прибираємо за собою
  await first.evaluate(() => document.getElementById('syP')!.click());
  await first.evaluate(() => document.getElementById('pvT')!.click());
  await first.waitForTimeout(1500);
});

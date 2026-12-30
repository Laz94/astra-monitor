import { closeSheet, expect, seedGarage, tab, test } from './support/phones';

test('із нуля: дані авто, план, сервіс і нагадування', async ({ android }) => {
  const page = await android();
  await tab(page, 'Гараж');
  await page.getByRole('button', { name: 'Почати з нуля' }).click();
  await page.locator('[name=mileage]').fill('150 000');
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await page.getByRole('button', { name: 'План ТО' }).click();
  await page.locator('#gBody').getByRole('button', { name: /Олива/ }).click();
  await page.getByRole('button', { name: 'Виконано' }).click();
  await page.locator('[name=km]').fill('149000');
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.locator('#gBody').getByRole('button', { name: /Олива/ })).toContainText(/ще 14\s000 км/);
});

test('прострочене ТО видно на головному екрані й веде в план', async ({ android }) => {
  const page = await android({ background: { last: { t: Date.now(), d: { '0105': '82' } } } });
  await seedGarage(page);
  await tab(page, 'Авто');
  await expect(page.locator('#vT')).toHaveText('Пора на ТО');
  await page.locator('#vS').click();
  await expect(page.locator('#gBody')).toContainText('км понад норму');
});

test('розмітка в нотатці лишається текстом', async ({ android }) => {
  const page = await android();
  await seedGarage(page);
  await tab(page, 'Гараж');
  await page.getByRole('button', { name: 'Додати запис' }).click();
  await page.getByRole('button', { name: 'Витрата' }).click();
  await page.locator('[name=amount]').fill('10');
  await page.locator('[name=note]').fill('<img src=x onerror="window.hacked=1">');
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await page.getByRole('button', { name: 'Журнал' }).click();
  await expect(page.locator('#gBody')).toContainText('<img src=x');
  expect(await page.evaluate(() => 'hacked' in window)).toBe(false);
});

test('резервна копія під паролем відновлюється на порожньому телефоні', async ({ android }) => {
  const page = await android();
  await seedGarage(page);
  await tab(page, 'Гараж');
  await page.getByRole('button', { name: 'Резервна копія' }).click();
  await page.locator('#bkP').fill('дуже довгий пароль');
  await page.getByRole('button', { name: 'Зберегти файл' }).click();
  await expect.poll(() => page.evaluate(() => window.car.saved.length)).toBe(1);
  const [{ name, text }] = await page.evaluate(() => window.car.saved);
  expect(name).toMatch(/^astra-\d{4}-\d\d-\d\d\.astra$/);
  expect(text).not.toContain('W0L');

  const fresh = await android();
  await tab(fresh, 'Гараж');
  await fresh.getByRole('button', { name: 'Відновити з копії' }).click();
  await fresh
    .locator('#bkF')
    .setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
  await fresh.locator('#bkQ').fill('не той пароль');
  await fresh.getByRole('button', { name: 'Відновити', exact: true }).click();
  await expect(fresh.locator('#toast')).toContainText('Неправильний пароль');
  await fresh.locator('#bkQ').fill('дуже довгий пароль');
  await fresh.getByRole('button', { name: 'Відновити', exact: true }).click();
  await expect(fresh.locator('#gBody')).toContainText(/150\s000/);
});

test('чек читається в телефоні й заповнює форму', async ({ android }) => {
  const page = await android();
  await seedGarage(page);
  // чек малює сам тест: справжніх чеків у репозиторії немає
  const picture = await page.evaluate(() => {
    const lines = [
      'ORLEN STACJA PALIW',
      '2026-01-08 17:42',
      'PARAGON FISKALNY',
      'DIESEL',
      '41,24 L x 6,97 287,44',
      'PTU 23% 53,75',
      'SUMA PLN 287,44',
    ];
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 90 + lines.length * 70;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#e9e6df';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = '#4a4a4a';
    c.font = '44px monospace';
    lines.forEach((line, i) => c.fillText(line, 50, 90 + i * 70));
    return canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
  });
  await page.getByRole('button', { name: 'Чек' }).first().click();
  await page
    .locator('#rcF')
    .setInputFiles({ name: 'chek.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(picture, 'base64') });
  await expect(page.locator('[name=liters]')).toHaveValue('41.24', { timeout: 30_000 });
  await expect(page.locator('[name=amount]')).toHaveValue('287.44');
  await expect(page.locator('[name=price]')).toHaveValue('6.97');
  await expect(page.locator('[name=date]')).toHaveValue('2026-01-08');
  await closeSheet(page);
});

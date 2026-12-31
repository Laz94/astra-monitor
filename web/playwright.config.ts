import { defineConfig, devices } from '@playwright/test';

const phone = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  locale: 'uk-UA',
  timezoneId: 'Europe/Warsaw',
};

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    {
      name: 'chrome',
      use: { ...phone, browserName: 'chromium', channel: process.env.CI ? undefined : 'chrome' },
    },
    // Рушій Safari: саме він працює в іконці на iPhone
    ...(process.env.WEBKIT
      ? [{ name: 'safari', testMatch: /iphone/, use: { ...devices['iPhone 14'], ...phone } }]
      : []),
  ],
});

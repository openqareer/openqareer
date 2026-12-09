import { defineConfig, devices } from '@playwright/test';

// Сверка состояний кабинета с макетами v2: отдельный запуск, в основной набор не входит.
const port = Number(process.env.E2E_PORT ?? 4174);

export default defineConfig({
  testDir: './e2e/b640/parity',
  testMatch: '**/*.measure.ts',
  fullyParallel: false,
  workers: 2,
  retries: 0,
  reporter: 'line',
  use: { baseURL: `http://127.0.0.1:${port}`, reducedMotion: 'reduce' },
  projects: [
    {
      name: 'desktop-1440',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile-390',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});

import { defineConfig, devices } from '@playwright/test';

// e2e идут на собранной версии: один процесс отдает сайт и API, база отдельная (var/e2e.db).
const PORT = 5193;

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e-artifacts/results',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: 'e2e-artifacts/report', open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /mobile/ },
  ],
  webServer: {
    command: 'npm run build && node --disable-warning=ExperimentalWarning server/index.ts --prod',
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    // LICHESS_URL на закрытый порт: e2e не ходят в интернет и проверяют сайт при недоступном Lichess.
    env: {
      API_PORT: String(PORT),
      CHESS_DB: 'var/e2e.db',
      CHESS_DB_RESET: '1',
      LICHESS_URL: 'http://127.0.0.1:9',
      LICHESS_TIMEOUT_MS: '2000',
      REGISTER_LIMIT_IP: '200',
    },
  },
});

import { defineConfig, devices } from '@playwright/test';

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '.env') });

const CI = !!process.env.CI
export default defineConfig({
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // The CI runner has 4 cores and Playwright would pick 2 workers; the server and Postgres are light enough for 3.
  workers: process.env.CI ? 3 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'html',
  use: {
    actionTimeout: 10_000,
    trace: 'on-first-retry',
  },
  webServer: {
    command: CI ? 'npm run build && npm run preview -- --port 5173' : 'npm run dev',
    cwd: '../frontend',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },


  /* Configure projects for major browsers */
  projects: [
    {
      name: 'api',
      testDir: './specs/api',
      use: {baseURL: 'http://localhost:8088'},

    },
    {
      name: 'ui-chromium',
      testDir: './specs/ui',
      use:{...devices['Desktop Chrome'], baseURL:'http://localhost:5173'}
    },
    {
      name: 'ui-mobile-ios',
      testDir: './specs/ui',
      use:{...devices['iPhone 17 Pro'], baseURL:'http://localhost:5173'}
    },
    {
      name: 'ui-mobile-android',
      testDir:'./specs/ui',
      use:{...devices['Galaxy S24'], baseURL:'http://localhost:5173'}
    }

  ],

});

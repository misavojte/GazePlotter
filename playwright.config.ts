import { defineConfig } from '@playwright/test'

/**
 * Layout check (e2e/layout.e2e.ts): the Prepare views on a stress-sized
 * study at three window sizes, checked by the layout rules. Uses the
 * installed Google Chrome (no browser download) and the running dev
 * server, starting one only when none runs. Results and screenshots go to
 * a .noindex folder in node_modules (kept out of git and Spotlight).
 *
 *   npm run layout                 every view, every size
 *   npm run layout -- -g events    only views whose name matches
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  // The motion and zoom checks have their own configs (npm run motion, npm run zoom).
  testIgnore: ['motion.e2e.ts', 'zoom.e2e.ts'],
  outputDir: 'node_modules/.playwright.noindex',
  reporter: 'list',
  workers: 1,
  timeout: 120_000,
  use: {
    baseURL: 'http://localhost:5173',
    channel: 'chrome',
    headless: true,
    actionTimeout: 15_000,
  },
  webServer: {
    command: 'npm run dev -- --port 5173 --strictPort',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'laptop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'small', use: { viewport: { width: 1100, height: 720 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
  ],
})

import { defineConfig } from '@playwright/test'

/**
 * Motion check (e2e/motion.e2e.ts): zoom, pan, resize, drag and load on the
 * demo board and on a 50 plot board, measured frame by frame. One project
 * per run: a device scale factor and a CPU slowdown (metadata.cpu, set
 * through the DevTools protocol by the spec).
 *
 * Runs the installed Google Chrome with a window (placed off screen), not
 * headless: frame pacing and canvas readback in headless Chrome differ from
 * the browser people use, and the numbers must be the ones they see.
 * MOTION_HEADLESS=1 runs headless, to compare.
 *
 * Run on mains power with the display awake (on a Mac: caffeinate -dims npm
 * run motion). On a low battery or with the display asleep the system paints
 * at 30 Hz; the spec measures the idle frame gap first and rejects such a run.
 *
 *   npm run motion                         every board, every run
 *   npm run motion -- --project dsf2-cpu1  one run
 *   npm run motion -- -g demo              one board
 *
 * Results: node_modules/.motion.noindex/results/<run>-<board>.json
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: 'motion.e2e.ts',
  outputDir: 'node_modules/.motion.noindex/artifacts',
  reporter: 'list',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 900_000,
  use: {
    baseURL: 'http://localhost:5173',
    channel: 'chrome',
    headless: process.env.MOTION_HEADLESS === '1',
    viewport: { width: 1600, height: 1000 },
    actionTimeout: 15_000,
    launchOptions: {
      args: [
        '--window-position=4000,4000',
        '--window-size=1700,1100',
        // A window nobody sees must keep its full frame rate.
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--disable-background-timer-throttling',
      ],
    },
  },
  webServer: {
    command: 'npm run dev -- --port 5173 --strictPort',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'dsf2-cpu1', use: { deviceScaleFactor: 2 }, metadata: { cpu: 1 } },
    { name: 'dsf2-cpu6', use: { deviceScaleFactor: 2 }, metadata: { cpu: 6 } },
    { name: 'dsf1-cpu1', use: { deviceScaleFactor: 1 }, metadata: { cpu: 1 } },
  ],
})

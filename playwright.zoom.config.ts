import { defineConfig } from '@playwright/test'

/**
 * Zoom check (e2e/zoom.e2e.ts): every plot of the demo board, and of a study
 * file given in ZOOM_STUDY, photographed and measured at a ladder of board
 * zooms. Device scale factor 1: the layout is the same at every ratio, and the
 * photographs stay small enough to read by eye.
 *
 *   npm run zoom
 *   ZOOM_STUDY=/path/to/study.gazeplotter npm run zoom
 *   ZOOM_URL=http://localhost:5180 npm run zoom     a server of its own
 *
 * Results: node_modules/.zoom.noindex/<board>/
 */
const baseURL = process.env.ZOOM_URL ?? 'http://localhost:5173'

export default defineConfig({
  testDir: 'e2e',
  testMatch: 'zoom.e2e.ts',
  outputDir: 'node_modules/.zoom.noindex/artifacts',
  reporter: 'list',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 1_800_000,
  use: {
    baseURL,
    channel: 'chrome',
    headless: true,
    viewport: { width: 1600, height: 1000 },
    deviceScaleFactor: 1,
    actionTimeout: 30_000,
  },
  webServer: process.env.ZOOM_URL
    ? undefined
    : { command: 'npm run dev -- --port 5173 --strictPort', url: baseURL, reuseExistingServer: true, timeout: 120_000 },
})

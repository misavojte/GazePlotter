import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { sveltekit } from '@sveltejs/kit/vite'
import { defineConfig } from 'vitest/config'
import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  plugins: [sveltekit()],
  // The font tables are a binary the command line inlines (`?inline`, src/cli/font.ts); the app fetches them (`?url`).
  assetsInclude: ['**/*.fonttable'],
  worker: {
    // ES-format worker so the ingest worker can code-split: workspace parsing
    // (whose migration chain materializes metric instances through the metric
    // registry) loads as a lazy chunk instead of sitting in the stream-parsing
    // worker's startup bundle. The app already requires module-worker-capable
    // browsers (`new Worker(..., { type: 'module' })`).
    format: 'es',
  },
  server: {
    fs: {
      allow: ['docs'],
    },
  },
  test: {
    include: ['tests/**/*.{test,spec}.{js,ts}'],
    // Node globals, but modules compiled for the CLIENT (the code the app
    // runs) instead of SSR — see tests/env/nodeClient.js.
    environment: './tests/env/nodeClient.js',
    // A component imported without a DOM must not set up the DOM: see tests/env/noDomSetup.js.
    alias: [
      {
        find: /^svelte\/internal\/init-operations$/,
        replacement: fileURLToPath(new URL('./tests/env/noDomSetup.js', import.meta.url)),
      },
    ],
    // At most 3 workers on a laptop: each holds the whole module graph, and one per core ran a 16 GB Mac out of memory. CI keeps the default.
    maxWorkers: process.env.CI ? undefined : 3,
    // Keeps compiled modules on disk between runs (keyed by file content, config and lockfile): a warm run is ~2x faster.
    // The folder ends in .noindex so Spotlight does not index its thousands of files.
    experimental: { fsModuleCache: true, fsModuleCachePath: 'node_modules/.vitest-cache.noindex' },
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
    // Versions the demo URL by content, so a stored copy never goes stale.
    __DEMO_HASH__: JSON.stringify(
      createHash('sha256')
        .update(readFileSync(new URL('./static/data/demo.gazeplotter', import.meta.url)))
        .digest('hex')
        .slice(0, 12)
    ),
  },
})

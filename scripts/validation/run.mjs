// Runs one validation script: node scripts/validation/run.mjs <script> [arguments]
//
// The scripts import GazePlotter's own readers from src/lib, some of which use
// Svelte runes, so they are bundled first the way the CLI is (vite.node.config.ts)
// into node_modules/.cache/gazeplotter-validation, then run with the arguments.
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'

const SCRIPTS = ['ivt-prolab', 'prolab-import', 'begaze-folder', 'i2mc-reference', 'i2mc-rates']
const [name, ...args] = process.argv.slice(2)
if (!SCRIPTS.includes(name ?? '')) {
  process.stderr.write(
    `Usage: node scripts/validation/run.mjs <${SCRIPTS.join('|')}> [arguments]\n`
  )
  process.exit(2)
}

const root = fileURLToPath(new URL('../..', import.meta.url))
const entry = fileURLToPath(new URL(`./${name}.ts`, import.meta.url))
const outDir = fileURLToPath(
  new URL('../../node_modules/.cache/gazeplotter-validation', import.meta.url)
)
const pkg = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
)
if (!existsSync(entry)) throw new Error(`${entry} is missing`)

await build({
  root,
  configFile: false,
  logLevel: 'warn',
  plugins: [svelte({ configFile: false })],
  resolve: {
    alias: { $lib: fileURLToPath(new URL('../../src/lib', import.meta.url)) },
  },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: {
    outDir,
    emptyOutDir: false,
    target: 'node20',
    minify: false,
    lib: {
      entry: { [name]: entry },
      formats: ['es'],
      fileName: (_, n) => `${n}.js`,
    },
    rollupOptions: {
      external: [/^svelte/, /^node:/, 'jszip'],
      output: { chunkFileNames: `${name}/[name]-[hash].js` },
    },
  },
})

process.argv = [process.argv[0], `${outDir}/${name}.js`, ...args]
await import(pathToFileURL(`${outDir}/${name}.js`).href)

/**
 * Stands in for `svelte/internal/init-operations` in tests (vite.config.ts
 * `test.alias`). Since Svelte 5.59 every component compiled for the client
 * imports that module, which reads `window` and `document` on load; before,
 * only `mount`/`hydrate` did. Tests run without a DOM (tests/env/nodeClient.js)
 * and never mount a component, they reach one only through a barrel, so the
 * setup has nothing to do here.
 */
export {}

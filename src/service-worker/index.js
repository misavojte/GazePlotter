/**
 * Default service worker from SvelteKit docs
 * See: https://kit.svelte.dev/docs#serviceworker
 *
 * Allows for offline support and caching of static assets
 *
 * Uses 'sw' instead of 'self' for better type support
 */

/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

import { base, build, files, version } from '$service-worker'

const sw = /** @type {ServiceWorkerGlobalScope} */ (
  /** @type {unknown} */ (self)
)

const CACHE = `cache-${version}`
const ASSETS = [
  ...files, // static folder
  ...build,
  // The app's page itself: stored at the first visit with the files it loads,
  // so the app opens offline after one visit, and a new version replaces the
  // old one only once it is stored whole.
  `${base}/`,
]

sw.addEventListener('install', event => {
  async function addFilesToCache() {
    const cache = await caches.open(CACHE)
    await cache.addAll(ASSETS)
  }
  event.waitUntil(addFilesToCache())
})

sw.addEventListener('activate', event => {
  // Remove previous versions only: the page keeps its own caches (datasets).
  async function deleteOldCaches() {
    for (const key of await caches.keys()) {
      if (key.startsWith('cache-') && key !== CACHE) await caches.delete(key)
    }
  }

  event.waitUntil(deleteOldCaches())
})

sw.addEventListener('fetch', event => {
  // ignore POST requests etc
  if (event.request.method !== 'GET') return

  // Cross-origin (shared datasets, extensions) and datasets go straight to the
  // network: the page streams them with progress and resume, and stores the
  // demo itself (src/routes/cachedLoader.ts). A copy here would double it.
  const url = new URL(event.request.url)
  if (url.origin !== sw.location.origin) return
  if (url.pathname.startsWith(`${base}/data/`)) return

  async function respond() {
    const cache = await caches.open(CACHE)

    // `build`/`files` can always be served from the cache
    if (ASSETS.includes(url.pathname)) {
      const response = await cache.match(url.pathname)

      if (response) {
        return response
      }
    }

    // for everything else, try the network first, but
    // fall back to the cache if we're offline
    try {
      const response = await fetch(event.request)

      // if we're offline, fetch can return a value that is not a Response
      // instead of throwing - and we can't pass this non-Response to respondWith
      if (!(response instanceof Response)) {
        throw new Error('invalid response from fetch')
      }

      if (response.status === 200) {
        cache.put(event.request, response.clone())
      }

      return response
    } catch (err) {
      const response = await cache.match(event.request)

      if (response) {
        return response
      }

      // if there's no cache, then just error out
      // as there is nothing we can do to respond to this request
      throw err
    }
  }

  event.respondWith(respond())
})

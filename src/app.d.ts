// See https://kit.svelte.dev/docs/types#app
// for information about these interfaces
declare global {
  namespace App {
    // interface Error {}
    // interface Locals {}
    // interface PageData {}
    interface PageState {
      /** How many layers (library panel, dialogs) this history entry has open
       *  (src/routes/+page.svelte), so Back closes the frontmost one. */
      layers?: number
    }
    // interface Platform {}
  }

  // Global variables defined in vite.config.ts
  const __APP_VERSION__: string
  const __BUILD_DATE__: string
  const __DEMO_HASH__: string
}

export {}

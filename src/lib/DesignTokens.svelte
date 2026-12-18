<script lang="ts" module>
  /** Overridable palette keys; values live once, in this component's CSS.
   *  Border and shadows derive from `black`, so they follow it. */
  export type GazePlotterColors = Partial<
    Record<
      | 'brand'
      | 'brandDark'
      | 'white'
      | 'lightgrey'
      | 'grey'
      | 'midgrey'
      | 'darkgrey'
      | 'black'
      | 'error'
      | 'success'
      | 'warning'
      | 'info',
      string
    >
  >

  /** Custom property name for a palette key (`brandDark` -> `--c-brand-dark`). */
  export const cssColorVar = (key: keyof GazePlotterColors): string =>
    `--c-${key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`
</script>

<script lang="ts">
  // The one pinned :global(:root) in lib: tokens are global by definition,
  // and as compiled CSS they style any host with zero setup.
  interface Props {
    /** Palette overrides; applied reactively, so hosts can theme live. */
    colors?: GazePlotterColors
  }

  const { colors }: Props = $props()

  // CSSOM, never markup: a hostile value cannot escape setProperty.
  $effect(() => {
    const style = document.documentElement.style
    const entries = Object.entries(colors ?? {}) as [
      keyof GazePlotterColors,
      string,
    ][]
    for (const [key, value] of entries) {
      style.setProperty(cssColorVar(key), value)
    }
    return () => {
      for (const [key] of entries) style.removeProperty(cssColorVar(key))
    }
  })
</script>

<style>
  @font-face { font-family: 'Figtree'; src: url('./assets/fonts/figtree-latin.woff2') format('woff2'); font-weight: 300 900; font-display: block; unicode-range: U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD; }
  @font-face { font-family: 'Figtree'; src: url('./assets/fonts/figtree-latin-ext.woff2') format('woff2'); font-weight: 300 900; font-display: block; unicode-range: U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF; }
  :global(:root) {
    --c-stimuli: #e8590c;
    --c-aois: #0ca678;
    --c-participants: #1c7ed6;
    --c-events: #d6336c;
    --c-eye-movements: #7048e8;
    --c-brand: #cd1404;
    --c-brand-dark: #a20d03;
    /* Neutrals, one job each: surface, tint (subtle surfaces, hover,
       secondary buttons), pressed fill, strong line (field borders, icons,
       disabled), muted text, ink. Hairlines use --c-border below. */
    --c-white: #ffffff;
    --c-lightgrey: #f4f4f8;
    --c-grey: #e4e5ec;
    --c-midgrey: #cdcfd9;
    --c-darkgrey: #5c5f6e; /* Slate 500 */
    /* Disabled labels, ruler ticks, the hidden-span hatch: never text that carries information alone (2.6:1). */
    --c-faint: #9a9cab; /* Slate 400 */
    --c-black: #1a1b22; /* Slate 800: the one ink for all text */
    /* Border: translucent ink for a delicate, premium feel */
    --c-border: color-mix(in srgb, var(--c-black) 10%, transparent);
    /* Floating layers (menus, modals, popovers): no shadow, a firmer hairline
       so the layer reads over busy plots. Height is tone, not blur. */
    --c-border-overlay: color-mix(in srgb, var(--c-black) 16%, transparent);
    /* A picture's placeholder (not yet decoded, none attached), and the soft
       shadow of the panels that float over pictures (tools, cards, bars). */
    --c-stage: #e9eef4;
    /* The desk: one flat, even grey a clear step under white. The plots
       lie on it as flat white sheets, the brightest thing in the window. */
    --c-canvas: #e8e9f0;
    /* The side panel: a step off white, so the white sheets on the board stay
       the brightest thing in the window. */
    --c-panel: #f7f7fa;
    --shadow-panel:
      0 1px 2px color-mix(in srgb, var(--c-black) 8%, transparent),
      0 4px 12px color-mix(in srgb, var(--c-black) 6%, transparent);
    /* Dense controls are filled wells, as in Figma's inspector: a tint and no
       line at rest; a hairline arrives with the pointer. A field reads as a
       field by its fill, value and caret. */
    --c-well: color-mix(in srgb, var(--c-black) 5%, transparent);
    --c-well-edge: transparent;
    --c-well-hover: color-mix(in srgb, var(--c-black) 9%, transparent);
    --c-well-edge-hover: color-mix(in srgb, var(--c-black) 16%, transparent);
    --c-well-edge-strong: color-mix(in srgb, var(--c-black) 36%, transparent);
    /* The one "on" colour for checks and chosen states: the brand, the same
       red the menus' chosen radios use. */
    --c-on: var(--c-info);

    /* Status hues dark enough to be text on white (WCAG AA), from the same
       Tailwind family as the slate greys. Tints derive via color-mix. */
    --c-error: #dc2626;
    --c-success: #15803d;
    --c-warning: #b45309;
    --c-info: #5856f5;

    /* System UI font; Segoe UI Variable is Windows 11's sharper small-size
       cut. KEEP IN SYNC with SYSTEM_SANS_SERIF_STACK (canvas text). */
    --font-sans: 'Figtree', -apple-system, BlinkMacSystemFont, 'Segoe UI Variable Text',
      'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;

    /* Windows 11 optical cuts: Small is drawn for 12px and under, Display
       for large or brand text. Elsewhere both resolve to the system font. */
    --font-small: 'Figtree', -apple-system, BlinkMacSystemFont, 'Segoe UI Variable Small',
      'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
    --font-display: 'Figtree', -apple-system, BlinkMacSystemFont,
      'Segoe UI Variable Display', 'Segoe UI', Roboto, 'Helvetica Neue', Arial,
      sans-serif;

    /* Type scale: every UI size is one of these steps, in px so a host
       page's root font size never rescales the app. */
    --text-3xs: 8px; /* plot header captions, version badge */
    --text-2xs: 10px; /* badges, micro counts */
    --text-xs: 11px; /* captions, uppercase section labels */
    --text-sm: 12px; /* secondary text, hints */
    --text-md: 13px; /* default UI text, controls */
    --text-lg: 14px; /* modal body, prominent text */
    --text-xl: 15px; /* plot, pane and section titles */

    /* Line heights: tight for one-line labels and titles, normal for text
       that wraps, relaxed for help paragraphs. */
    --leading-tight: 1.2;
    --leading-normal: 1.4;
    --leading-relaxed: 1.5;

    --rounded: 4px;
    /* Fields, rows and buttons in dense panels: one radius. */
    --rounded-field: 8px;
    /* The panel's one row: a 32 px control in a 36 px pitch, 13 px text. */
    --field-height: 32px;
    --row-height: 36px;
    --rounded-md: 8px;
    --rounded-lg: 20px;
    /* Floating panels: 8 px buttons inside 3-4 px padding, concentric. */
    --rounded-panel: 12px;
    /* A plot's white sheet at rest, and what lies on the desk as one. KEEP IN SYNC with SHEET_RADIUS and LOOKS (render/chrome). */
    --rounded-sheet: 14px;
    --shadow-sheet:
      0 0 0 1px color-mix(in srgb, var(--c-black) 5%, transparent),
      0 1px 2px color-mix(in srgb, var(--c-black) 5%, transparent),
      0 8px 24px -8px color-mix(in srgb, var(--c-black) 10%, transparent);
    --menu-border-color: var(--c-border);
    --menu-border-width: 1px;

    --transition-fast: 120ms;
    --transition-normal: 200ms;
    --transition-slow: 300ms;
    /* Material 3's standard easing: quick out, soft landing. */
    --ease-standard: cubic-bezier(0.2, 0, 0, 1);
    /* Material 3's emphasized easing, and its halves: decelerate for what
       enters, accelerate for what leaves. Exits are shorter than entries.
       Motion only uncovers a step, confirms a commit, moves a reordered
       row or carries a library from one screen to the next. Read by $lib/shared/motion, so these stay the one source. */
    --ease-emphasized: cubic-bezier(0.2, 0, 0, 1);
    /* A spatial spring after Material 3 Expressive, for things that change
       place or size: its damping (0.8) at the fast scheme's stiffness (800),
       sampled over its 350 ms. It passes its end by about a hundredth and
       settles. */
    --spring-spatial-time: 350ms;
    --spring-spatial: linear(0, 0.0681, 0.2178, 0.3912, 0.5556, 0.6952, 0.8047, 0.8853, 0.9411, 0.9771, 0.9986, 1.0098, 1.0144, 1.0151, 1.0135, 1.0111, 1.0084, 1.006, 1.0041, 1.0025, 1.0014, 1.0007, 1.0002, 1, 1);
    --ease-emphasized-decelerate: cubic-bezier(0.05, 0.7, 0.1, 1);
    --ease-emphasized-accelerate: cubic-bezier(0.3, 0, 0.8, 0.15);
    --motion-short: 150ms;
    /* A view drilling in or coming back: the panel, the board, a library (`drill`). */
    --motion-drill: 200ms;
    --ease-drill: cubic-bezier(0.33, 1, 0.68, 1);
    --motion-medium: 300ms;

    /* State layer: every interactive surface darkens by the ink at these
       opacities, one rule instead of per-component hover colours. */
    /* The one touch target size for library-local controls with no primitive (pointer: coarse). */
    --hit-coarse: 44px;
    --state-hover: 0.05;
    --state-pressed: 0.08;
    --state-focus: 0.1;

    /* Spacing Tokens */
    --spacing-xxs: 4px;
    --spacing-xs: 8px;
    --spacing-sm: 12px;
    --spacing-md: 16px;
    --spacing-lg: 24px;
    --spacing-xl: 32px;
  }
</style>

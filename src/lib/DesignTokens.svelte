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
  :global(:root) {
    --c-brand: #cd1404;
    --c-brand-dark: #a20d03;
    /* Neutrals, one job each: surface, tint (subtle surfaces, hover,
       secondary buttons), pressed fill, strong line (field borders, icons,
       disabled), muted text, ink. Hairlines use --c-border below. */
    --c-white: #ffffff;
    --c-lightgrey: #f1f5f9;
    --c-grey: #e2e8f0;
    --c-midgrey: #cbd5e1;
    --c-darkgrey: #64748b; /* Slate 500 */
    --c-black: #1e293b; /* Slate 800: the one ink for all text */
    /* Border: translucent ink for a delicate, premium feel */
    --c-border: color-mix(in srgb, var(--c-black) 10%, transparent);
    /* Floating layers (menus, modals, popovers): no shadow, a firmer hairline
       so the layer reads over busy plots. Height is tone, not blur. */
    --c-border-overlay: color-mix(in srgb, var(--c-black) 16%, transparent);
    /* Dense controls are soft wells: a faint fill and a hairline that firms
       on hover. A field reads as a field by its fill, value and caret. */
    --c-well: color-mix(in srgb, var(--c-black) 3%, var(--c-white));
    --c-well-edge: color-mix(in srgb, var(--c-black) 9%, transparent);
    --c-well-edge-hover: color-mix(in srgb, var(--c-black) 22%, transparent);
    --c-well-edge-strong: color-mix(in srgb, var(--c-black) 36%, transparent);
    /* The one "on" colour for checks and chosen states: the brand, the same
       red the menus' chosen radios use. */
    --c-on: var(--c-brand);

    /* Status hues dark enough to be text on white (WCAG AA), from the same
       Tailwind family as the slate greys. Tints derive via color-mix. */
    --c-error: #dc2626;
    --c-success: #15803d;
    --c-warning: #b45309;
    --c-info: #2563eb;

    /* System UI font; Segoe UI Variable is Windows 11's sharper small-size
       cut. KEEP IN SYNC with SYSTEM_SANS_SERIF_STACK (canvas text). */
    --font-sans: -apple-system, BlinkMacSystemFont, 'Segoe UI Variable Text',
      'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;

    /* Windows 11 optical cuts: Small is drawn for 12px and under, Display
       for large or brand text. Elsewhere both resolve to the system font. */
    --font-small: -apple-system, BlinkMacSystemFont, 'Segoe UI Variable Small',
      'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
    --font-display: -apple-system, BlinkMacSystemFont,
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
    --rounded-field: 6px;
    --rounded-md: 8px;
    --rounded-lg: 20px;
    --menu-border-color: var(--c-border);
    --menu-border-width: 1px;

    --transition-fast: 120ms;
    --transition-normal: 200ms;
    --transition-slow: 300ms;
    /* Material 3's standard easing: quick out, soft landing. */
    --ease-standard: cubic-bezier(0.2, 0, 0, 1);

    /* State layer: every interactive surface darkens by the ink at these
       opacities, one rule instead of per-component hover colours. */
    --state-hover: 0.05;
    --state-pressed: 0.08;

    /* Spacing Tokens */
    --spacing-xxs: 4px;
    --spacing-xs: 8px;
    --spacing-sm: 12px;
    --spacing-md: 16px;
    --spacing-lg: 24px;
    --spacing-xl: 32px;
  }
</style>

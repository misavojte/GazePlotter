<script lang="ts">
  import Brand from './Brand.svelte'
  import BrandButton from './BrandButton.svelte'

  /**
   * The docs' compact top bar: the brand on the left, and on the right the
   * red button that opens the app. The app has no bar: its study menu
   * floats over the field.
   */
</script>

<header>
  <Brand />
  <span class="spacer"></span>
  <BrandButton href="/" label="Launch app" shortLabel="App" />
</header>

<style>
  header {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 8px;
    height: var(--site-header-height);
    padding: 0 8px;
    background-color: var(--c-white);
    border-bottom: 1px solid var(--c-border);
    position: relative;
    z-index: 100;
  }

  .spacer {
    flex: 1;
  }


  @media (max-width: 640px) {
    header {
      gap: 4px;
      padding: 0 8px;
    }
  }
</style>

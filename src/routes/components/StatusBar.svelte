<script lang="ts">
  const version = __APP_VERSION__
  const changelogHref = `/docs/changelog#${version.replace(/\./g, '')}`
</script>

<!-- The field's credits, tucked into its bottom-left corner as a map credits
     its sources, on the field's own grey: the version, privacy, who makes
     it, how to cite, open source, where to report. Each link lands on its
     docs section. -->
<footer class="status-bar">
  <a class="version" href={changelogHref}>v{version}</a>
  <p class="privacy">
    <!-- Solid body, stroked shackle: lucide's lock only comes outlined. -->
    <svg class="icon" width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 11V7a5 5 0 0 1 10 0v4" fill="none" stroke="currentColor" stroke-width="2.5" />
      <rect x="3" y="10" width="18" height="12" rx="2.5" fill="currentColor" />
    </svg>
    <span class="clip privacy-mid">Fully private. Your files never leave your browser.</span>
    <span class="privacy-short">Fully private. Runs locally.</span>
  </p>
  <p class="links">
    <span class="affiliation"
      >Made at <a href="/docs/#who-makes-gazeplotter">Palacký University Olomouc</a></span
    >
    <span class="cite">
      <span class="cite-lead">Peer-reviewed.</span> Cite:
      <a href="/docs/#how-to-cite">Vojtechovska &amp; Popelka (2026)</a>
    </span>
    <a class="oss" href="https://github.com/misavojte/GazePlotter" target="_blank"
      >Free &amp; open source</a
    >
    <a class="report" href="/docs/#report-a-problem">Report a problem</a>
  </p>
</footer>

<style>
  .status-bar {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 16px;
    height: 28px;
    padding: 0 12px 0 16px;
    background-color: var(--c-canvas);
    border-top-right-radius: 8px;
    pointer-events: auto;
    /* A caption under the canvas: the caption step, not the badge step, in
       the optical cut drawn for it. */
    font-family: var(--font-small);
    font-size: var(--text-xs);
    color: var(--c-darkgrey);
  }

  p {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    min-width: 0;
    white-space: nowrap;
  }

  .icon {
    flex-shrink: 0;
  }

  .version {
    flex: none;
    font-variant-numeric: tabular-nums;
  }

  .clip {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Hairlines between the pieces, the header's divider idiom. */
  .links {
    gap: 0;
  }

  .links > * + * {
    margin-left: 12px;
    padding-left: 12px;
    border-left: 1px solid var(--c-border);
  }

  /* Quiet until reached for: the underline arrives with the hover. */
  a {
    color: inherit;
    text-decoration: underline;
    text-decoration-color: transparent;
    text-underline-offset: 2px;
    transition:
      color var(--transition-fast) ease,
      text-decoration-color var(--transition-fast) ease;
  }

  a:hover {
    color: var(--c-black);
    text-decoration-color: currentColor;
  }

  a:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 2px;
    border-radius: var(--rounded);
  }

  /* Narrowing (the field's width left of the pane, a container) gives up
     one piece at a time, least needed first; privacy, the claim that
     answers a fear, stays to the last. Phones have no corner at all. */
  .privacy-short {
    display: none;
  }

  @container (max-width: 1040px) {
    .cite-lead {
      display: none;
    }
  }

  @container (max-width: 940px) {
    .affiliation {
      display: none;
    }

    /* Now first in the row: no hairline before it. */
    .cite {
      margin-left: 0;
      padding-left: 0;
      border-left: none;
    }
  }

  @container (max-width: 820px) {
    .oss {
      display: none;
    }
  }

  @container (max-width: 700px) {
    .report {
      display: none;
    }
  }

  @container (max-width: 560px) {
    .links {
      display: none;
    }
  }

  @container (max-width: 380px) {
    .privacy-mid {
      display: none;
    }

    .privacy-short {
      display: inline;
    }
  }


</style>

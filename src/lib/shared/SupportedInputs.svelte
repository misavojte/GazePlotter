<script lang="ts" module>
  /** What a drop or Import reads, by kind: answers "will my files work?" before the first try. */
  const INPUTS = [
    { kind: 'Eye tracking', formats: 'Tobii Pro Lab, SMI BeGaze, Gazepoint, Varjo, Pupil Cloud, OGAMA, CSV' },
    { kind: 'Workspace', formats: 'A saved .gazeplotter file' },
    { kind: 'Events', formats: 'CSV, XML, JSON' },
    { kind: 'Stimuli', formats: 'Images and videos' },
    { kind: 'Table about participants', formats: '.csv .txt .tsv, opens in Participants, with a study loaded' },
  ] as const
</script>

<dl class="inputs" aria-label="Files GazePlotter reads">
  {#each INPUTS as input (input.kind)}
    <dt>{input.kind}</dt>
    <dd>{input.formats}</dd>
  {/each}
</dl>

<style>
  .inputs {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 3px 14px;
    margin: 0;
    font-size: var(--text-sm);
    text-align: left;
  }

  dt {
    color: var(--c-darkgrey);
    font-weight: 500;
  }

  dd {
    margin: 0;
    color: var(--c-darkgrey);
    text-wrap: pretty;
  }
</style>

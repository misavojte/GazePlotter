[![DOI](https://img.shields.io/badge/DOI-10.3758%2Fs13428--026--02959--5-blue)](https://doi.org/10.3758/s13428-026-02959-5)
[![Published in Behavior Research Methods](https://img.shields.io/badge/Published_in-Behavior_Research_Methods-green)](https://link.springer.com/article/10.3758/s13428-026-02959-5)

# GazePlotter

Browser-based, open-source tool for interactive AOI-based visualization and analysis of eye-tracking data. No installation, no registration, no data uploaded to a server: all processing runs entirely client-side.

**Please [cite the GazePlotter paper](https://doi.org/10.3758/s13428-026-02959-5) ([BibTeX](#bibtex)) if you use the tool in research.**

- **[GazePlotter app](https://gazeplotter.com)**: use it now in your browser
- **[Documentation](https://gazeplotter.com/docs)**: guides for upload, plotting, metrics, and export
- **[npm package](https://www.npmjs.com/package/gazeplotter)**: embed in your Svelte project, or run the engine from scripts

## Features

- **Scarf plots** (sequence charts) rendering fixations, saccades, and AOI-coded segments across multiple participants and stimuli, with absolute, relative, and ordinal timeline modes
- **AOI transition matrices** showing gaze transition probabilities between areas of interest
- **Bar plots** of AOI-based metrics: dwell time, fixation count, visit count, time to first fixation, first fixation duration, hit ratio, and more
- **Time-binned AOI occupancy** charts for temporal distribution of gaze across areas of interest
- **Dynamic AOI visibility layers** to handle time-varying areas of interest
- **Drag-and-drop dashboard** with resizable, repositionable plot panels
- **Client-side processing**: all data stays in the browser; nothing is uploaded to a server
- **CSV export** of computed eye-tracking metrics for further statistical analysis
- **Command line** for the same analysis headlessly, from R, Python, or AI agents: a study, its changes as lines of operations, metrics as CSV
- **PNG / JPG export** of all visualizations

## Supported eye-tracking software

GazePlotter parses raw data exports from the following eye-tracking platforms:

| Software | Vendor |
| --- | --- |
| Tobii Pro Lab | Tobii AB |
| SMI BeGaze (export or experiment folder) | SensoMotoric Instruments |
| Pupil Cloud | Pupil Labs |
| GazePoint Analysis | GazePoint |
| OGAMA | |
| Varjo XR | Varjo |

How the Tobii Pro Lab and SMI BeGaze results compare with the vendor software, and how to check that on your own data: [Validation](https://gazeplotter.com/docs/advanced/validation) and [scripts/validation](scripts/validation/README.md).

## Use as a Svelte component

```bash
npm install gazeplotter
```

```svelte
<script>
  import { GazePlotter } from 'gazeplotter'
</script>

<GazePlotter />
```

Requires Svelte 5 and a Vite build. See [Embedding GazePlotter](https://gazeplotter.com/docs/advanced/embedding).

## Use from scripts and pipelines

Ask for metrics by name, or configure a study once (in the app, or in a few lines of operations) and replay it on every new recording. Requires Node 20.12 or later.

```bash
npx gazeplotter set      study.gazeplotter recordings/*.tsv   # parse once; the study comes first
npx gazeplotter inspect  study.gazeplotter
npx gazeplotter run      study.gazeplotter --metrics absoluteTime,transitionCount --out metrics.csv
npx gazeplotter set      study.gazeplotter --do "selection aois Faces = 'Women faces' 'Children faces'"
npx gazeplotter run --help                                    # what one command takes
```

Same code as the app, so the values equal the app's metric export. See [Headless GazePlotter](https://gazeplotter.com/docs/advanced/headless).

## Developing

```bash
npm install
npm run dev
```

Everything inside `src/lib` is the published GazePlotter library; `src/routes` is the web app and documentation site deployed at gazeplotter.com. The engine behind the command line is `src/lib/data` and `src/lib/metrics` (no UI, pinned by `tests/engineBoundary.test.ts`); the command line itself is `src/cli`.

### Build

```bash
npm run package    # build the library and the CLI
npm run build      # build the web app
```

### Test

```bash
npm run test
```

## Citation

Vojtechovska, M. & Popelka, S. (2026). GazePlotter: An open-source solution for the automatic generation of scarf plots from eye-tracking data. *Behavior Research Methods*, 58(3), 85. doi: [10.3758/s13428-026-02959-5](https://doi.org/10.3758/s13428-026-02959-5)

### BibTeX

```bibtex
@article{vojtechovska2026gazeplotter,
    author    = {Vojtechovska, Michaela and Popelka, Stanislav},
    title     = {{GazePlotter}: An open-source solution for the automatic generation of scarf plots from eye-tracking data},
    journal   = {Behavior Research Methods},
    volume    = {58},
    number    = {3},
    pages     = {85},
    year      = {2026},
    doi       = {10.3758/s13428-026-02959-5}
}
```

## License

[GPL-3.0](LICENSE).

The software video decoder for MPEG-4 Part 2 and the TechSmith screen codecs (`src/lib/media/decode/softdec.wasm`) is FFmpeg's libavcodec under the LGPL 2.1 or later, with zlib under the zlib license; its sources, versions and build are in [scripts/soft-decoder](scripts/soft-decoder/README.md).

## Trademarks

Tobii and Tobii Pro Lab are trademarks of Tobii AB. SMI and BeGaze are trademarks of their respective owners. GazePlotter is independent and not affiliated with, endorsed by or supported by them.

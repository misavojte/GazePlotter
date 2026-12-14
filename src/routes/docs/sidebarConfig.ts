export interface SidebarLink {
  name: string
  href: string
  breadcrumbName?: string
  description?: string
  /**
   * Core of the page's <title> tag; the ` | GazePlotter Docs` suffix is
   * appended in getDoc. Falls back to `name` when omitted. Keep under
   * ~40 characters and pair the term of art with an eye-tracking
   * qualifier searchers use.
   */
  seoTitle?: string
  slug?: string
}

export interface SidebarSection {
  title: string
  links: SidebarLink[]
}

export type SidebarItem = SidebarSection | SidebarLink

export const SIDEBAR: readonly SidebarItem[] = [
  {
    name: 'Getting Started',
    href: '/docs',
    seoTitle: 'Free Eye-Tracking Visualization Tool',
    description: 'Start with GazePlotter: load eye-tracking data, build plots and metrics, and export. Plus how to cite it (APA and BibTeX), privacy, and how to report bugs.'
  },
  {
    name: 'Changelog',
    href: '/docs/changelog',
    seoTitle: 'Changelog & Version Updates',
    description: 'Release history and updates for GazePlotter versions.'
  },
  {
    title: 'Uploading Data',
    links: [
      {
        name: 'Supported File Formats',
        href: '/docs/upload-data',
        seoTitle: 'Supported Eye-Tracker File Formats',
        description: 'Overview of supported eye-tracker file formats. Upload fixation exports from Tobii Pro Lab, SMI BeGaze, Gazepoint, Pupil Cloud, Varjo, OGAMA, or custom CSV.'
      },
      {
        name: 'Custom CSV',
        href: '/docs/upload-data/custom-csv',
        seoTitle: 'Upload Custom CSV Eye-Tracking Data',
        description: 'Upload Custom CSV files using three strict formats (time-series, segmented from/to, or duration-based) with optional x/y coordinate columns.'
      },
      {
        name: 'Gazepoint',
        href: '/docs/upload-data/gazepoint',
        seoTitle: 'Visualize Gazepoint Data Online Free',
        description: 'Import Gazepoint CSV exports. Parses fixation segments and blink events from time-series columns (FPOGS, FPOGD, BKID, BKDUR) and maps stimulus media.'
      },
      {
        name: 'OGAMA',
        href: '/docs/upload-data/ogama',
        seoTitle: 'Visualize OGAMA Data Online Free',
        description: 'Import OGAMA scanpath similarity exports. Parses character-mapped scanpath strings (e.g., A, B, C) with ordinal durations and maps them to AOI sequences.'
      },
      {
        name: 'Pupil Cloud',
        href: '/docs/upload-data/pupil-cloud',
        seoTitle: 'Visualize Pupil Labs Pupil Cloud Data',
        description: 'Import Pupil Cloud ZIP archives containing sections.csv, fixations.csv, and aoi_fixations.csv to parse normalized fixation intervals and AOI hit sets.'
      },
      {
        name: 'SMI BeGaze',
        href: '/docs/upload-data/smi-begaze',
        seoTitle: 'Visualize SMI BeGaze Data Online Free',
        description: 'Ingest SMI BeGaze event-statistics TSV exports. Parses event start and end trial times, participant, stimulus, category (fixation/saccade), and AOI name.'
      },
      {
        name: 'Tobii Pro Lab',
        href: '/docs/upload-data/tobii-pro-lab',
        seoTitle: 'Visualize Tobii Pro Lab Data Online Free',
        description: 'Load a Tobii Pro Lab project folder with no export (gaze samples, stimuli, AOIs, fixations by I-VT), or import TSV exports with AOI hits, coordinates and per-eye samples.'
      },
      {
        name: 'Varjo',
        href: '/docs/upload-data/varjo',
        seoTitle: 'Visualize Varjo Eye-Tracking Data Online',
        description: 'Import Varjo semicolon-delimited CSV exports. Parses formatted date-time strings and maps the Actor Label column to AOI events under a default VarjoScene.'
      },
      {
        name: 'Events',
        href: '/docs/upload-data/events',
        description: 'Format and upload external event files (e.g., user triggers or stimulus change indicators) to overlay dynamic timelines on gaze sequences.'
      },
    ],
  },
  {
    title: 'Workspace',
    links: [
      {
        name: 'Workspace Canvas',
        breadcrumbName: 'Workspace',
        href: '/docs/workspace',
        description: 'Interface layout guide. Learn to manage the header, left rail, visualization canvas, right settings pane, and configure customization libraries.'
      },
      {
        name: 'AOI Library',
        href: '/docs/workspace/aoi-library',
        description: 'Manage Areas of Interest (AOIs). Customize display names, edit color palettes, narrow plots with AOI selections, and configure No-AOI fallback treatment.'
      },
      {
        name: 'Event Library',
        href: '/docs/workspace/event-library',
        description: 'Rename, color, join and select events (e.g. key presses, tasks), and pair start and end events into events that last.'
      },
      {
        name: 'Eye-movement Type Library',
        href: '/docs/workspace/eye-movement-type-library',
        description: 'Configure and customize eye-movement classification categories (such as fixations, saccades, and unclassified events).'
      },
      {
        name: 'Classifying Eye Movements',
        href: '/docs/workspace/classification',
        seoTitle: 'Eye Movement Classification with I-VT and I2MC',
        description: 'Who classifies a study\'s eye movements: the files\' software, or GazePlotter\'s I-VT (Olsen, 2012) or I2MC (Hessels et al., 2017) from raw gaze samples. Every parameter, the presets, comparing classifications, agreement figures and the methods text.'
      },
      {
        name: 'Participant Library',
        href: '/docs/workspace/participant-library',
        description: 'Manage participant records. Rename participant IDs individually or in bulk using regex patterns, reorder or sort the active participant sequence, and build named participant selections for cross-cohort comparisons.'
      },
      {
        name: 'Stimuli Library',
        href: '/docs/workspace/stimuli-library',
        description: 'Manage stimulus display records. Rename stimulus labels individually or in bulk using regex patterns, reorder or sort them, join stimuli, save stimulus selections, and attach reference images or videos.'
      },
    ],
  },
  {
    title: 'Metrics Library',
    links: [
      {
        name: 'Overview',
        breadcrumbName: 'Metrics',
        href: '/docs/metrics',
        seoTitle: 'Eye-Tracking Metrics Library',
        description: 'Calculate eye-tracking metrics: dwell time, fixation count, time to first fixation (TTFF), transition probabilities, and RQA measures.'
      },
      {
        name: 'Dwell Time & Fixation Durations',
        href: '/docs/metrics/durations',
        seoTitle: 'Dwell Time & Fixation Duration Metrics',
        description: 'Calculate dwell time (total fixation duration), percentage-based relative time, and average fixation length for individual Areas of Interest (AOIs).'
      },
      {
        name: 'Fixation Counts & Latency',
        href: '/docs/metrics/counts-latency',
        seoTitle: 'Fixation Count & Time to First Fixation',
        description: 'Track visual salience by measuring total visit counts, fixation frequencies, and Time to First Fixation (TTFF) for specific target regions.'
      },
      {
        name: 'AOI Transitions & Markov Metrics',
        href: '/docs/metrics/transitions',
        seoTitle: 'AOI Transition & Markov Metrics',
        description: 'Compute AOI transition probabilities and k-step Markov chain matrices to quantify directional scanning tendencies between stimulus elements.'
      },
      {
        name: 'Recurrence Quantification Analysis (RQA)',
        href: '/docs/metrics/rqa',
        seoTitle: 'Recurrence Quantification Analysis (RQA)',
        description: 'Quantify scanpath complexity with non-linear dynamics, extracting metrics like determinism, laminarity, entropy, and recurrence rates.'
      },
      {
        name: 'Scanpath Similarity',
        href: '/docs/metrics/scanpath-similarity',
        seoTitle: 'Eye-Tracking Scanpath Similarity Metrics',
        description: 'Mathematical specifications for scanpath comparison algorithms: Levenshtein edit distance, global Needleman-Wunsch alignment, transition similarity, and heatmap overlap (SIM) of where participants looked.'
      },
      {
        name: 'Eye-movement Type Metrics',
        href: '/docs/metrics/eye-movement',
        seoTitle: 'Eye-movement Type Metrics & Saccadic Latency',
        description: 'Measure fixations, saccades, and blinks as first-class types: counts, time budgets, segment durations, and time to first saccade (saccadic latency).'
      },
      {
        name: 'Event Metrics',
        href: '/docs/metrics/events',
        seoTitle: 'Event Channel Metrics for Eye Tracking',
        description: 'Measure uploaded events: occurrence counts, active time, time share, occurrence durations, and time to first event, per event and participant.'
      },
    ],
  },
  {
    title: 'Visualizations',
    links: [
      {
        name: 'Eye-tracking Visualizations',
        breadcrumbName: 'Visualizations',
        href: '/docs/visualizations',
        description: 'The interactive plots GazePlotter draws from eye-tracking data, from scarf plots and scanpaths to fixation heatmaps and metric correlations.'
      },
      {
        name: 'Scarf Plot',
        href: '/docs/visualizations/scarf-plot',
        seoTitle: 'Scarf Plot: Eye-Tracking Timeline Chart',
        description: 'Scarf plot for eye-tracking data: which AOI each participant looked at and when, one row per participant, with events for video and dynamic AOIs.'
      },
      {
        name: 'AOI Comparison',
        href: '/docs/visualizations/aoi-comparison',
        seoTitle: 'AOI Comparison: Eye-Tracking Metrics per AOI',
        description: 'Compare one eye-tracking metric, such as dwell time, visit count, or time to first fixation, across AOIs: one dot per participant, with the mean and 95% CI.'
      },
      {
        name: 'Eye-movement Comparison',
        href: '/docs/visualizations/eye-movement-comparison',
        seoTitle: 'Compare Fixations, Saccades & Blinks',
        description: 'Compare fixations, saccades, blinks, and other eye-movement types on one metric, such as count, time share, or duration, across participants.'
      },
      {
        name: 'Event Comparison',
        href: '/docs/visualizations/event-comparison',
        seoTitle: 'Compare Event Channels Across Participants',
        description: 'Compare events, such as dynamic AOI visibility or task markers, on one metric: counts, active time, durations, or onset latency across participants.'
      },
      {
        name: 'Stimulus Comparison',
        href: '/docs/visualizations/stimulus-comparison',
        seoTitle: 'Stimulus Comparison: Eye-Tracking Metrics per Stimulus',
        description: 'Compare one eye-tracking metric, such as fixation count or time to first fixation, across stimuli or conditions: one dot per participant, with the mean and 95% CI.'
      },
      {
        name: 'Transition Matrix',
        href: '/docs/visualizations/transition-matrix',
        seoTitle: 'AOI Transition Matrix for Eye Tracking',
        description: 'AOI transition matrix for eye-tracking data: how often gaze moves from one AOI to another, as counts or Markov transition probabilities.'
      },
      {
        name: 'AOI Timeline',
        href: '/docs/visualizations/aoi-timeline',
        seoTitle: 'AOI Timeline: Attention Over Time',
        description: 'How attention is split between AOIs over the course of a stimulus, pooled across participants, drawn as a stream, distribution, ridgeline, or heatmap.'
      },
      {
        name: 'Recurrence Plot',
        href: '/docs/visualizations/recurrence-plot',
        seoTitle: 'Recurrence Plot for Eye-Tracking Scanpaths',
        description: "Recurrence plot of one participant's fixations: when gaze returns to a region it already visited, with RQA measures available in the Metric Library."
      },
      {
        name: 'Scanpath',
        href: '/docs/visualizations/scanpath',
        seoTitle: 'Scanpath Plot: Fixations & Saccades',
        description: 'Scanpath of one participant over the stimulus image or video: fixations as circles sized by duration, joined in order, with playback.'
      },
      {
        name: 'Fixation Heatmap',
        href: '/docs/visualizations/fixation-heatmap',
        seoTitle: 'Fixation Heatmap for Eye Tracking',
        description: 'Fixation heatmap for eye-tracking data: where a group of participants fixated on a stimulus, by duration or count, with a mapping to Tobii Pro Lab settings.'
      },
      {
        name: 'Scanpath Similarity',
        href: '/docs/visualizations/scanpath-similarity',
        seoTitle: 'Scanpath Similarity Matrix & Network',
        description: 'How alike every participant pair is, by AOI sequence, transitions or heatmap overlap, shown as a matrix ordered by similarity or a ScanGraph network.'
      },
      {
        name: 'Metric Timeline',
        href: '/docs/visualizations/metric-timeline',
        seoTitle: 'Eye-Tracking Metrics Over Time',
        description: 'How an eye-tracking metric, such as average fixation duration, changes over a stimulus, computed in a moving time window for each participant.'
      },
      {
        name: 'Metric Correlation',
        href: '/docs/visualizations/metric-correlation',
        seoTitle: 'Correlate Eye-Tracking Metrics (SPLOM)',
        description: 'Spearman or Pearson correlations between eye-tracking metrics across participants, as a heatmap or a scatter plot matrix (SPLOM).'
      },
      {
        name: 'Metric Matrix',
        href: '/docs/visualizations/metric-matrix',
        seoTitle: 'Metric Matrix: Eye-Tracking Data Quality',
        description: 'One eye-tracking metric for every participant and stimulus in a grid, to compare recordings and spot missing or failed ones.'
      },
    ],
  },
  {
    title: 'Export',
    links: [
      {
        name: 'Export',
        href: '/docs/export',
        seoTitle: 'Export Eye-Tracking Data & Figures',
        description: 'Export eye-tracking figures, segmented data, events, and metric tables for statistical software such as R, SPSS, jamovi, or Python.'
      },
      {
        name: 'Workspace',
        href: '/docs/export/workspace',
        description: 'Export session states in GazePlotter format. Save active plots, layout styles, selections, and stimulus libraries to resume work later.'
      },
      {
        name: 'Figures',
        href: '/docs/export/figures',
        description: 'Render all or selected workspace plots as PNG or JPG images at a chosen resolution, downloaded directly or bundled into a single ZIP archive.'
      },
      {
        name: 'ScanGraph',
        href: '/docs/export/scangraph',
        description: 'Export scanpath sequences as letter-coded strings in a text format for the external ScanGraph scanpath-similarity tool.'
      },
      {
        name: 'Metric Data',
        href: '/docs/export/metric-data',
        seoTitle: 'Export Eye-Tracking Metrics to CSV',
        description: 'Export eye-tracking metric tables in long or wide CSV formats, structured for import into R, SPSS, jamovi, JASP, or Python Pandas.'
      },
      {
        name: 'Segmented Data',
        href: '/docs/export/segmented-data',
        description: 'Export raw gaze segments partitioned by stimulus and participant, formatted for custom pipeline processing.'
      },
      {
        name: 'Event Data',
        href: '/docs/export/event-data',
        description: 'Export event occurrences with their timing per participant and stimulus; single-file exports can be re-imported as event files.'
      },
    ],
  },
  {
    title: 'Advanced',
    links: [
      {
        name: 'Advanced',
        href: '/docs/advanced',
        description: 'Advanced configurations, metadata inspection tools, crop workflows, and pipeline options for developers and heavy users.'
      },
      {
        name: 'Import',
        href: '/docs/advanced/source-metadata',
        description: 'Loading from a link, where the loaded data came from, and what was left out and why.'
      },
      {
        name: 'Segmented Data Workflows',
        href: '/docs/advanced/segmented-data-workflows',
        description: 'Cut recordings into time ranges and isolate specific epochs in raw eye-tracking runs.'
      },
      {
        name: 'App Dev Build',
        href: '/docs/advanced/app-dev-build',
        description: 'Developer setup guide. Install node packages, configure the Vite bundler, compile assets, and contribute to the Svelte codebase.'
      },
      {
        name: 'Docs Dev Build',
        href: '/docs/advanced/docs-dev-build',
        description: 'Guidelines for modifying documentation. Run the local docs dev server and edit Markdown content.'
      },
      {
        name: 'Download GazePlotter',
        href: '/docs/advanced/download-gazeplotter',
        description: 'Install GazePlotter locally as a Progressive Web App (PWA) on Windows, macOS, Linux, or mobile for secure, offline analysis.'
      },
      {
        name: 'Embedding GazePlotter',
        href: '/docs/advanced/embedding',
        seoTitle: 'Embed Eye-Tracking Plots in Your App',
        description: 'Embed the GazePlotter workspace as a Svelte component in your own application: Tauri or Electron desktop shells, web apps, or eye-tracking software. Covers data loading, save and open hooks, layout, and theming.'
      },
      {
        name: 'Headless GazePlotter',
        href: '/docs/advanced/headless',
        seoTitle: 'Eye-Tracking Metrics from the Command Line',
        description: 'Compute eye-tracking metrics tables from recordings on the command line, with the same code as the app: for scripts, R, Python, and AI agents.'
      },
      {
        name: 'Gaze Sample Format',
        href: '/docs/advanced/sample-format',
        seoTitle: 'Read Gaze Samples from a GazePlotter Workspace',
        description: 'How raw gaze samples are stored in a .gazeplotter file: columns, units, the lossless transform and compression, and a Python reader with numpy.'
      },
      {
        name: 'Validation',
        href: '/docs/advanced/validation',
        seoTitle: 'GazePlotter Results Against Tobii Pro Lab and SMI BeGaze',
        description: 'Every check of GazePlotter against the vendor software: I-VT against Pro Lab, the Pro Lab project and BeGaze folder imports against their exports, with figures, known differences and scripts to rerun them on your own data.'
      },
    ],
  },
]

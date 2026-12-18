export interface SidebarLink {
  name: string
  href: string
  description: string
  /**
   * Core of the page's <title> tag; the ` | GazePlotter Docs` suffix is
   * appended in getDoc. Keep under ~45 characters, sentence case, and pair
   * the term of art with an eye-tracking qualifier searchers use.
   */
  seoTitle: string
  slug?: string
}

export interface SidebarSection {
  title: string
  links: SidebarLink[]
}

export type SidebarItem = SidebarSection | SidebarLink

export const SIDEBAR: readonly SidebarItem[] = [
  {
    name: 'Start',
    href: '/docs',
    seoTitle: 'Free eye-tracking visualization tool',
    description: 'What GazePlotter is, reads, draws and computes, where to start, what it does not do, how to cite it, how to report a problem, who makes it, and its licence.',
  },
  {
    title: 'Guide',
    links: [
      {
        name: 'First study',
        href: '/docs/guide/first-study',
        seoTitle: 'Eye-tracking analysis tutorial',
        description: 'Step-by-step tutorial on the demo study: add a first plot, read a mean dwell time, export a figure, check your numbers, use it in class.',
      },
      {
        name: 'Compare two groups',
        href: '/docs/guide/compare-groups',
        seoTitle: 'Compare two groups in eye tracking',
        description: 'Compare two groups of participants: add a group table, put two plots side by side, read 95% confidence intervals, know what you may claim and where to test.',
      },
      {
        name: 'Statistics',
        href: '/docs/guide/statistics',
        seoTitle: 'Eye-tracking statistics in R, jamovi, SPSS',
        description: 'Test dwell time or other metrics in R, jamovi, JASP, SPSS or Python: which table to export, add the group column, R code for two groups, empty cells.',
      },
      {
        name: 'Report in a paper',
        href: '/docs/guide/paper',
        seoTitle: 'Report eye-tracking results in a paper',
        description: 'What to report about an eye-tracking analysis, methods sentences for dwell time, time to first fixation, transitions and a heatmap, and citing the version.',
      },
      {
        name: 'Missing data',
        href: '/docs/guide/missing-data',
        seoTitle: 'Missing participants in eye-tracking data',
        description: 'Why is a participant, AOI, event or value missing from a plot, mean or table, or counted as 0? Causes by what you see, and where to look.',
      },
      {
        name: 'From Tobii or SMI',
        href: '/docs/guide/coming-from-tobii-smi',
        seoTitle: 'Tobii Pro Lab and BeGaze metric names',
        description: 'Which GazePlotter metric matches one in Tobii Pro Lab or SMI BeGaze, what differs, edge and AOI rules, matching a heatmap, and what GazePlotter lacks.',
      },
      {
        name: 'Glossary',
        href: '/docs/guide/words',
        seoTitle: 'Eye-tracking glossary: AOI, dwell time',
        description: 'What do AOI, fixation, dwell time, visit, latency, time 0, keyframe or confidence interval mean? 23 terms, some with Tobii Pro Lab and SMI BeGaze names.',
      },
    ],
  },
  {
    title: 'Load data',
    links: [
      {
        name: 'Load your data',
        href: '/docs/upload-data',
        seoTitle: 'Eye-tracking file formats and how to load them',
        description: 'Which eye-tracking files open, what each format brings, how to check the load, formats that are not read (EyeLink EDF), and opening a study from a link.',
      },
      {
        name: 'Tobii Pro Lab',
        href: '/docs/upload-data/tobii-pro-lab',
        seoTitle: 'Open Tobii Pro Lab eye-tracking data',
        description: 'Open a Tobii Pro Lab TSV export or project folder: which columns to export, web pages, snapshots, events, AOI files, gaze samples, error messages.',
      },
      {
        name: 'SMI BeGaze',
        href: '/docs/upload-data/smi-begaze',
        seoTitle: 'Open SMI BeGaze eye-tracking data',
        description: 'Open a BeGaze experiment folder or metrics export: find the folder, pick the columns, add AOI files, choose the eye, solve error messages.',
      },
      {
        name: 'Gazepoint',
        href: '/docs/upload-data/gazepoint',
        seoTitle: 'Open Gazepoint analysis exports',
        description: 'Open a Gazepoint Analysis CSV export: which file to pick, the columns and units, how to correct the times, name participants, and what is not read.',
      },
      {
        name: 'Pupil Cloud',
        href: '/docs/upload-data/pupil-cloud',
        seoTitle: 'Open Pupil Cloud eye-tracking exports',
        description: 'Open Pupil Labs data from Pupil Cloud ZIP files: map gaze, draw AOIs, load several surfaces, how participants are named, and what is not read.',
      },
      {
        name: 'Varjo',
        href: '/docs/upload-data/varjo',
        seoTitle: 'Open Varjo eye-tracking CSV files',
        description: 'Open Varjo gaze data as CSV with Time and Actor Label: the file format, why the Varjo Base log is not read, and how looks at objects are counted.',
      },
      {
        name: 'OGAMA',
        href: '/docs/upload-data/ogama',
        seoTitle: 'Open OGAMA eye-tracking scanpaths',
        description: 'Export scanpath strings from OGAMA and open them: the steps, which metrics and plots work without times, and how to name the AOI letters.',
      },
      {
        name: 'Custom CSV',
        href: '/docs/upload-data/custom-csv',
        seoTitle: 'Open eye-tracking CSV files',
        description: 'CSV layouts for trackers without a page of their own, such as EyeLink: exact columns, units, time 0, samples, and what to do when a file is not read.',
      },
      {
        name: 'Event files',
        href: '/docs/upload-data/events',
        seoTitle: 'Add events to eye-tracking data (CSV)',
        description: 'Add task markers, clicks or responses from a CSV file: the columns and units, adding events to open data, correcting them, and opening events alone.',
      },
      {
        name: 'Import record',
        href: '/docs/advanced/source-metadata',
        seoTitle: 'Why eye-tracking recordings are left out',
        description: 'Find out what an import left out and why: recordings not imported, dropped events, notes after a load, which files a study was read from, failed loads.',
      },
    ],
  },
  {
    title: 'Workspace',
    links: [
      {
        name: 'Workspace',
        href: '/docs/workspace',
        seoTitle: 'Eye-tracking plots: workspace and shortcuts',
        description: 'Add, move, duplicate and download plots, save your work, zoom the board, undo, use any library, and look up keyboard shortcuts.',
      },
      {
        name: 'Stimuli',
        href: '/docs/workspace/stimuli-library',
        seoTitle: 'Eye-tracking stimuli: images, video, screen',
        description: 'Attach pictures and videos, one per participant too, say where a picture was shown, type screen size and viewing distance, join stimuli.',
      },
      {
        name: 'AOIs',
        href: '/docs/workspace/aoi-library',
        seoTitle: 'Draw AOIs for eye tracking on images and video',
        description: 'Draw AOIs on a picture or on a video with keyframes, import AOI files, copy outlines, join AOIs, count by marks or outlines, show only some AOIs.',
      },
      {
        name: 'Participants and groups',
        href: '/docs/workspace/participant-library',
        seoTitle: 'Eye-tracking participants: groups and ages',
        description: 'Add groups or ages from a table, compare two groups, join recordings of one person, rename participants, and save participant selections.',
      },
      {
        name: 'Events',
        href: '/docs/workspace/event-library',
        seoTitle: 'Eye-tracking events: pair, join, rename',
        description: 'Pair start and end events into tasks that last, count several events as one, rename, show only some in a plot, or delete events imported by mistake.',
      },
      {
        name: 'Eye-movement types',
        href: '/docs/workspace/eye-movement-type-library',
        seoTitle: 'Eye-movement types: fixations, saccades',
        description: 'Check how much of each recording is fixation, saccade or lost tracking, rename type codes such as 0 or Fix, join types, and show only fixations in a plot.',
      },
    ],
  },
  {
    title: 'Plots',
    links: [
      {
        name: 'Which plot to use',
        href: '/docs/visualizations',
        seoTitle: 'Which eye-tracking plot to use',
        description: 'Which eye-tracking plot answers your question, for 14 plots. How to pick participants or a group, set a time range by an event, and compare on one scale.',
      },
      {
        name: 'Scarf Plot',
        href: '/docs/visualizations/scarf-plot',
        seoTitle: 'Eye-tracking scarf plot (sequence chart)',
        description: 'One row per participant, fixations colored by AOI. See who looked at what first, compare orders in two groups, and show events under the gaze.',
      },
      {
        name: 'Scanpath',
        href: '/docs/visualizations/scanpath',
        seoTitle: 'Eye-tracking scanpath (gaze plot)',
        description: 'One participant\'s fixations over the picture or video, in order. Play gaze over a video, compare people, find out why fixations miss their target.',
      },
      {
        name: 'AOI Timeline',
        href: '/docs/visualizations/aoi-timeline',
        seoTitle: 'AOI timeline for eye-tracking data',
        description: 'Attention to each AOI in time bins, all participants combined. Find when an AOI is looked at most, set the bins, and compare two groups over time.',
      },
      {
        name: 'Transition Matrix',
        href: '/docs/visualizations/transition-matrix',
        seoTitle: 'Eye-tracking AOI transition matrix',
        description: 'How often gaze goes from one AOI to another. Read 0 and empty cells, show counts, probabilities or percentages, and compare two groups.',
      },
      {
        name: 'Fixation Heatmap',
        href: '/docs/visualizations/fixation-heatmap',
        seoTitle: 'Eye-tracking heatmap: settings and formula',
        description: 'How to make an eye-tracking heatmap, match a Tobii Pro Lab map, choose the radius, read the colors, compare two groups, play it over time and report it.',
      },
      {
        name: 'AOI Comparison',
        href: '/docs/visualizations/aoi-comparison',
        seoTitle: 'AOI comparison plot for eye tracking',
        description: 'Compare one metric between AOIs: read the dots, mean and 95% CI, see who is in the mean, compare two groups, show one AOI, report n.',
      },
      {
        name: 'Stimulus Comparison',
        href: '/docs/visualizations/stimulus-comparison',
        seoTitle: 'Compare eye-tracking metrics by stimulus',
        description: 'Compare one eye-tracking metric between stimuli, conditions or tasks: one dot per participant, mean and 95% CI. One AOI across stimuli, one row per task.',
      },
      {
        name: 'Event Comparison',
        href: '/docs/visualizations/event-comparison',
        seoTitle: 'Eye-tracking events: duration and count',
        description: 'How long each task or event took, how often it happened and when it first happened, with one dot per occurrence or participant. Who counts as 0.',
      },
      {
        name: 'Eye-movement Comparison',
        href: '/docs/visualizations/eye-movement-comparison',
        seoTitle: 'Compare fixations, saccades and blinks',
        description: 'Compare fixations, saccades, blinks and lost gaze on one stimulus: how long they last, how many there are, their share of the time, saccadic latency.',
      },
      {
        name: 'Metric Timeline',
        href: '/docs/visualizations/metric-timeline',
        seoTitle: 'Eye-tracking metrics over time, in bins',
        description: 'Plot fixation duration or fixation count over time, per participant and as a mean: set bin and step, read gray cells, see who is in the mean.',
      },
      {
        name: 'Metric Correlation',
        href: '/docs/visualizations/metric-correlation',
        seoTitle: 'Correlation matrix of eye-tracking metrics',
        description: 'Correlate eye-tracking metrics across participants with Spearman or Pearson, as a heatmap or scatterplot matrix, read n, and get values for p values.',
      },
      {
        name: 'Metric Matrix',
        href: '/docs/visualizations/metric-matrix',
        seoTitle: 'Missing eye-tracking data per participant',
        description: 'See one metric for every participant and stimulus, find out who is missing and why a cell is blank, and compare one participant across stimuli or events.',
      },
      {
        name: 'Recurrence Plot',
        href: '/docs/visualizations/recurrence-plot',
        seoTitle: 'Recurrence plot of eye-tracking fixations',
        description: 'See when one person looks at the same place again: repeated paths, returns and long stays; set radius, grid or AOI; which RQA numbers fit the plot.',
      },
      {
        name: 'Scanpath Similarity',
        href: '/docs/visualizations/scanpath-similarity',
        seoTitle: 'Compare eye-tracking scanpaths, ScanGraph',
        description: 'Find who looked in a similar order: similarity matrix or ScanGraph, order by similarity, threshold p, edge share, cliques, and what to report.',
      },
    ],
  },
  {
    title: 'Metrics',
    links: [
      {
        name: 'All metrics',
        href: '/docs/metrics',
        seoTitle: 'Eye-tracking metrics: list, units and ids',
        description: 'All 35 metrics with unit and id, what an AOI never looked at gives, which plot takes which metric, add or change a metric, why one is not computed.',
      },
      {
        name: 'Dwell time and durations',
        href: '/docs/metrics/durations',
        seoTitle: 'Dwell time and fixation duration per AOI',
        description: 'Definitions of dwell time, fixation, first fixation, visit and trial duration and visible time, and how they differ from Tobii and BeGaze.',
      },
      {
        name: 'First fixation and counts',
        href: '/docs/metrics/counts-latency',
        seoTitle: 'Time to first fixation and fixation count',
        description: 'Time to first fixation, fixation and visit count, share of participants who looked at an AOI, AOIs that appear late in a video, Tobii and BeGaze names.',
      },
      {
        name: 'Saccades and blinks',
        href: '/docs/metrics/eye-movement',
        seoTitle: 'Saccade metrics and saccadic latency',
        description: 'Number, duration and time share of saccades, fixations or blinks, time to first saccade from stimulus onset, and what to do if the file has no saccades.',
      },
      {
        name: 'Event metrics',
        href: '/docs/metrics/events',
        seoTitle: 'Event metrics for eye-tracking data',
        description: 'How often an event happened, how long it lasted (time on task), when it first began (response time), and why a plot and an export can differ.',
      },
      {
        name: 'AOI transitions',
        href: '/docs/metrics/transitions',
        seoTitle: 'Eye-tracking AOI transitions and probability',
        description: 'How AOI transitions, transition probability, Markov steps, time before a transition and returns are counted, with formulas, units and a worked example.',
      },
      {
        name: 'Recurrence (RQA)',
        href: '/docs/metrics/rqa',
        seoTitle: 'RQA of eye movements: recurrence, DET, LAM',
        description: 'Recurrence rate, determinism and laminarity of fixation sequences by AOI: formulas, Min line, missing values, values over time and how to read them.',
      },
      {
        name: 'Scanpath similarity metrics',
        href: '/docs/metrics/scanpath-similarity',
        seoTitle: 'Scanpath similarity metrics: Levenshtein, NW',
        description: 'Compare scanpaths of two participants: formulas of Levenshtein, Needleman-Wunsch, transition similarity and heatmap overlap, and which one to use.',
      },
    ],
  },
  {
    title: 'Export',
    links: [
      {
        name: 'Export',
        href: '/docs/export',
        seoTitle: 'Export eye-tracking data and figures',
        description: 'Which export to use: save the study, export figures, metrics, fixations, events, ScanGraph strings or the edit log, CSV settings, and what has no export.',
      },
      {
        name: 'Workspace file',
        href: '/docs/export/workspace',
        seoTitle: 'Save and share an eye-tracking study',
        description: 'Save a study as a .gazeplotter file, open or share it, what it holds, names left in it after renaming, which versions open it, combine several files.',
      },
      {
        name: 'Figures',
        href: '/docs/export/figures',
        seoTitle: 'Eye-tracking figures as PNG, JPG, SVG',
        description: 'Export plots as PNG, JPG or SVG, set the print size, text size and DPI for a paper, and see which parts of an SVG are pictures, such as a heatmap.',
      },
      {
        name: 'Metric data',
        href: '/docs/export/metric-data',
        seoTitle: 'Export eye-tracking metrics to CSV',
        description: 'Export dwell time, fixation counts and other metrics to CSV for R, SPSS, Python or JASP: every column, long or wide, empty cells, adding groups, codebook.',
      },
      {
        name: 'Eye movements',
        href: '/docs/export/segmented-data',
        seoTitle: 'Export fixations and saccades to CSV',
        description: 'Export every fixation and saccade to CSV with start, duration, type, AOIs and x, y position, and edit the file and load it again.',
      },
      {
        name: 'Event data',
        href: '/docs/export/event-data',
        seoTitle: 'Export eye-tracking events to CSV',
        description: 'Export every click, response or task to CSV with its start and duration per participant and stimulus, and load the file into a study again.',
      },
      {
        name: 'ScanGraph',
        href: '/docs/export/scangraph',
        seoTitle: 'Export scanpath strings for ScanGraph',
        description: 'Export each participant\'s scanpath as a string of AOI letters for the ScanGraph tool: file layout, symbols, settings, and how to use it there.',
      },
    ],
  },
  {
    title: 'Methods',
    links: [
      {
        name: 'Counting rules',
        href: '/docs/methods/counting',
        seoTitle: 'Eye-tracking metrics: how fixations count',
        description: 'What time 0 is in each format, how fixations count at the edge of a time range and on overlapping AOIs, and when a value is 0 or empty.',
      },
      {
        name: 'Fixation classification',
        href: '/docs/workspace/classification',
        seoTitle: 'Fixation classification: I-VT and I2MC',
        description: 'Choose between I-VT, I2MC and your files\' fixations, set every parameter, fix a refused sampling rate, compare two methods, copy the methods text.',
      },
      {
        name: 'Validation',
        href: '/docs/advanced/validation',
        seoTitle: 'Eye-tracking validation: Tobii, BeGaze, I2MC',
        description: 'How GazePlotter\'s fixations, AOI hits and imports agree with Tobii Pro Lab, SMI BeGaze and I2MC, what was not checked, and scripts to check your own data.',
      },
    ],
  },
  {
    title: 'Command line and developers',
    links: [
      {
        name: 'For developers',
        href: '/docs/advanced',
        seoTitle: 'Eye-tracking command line and source code',
        description: 'Find the right developer page: command line, operations, embedding, sample format, source code. Also license and trademarks.',
      },
      {
        name: 'Command line',
        href: '/docs/advanced/headless',
        seoTitle: 'Eye-tracking metrics on the command line',
        description: 'Compute eye-tracking metrics and draw figures from a script or with an AI agent: commands, options, table, time range, exit codes, handing over a study.',
      },
      {
        name: 'Operations',
        href: '/docs/advanced/operations',
        seoTitle: 'Script AOI renames, groups, gaze metrics',
        description: 'Grammar of set --do: rename and join AOIs, group participants, define metrics, set classification, screen size and placement, replay an Edit log.',
      },
      {
        name: 'Embed GazePlotter',
        href: '/docs/advanced/embedding',
        seoTitle: 'Embed an eye-tracking Svelte component',
        description: 'Put GazePlotter into your own web, Tauri or Electron app: Svelte component, GPL-3.0 rules, options, size, own buttons, saving files.',
      },
      {
        name: 'Gaze sample format',
        href: '/docs/advanced/sample-format',
        seoTitle: 'Raw gaze sample format and Python reader',
        description: 'Read raw gaze samples from a .gazeplotter file in Python or another program: where they are, columns, units, byte layout, a complete Python reader.',
      },
      {
        name: 'Build from source',
        href: '/docs/advanced/app-dev-build',
        seoTitle: 'Build the eye-tracking app from source',
        description: 'Run GazePlotter from its source code, build the site, package the component and command line, and check a change. Node.js versions and commands.',
      },
      {
        name: 'Edit these docs',
        href: '/docs/advanced/docs-dev-build',
        seoTitle: 'Edit the eye-tracking app\'s docs',
        description: 'Change or add a page of the GazePlotter docs: where the Markdown files and the menu are, how to preview a page, how to keep links when a page moves.',
      },
    ],
  },
  {
    title: 'About',
    links: [
      {
        name: 'Privacy',
        href: '/docs/about/privacy',
        seoTitle: 'Eye-tracking data privacy in GazePlotter',
        description: 'What is read, sent and stored, what a saved file holds, names, removing a participant, AI agents, and a text for an ethics application.',
      },
      {
        name: 'Install and offline',
        href: '/docs/advanced/download-gazeplotter',
        seoTitle: 'Install GazePlotter, eye tracking offline',
        description: 'Install GazePlotter as an app on a computer, phone or tablet. After one visit online it opens without an internet connection.',
      },
      {
        name: 'Changelog',
        href: '/docs/changelog',
        seoTitle: 'GazePlotter changelog: eye-tracking versions',
        description: 'What changed in each GazePlotter version. For 2.0.0: which numbers differ from 1.x, in which studies, how to get the old value, and what is new.',
      },
    ],
  },
]

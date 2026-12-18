# GazePlotter: free eye-tracking visualization and analysis

GazePlotter is a free, open-source application that draws plots and computes metrics from eye-tracking data in the browser. It is developed at Palacký University Olomouc and described in a [peer-reviewed article](#how-to-cite).

- It opens data from [Tobii Pro Lab, SMI BeGaze, Gazepoint, Pupil Cloud, Varjo and OGAMA](/docs/upload-data/). Data from any other eye tracker can come in as a CSV file. [Event files](/docs/upload-data/events/) can add key presses or tasks.
- It draws [14 plots](/docs/visualizations/), such as the scarf plot, scanpath, fixation heatmap and transition matrix.
- It computes [35 metrics](/docs/metrics/), such as dwell time, time to first fixation, transitions and scanpath similarity.
- You can [draw Areas of Interest (AOIs)](/docs/workspace/aoi-library/#draw-aois): the named parts of a picture or video that you want to measure. An AOI can move with the video.
- It [exports](/docs/export/) figures as PNG, JPG or SVG, and metrics as CSV tables for R, SPSS, jamovi, JASP or Python.
- It runs in the browser, with no installation and no account.
- The [command line](/docs/advanced/headless/) computes the same metrics and draws the same plots.

GazePlotter reads your files in the browser, on your own computer. It does not upload them. [Privacy](/docs/about/privacy/) lists what the browser requests from the internet and what GazePlotter stores and saves.

## Where to start

| You want to | Read |
| --- | --- |
| Try it without data of your own | [Eye-tracking tutorial with the demo study](/docs/guide/first-study/) |
| Open your own recordings | [Load eye-tracking data](/docs/upload-data/) |
| Teach with it | [Questions and answers for a class](/docs/guide/first-study/#use-it-in-class) |
| Compare two groups, such as novices and experts | [Compare two groups](/docs/guide/compare-groups/) |
| Find out what a button or a setting does | [Workspace](/docs/workspace/), or the page of the [plot](/docs/visualizations/) |
| Find out how a number is computed, and what was checked | [Metrics](/docs/metrics/), [how GazePlotter counts](/docs/methods/counting/) and [Validation](/docs/advanced/validation/) |
| Find a metric you know from Tobii Pro Lab or SMI BeGaze | [Names in both programs](/docs/guide/coming-from-tobii-smi/) |
| Test a difference, or write a paper | [Statistics](/docs/guide/statistics/) and [what to report](/docs/guide/paper/) |
| Look up a word, such as fixation or AOI | [Words](/docs/guide/words/) |
| Use scripts or an AI agent | [Command line](/docs/advanced/headless/), with [a section on AI agents](/docs/advanced/headless/#work-with-an-ai-agent) |

## Questions it answers

| Question | Plot |
| --- | --- |
| Where on the picture did people look most? | [Fixation Heatmap](/docs/visualizations/fixation-heatmap/) |
| Which AOI was looked at longest, or first? | [AOI Comparison](/docs/visualizations/aoi-comparison/) |
| Who looked at what, and when? | [Scarf Plot](/docs/visualizations/scarf-plot/) |
| From which AOI did people go to which? | [Transition Matrix](/docs/visualizations/transition-matrix/) |
| Whose scanpaths are alike? | [Scanpath Similarity](/docs/visualizations/scanpath-similarity/) |

The other questions are in [all plots by question](/docs/visualizations/#which-plot-answers-which-question).

## What GazePlotter does not do

- It does not record gaze or show stimuli. Record with the software of your eye tracker.
- It does not read EyeLink `.edf` and `.asc` files or SMI `.idf` files. Convert the fixations to [CSV](/docs/upload-data/custom-csv/).
- It runs no significance tests. [Export the metrics](/docs/guide/statistics/) to a statistics program.
- It finds fixations in raw gaze samples only for Tobii Pro Lab data. For other data, it uses [the fixations in the file](/docs/upload-data/#what-each-format-brings).
- It does not correct drift and cannot move single fixations. If your eye tracker's software can correct an offset, do it there before you export.
- It has no metric of pupil size, saccade amplitude or saccade velocity.
- It does not save your work by itself. [Save the study](/docs/export/workspace/) as a file before you close the tab.
- It does not share a study online. Send the study file, or [put it on a website](/docs/upload-data/#open-a-study-from-a-link) yourself.
- It cannot delete a participant from a study. To remove one, [import the other participants again](/docs/about/privacy/#remove-a-participant).

## How to cite

If you use GazePlotter in research, cite the article in *Behavior Research Methods* and [name the version](/docs/guide/paper/#cite-gazeplotter-with-its-version), for example "GazePlotter 2.0.0 (Vojtechovska & Popelka, 2026)".

> Vojtechovska, M., Popelka, S. GazePlotter: An open-source solution for the automatic generation of scarf plots from eye-tracking data. *Behav Res* **58**, 85 (2026). [https://doi.org/10.3758/s13428-026-02959-5](https://doi.org/10.3758/s13428-026-02959-5)

```bibtex
@article{vojtechovska2026gazeplotter,
  author  = {Vojtechovska, Michaela and Popelka, Stanislav},
  title   = {GazePlotter: An open-source solution for the automatic generation of scarf plots from eye-tracking data},
  journal = {Behavior Research Methods},
  volume  = {58},
  pages   = {85},
  year    = {2026},
  doi     = {10.3758/s13428-026-02959-5}
}
```

## Report a problem

- With a GitHub account: open an issue on [GitHub Issues](https://github.com/misavojte/GazePlotter/issues). Issues are public.
- Without one: write to [mail@vojtechovska.com](mailto:mail@vojtechovska.com).

Say what you did, what you expected and which eye tracker the data came from. Do not attach participant data unless you are asked to.

When GazePlotter shows an error, click **Copy details**. It copies the error, the version of GazePlotter and the name of your browser. Paste this into the report. Read it first, because it can hold [names from your files](/docs/about/privacy/#problem-reports).

## Who makes GazePlotter

[Michaela Vojtechovska](https://vojtechovska.com) and [Stanislav Popelka](https://www.geoinformatics.upol.cz/lide/stanislav-popelka/?lang=en) develop GazePlotter at the [Eye-tracking Laboratory](https://eyetracking.upol.cz) of the Department of Geoinformatics, Palacký University Olomouc. It started in 2022 as Michaela's master's project and continued in her PhD, supervised by Stanislav.

The article and conference presentations were supported by the Czech Science Foundation (GAČR) project *Identification of barriers in the process of communication of spatial socio-demographic information* (23-06187S).

To collaborate, to ask for a feature or to teach with GazePlotter, write to [mail@vojtechovska.com](mailto:mail@vojtechovska.com). GazePlotter does not track who uses it, so we are glad to hear where it helped.

![Michaela presenting GazePlotter at the Cognition and Artificial Life conference.](/images/gazeplotter_presentation.png)

## Open source

GazePlotter is licensed under the [GNU GPL v3](https://github.com/misavojte/GazePlotter/blob/main/LICENSE). Anyone may use, host and change it, also for commercial work. The license sets conditions only for [passing GazePlotter on to others](/docs/advanced/embedding/#license), not for using it.

To play Xvid, DivX and TechSmith screen recordings, GazePlotter uses FFmpeg's libavcodec, licensed under the [LGPL 2.1 or later](https://github.com/misavojte/GazePlotter/blob/main/scripts/soft-decoder/README.md), and zlib, licensed under the zlib license.

- [Source code on GitHub](https://github.com/misavojte/GazePlotter)
- [npm package](https://www.npmjs.com/package/gazeplotter), for the command line and for [embedding GazePlotter](/docs/advanced/embedding/) in your own application
- [Changelog](/docs/changelog/)

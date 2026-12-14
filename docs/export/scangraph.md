# ScanGraph Export

ScanGraph Export writes fixation sequences as letter-coded strings in a `.txt` file for analysis in [ScanGraph](http://eyetracking.upol.cz/scangraph), the external scanpath-similarity tool of Doležalová and Popelka (2016, *Journal of Eye Movement Research*, 9(4), [doi:10.16910/jemr.9.4.5](https://doi.org/10.16910/jemr.9.4.5)).

> ScanGraph-style network analysis is already built into GazePlotter: the [Scanpath Similarity plot](/docs/visualizations/scanpath-similarity/) has a **ScanGraph** network view, powered by the [Scanpath Similarity metrics](/docs/metrics/scanpath-similarity/). Use this export only if you want to run the standalone ScanGraph tool.

## Output format

- Each AOI is assigned a letter; each participant's fixations become a string of those letters.
- The strings come from the same encoder the [Scanpath Similarity metrics](/docs/metrics/scanpath-similarity/) use: only fixations are encoded, joined AOIs share one letter, and each fixation takes the AOI it stayed in longest. A fixation in [No AOI](/docs/workspace/aoi-library#no-aoi-outside-the-stimulus-and-no-gaze-position) is written `-`, and one Outside the stimulus `+` under *Keep*; a fixation the **Fixations in no AOI** step leaves out is not written. When two AOIs share fixations on the stimulus, the export stops and names them, since a fixation in both would need two letters. The export always covers **all AOIs, all participants, and the full recording**. A plot narrowed by an AOI selection, participant selection, or time range analyses correspondingly narrowed strings.
- The file header has a key line with only the symbols that occur, `-` and `+` first and then the AOI letters, for example `# - = No AOI, + = Outside the stimulus, A = Logo, B = Text`. No AOI appears under the name you gave it. One sequence per participant follows.
- The file doubles as an OGAMA "Similarity Measurements" file, so it can be [uploaded back into GazePlotter](/docs/upload-data/ogama/) as ordinal scanpath data.

Files from GazePlotter 1.11 and earlier wrote fixations in no AOI as `#`, which ScanGraph leaves out. From 2.0, No AOI is written `-` and stays in the comparison, so ScanGraph results for the same data change; choose *Skip* to get the results that 1.11 files gave.

## Steps

The dialog works as described in [Steps](/docs/export/#steps).

- **Stimulus**: the one stimulus the file covers; the first stimulus by default.
- **Fixations in no AOI**: what the file does with fixations in no AOI (see [Fixations in no AOI](/docs/metrics#fixations-in-no-aoi)). *Skip Outside the stimulus* by default, as for scanpath similarity. On a stimulus where Outside the stimulus cannot occur, the choice is *Keep* or *Skip*, and *Keep* is selected.
  - *Keep*: No AOI is written `-` and Outside the stimulus `+`.
  - *Skip Outside the stimulus*: No AOI is written `-`; fixations off the picture or video are left out.
  - *Skip*: every fixation in no AOI is left out.
- **String form**: **Original** keeps one letter per fixation, so repeated fixations in an AOI weigh in (durations are not used); **Collapsed** folds consecutive fixations in the same AOI and compares only the order of visited AOIs. **Original** by default.
- **Check and export**: where the dialog opens. It says what will be written, for example `One text file for SMI Base holds the original strings of 12 participants, for eyetracking.upol.cz/scangraph. No AOI is written as -; fixations off the picture or video are left out.`

## Exporting

1. Click **Export** in the header.
2. Under **Figures and data**, click **Scanpaths for ScanGraph…**.
3. Read **Check and export**, and change the **Stimulus**, **Fixations in no AOI** or **String form** if needed.
4. Click **Export ScanGraph**.

## Using it in ScanGraph

1. Open the [ScanGraph web app](http://eyetracking.upol.cz/scangraph).
2. Upload the exported `.txt` file.
3. Run the analysis to generate similarity networks and visualizations.

![ScanGraph interface with uploaded sequence data.](/docs/images/scangraph-1.png)

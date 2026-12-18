# Export scanpaths as strings for ScanGraph

The ScanGraph export writes each participant's scanpath on one stimulus as a string of letters: one letter per fixation, and one letter for each Area of Interest (AOI). The text file can be opened in [ScanGraph](http://eyetracking.upol.cz/scangraph), a web tool that finds groups of similar scanpaths.

The [Scanpath Similarity](/docs/visualizations/scanpath-similarity/) plot draws the same kind of network inside GazePlotter. Use the export to work in the ScanGraph tool itself, or to see the strings that the [scanpath metrics](/docs/metrics/scanpath-similarity/) compare.

## The file

A made-up example, `<study>-ScanGraph.txt`, with a tab between the two columns:

```txt
# Contents: Similarity Measurements of scanpaths.
#
#
# Key:
# - = No AOI, A = Logo, B = Text
#
# The following part is the sequence similarity of the scanpaths
#
Sequence Similarity	Scanpath string
P01	AAB-A
P02	BBA
```

- The letters follow the order of the AOIs in the study. AOIs joined under one name share one letter. The key lists only the symbols that occur.
- `-` is No AOI, under the name you gave it. `+` is Outside the stimulus, gaze off the picture or video.
- Each fixation gets the letter of [the AOI it was on longest](/docs/metrics/scanpath-similarity/#scanpath-string-encoding). Its duration is not in the string.
- The file covers all AOIs, all participants recorded on the stimulus, and the whole recording. Selections and time ranges of a plot have no effect.
- A participant is left out when the AOIs count by their outlines and it is not known where on the screen the picture was shown.

If two AOIs share a fixation, the export stops and names them, because the fixation would need two letters. In the [AOI library](/docs/workspace/aoi-library/), join the two AOIs, or change their outlines so that they do not overlap.

## The dialog

Open it with **Export**, **Scanpaths for ScanGraph…**. It opens at **Check and export**. [The steps](/docs/export/#steps) work as in every export.

- **Stimulus**: one stimulus per file, the first one by default.
- **Fixations in no AOI**:
  - *Skip Outside the stimulus* (default): No AOI is written as `-`. Fixations off the picture or video are left out.
  - *Keep*: No AOI is written as `-`, and Outside the stimulus as `+`.
  - *Skip*: both are left out.
- **String form**:
  - *Original* (default): one letter per fixation, such as `AAB`.
  - *Collapsed*: equal letters in a row become one, such as `AB`. Only the order of the visited AOIs is compared.

Where GazePlotter cannot tell Outside the stimulus apart, **Fixations in no AOI** offers only *Keep* and *Skip*, and *Keep* is the default.

Click **Export ScanGraph**.

## Use the file in ScanGraph

1. Open the [ScanGraph web tool](http://eyetracking.upol.cz/scangraph).
2. Upload the `.txt` file. At this step the file leaves your computer, with the names of the participants.
3. Start the analysis.

![The ScanGraph web tool with an uploaded file of strings.](/docs/images/scangraph-1.png)

To compare the result with GazePlotter, use [Needleman-Wunsch similarity](/docs/metrics/scanpath-similarity/#needleman-wunsch-similarity), which has ScanGraph's weights. Set its **Fixations in no AOI** as in the export. Tick **Collapse consecutive AOIs** if you exported *Collapsed*.

GazePlotter can also read the file, as an [OGAMA file](/docs/upload-data/ogama/). It then has the order of the fixations, but no times or positions.

ScanGraph files from GazePlotter 1.11 and earlier wrote No AOI as `#`, which ScanGraph ignores. To get the results those files gave, choose *Skip*.

## Reference

Doležalová, J., & Popelka, S. (2016). ScanGraph: A novel scanpath comparison method using visualisation of graph cliques. *Journal of Eye Movement Research*, 9(4). [https://doi.org/10.16910/jemr.9.4.5](https://doi.org/10.16910/jemr.9.4.5)

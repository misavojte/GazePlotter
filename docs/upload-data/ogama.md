# OGAMA upload

GazePlotter supports the upload of data from the [OGAMA](https://ogama.net) eye-tracking software.

> **Limited analysis capabilities**: Since OGAMA data is limited to ordinal timeline representation, this affects all analysis capabilities in GazePlotter:
>
> - **[AOI Comparison](/docs/visualizations/aoi-comparison/)** - Temporal metrics (like dwell time, time to first fixation) cannot be calculated accurately
> - **[Transition matrices](/docs/visualizations/transition-matrix/)** - Dwell time aggregation methods will not work properly
> - **[Scarf plots](/docs/visualizations/scarf-plot/)** - Only sequence order is preserved, not actual timing information
> - **[Export segmented data](/docs/export/segmented-data/)** - Temporal analysis in external tools will be limited
>
> For full temporal analysis capabilities, consider using eye-tracking software that supports absolute or relative timeline export.

## Export & upload

In the OGAMA software, select:

1. `Scanpath Module`
2. `Check to display Levenshtein Distance calculation tools`
3. `Use Areas of Interest to divide the stimulus picture into subsequences`
4. `Export similarity measurements to data sheet`
5. `Sequence Similarity`

Then click `OK` to export the data.

Select the exported file after clicking the `Import` button (see [Workspace Overview](/docs/workspace/)) to start the upload and visualization.

Each character of a scanpath string is one fixation on the AOI it names, except `#`, `-` and `+`, which are read as a fixation in No AOI. A [ScanGraph export](/docs/export/scangraph) read back in therefore has its Outside the stimulus fixations under No AOI: the strings carry no gaze positions to tell off the picture from on it.

## Sample data

You can download the sample data, including other formats, from [OSF Sample Data Storage](https://osf.io/j58v3).

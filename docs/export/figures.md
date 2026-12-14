# Figure Export

The figure export renders workspace plots as publication-ready PNG or JPG images. One dialog covers every cardinality: a single figure downloads directly as an image, several bundle into a single ZIP archive. Use it to regenerate a complete figure set after a data, AOI, or settings revision without exporting each plot individually.

## Opening the Dialog

The same dialog opens from three places; they differ only in which figures are preselected.

- **Export** in the header, then **Figures…** under **Figures and data**: preselects all plots, or the current workspace selection if one exists. The entry appears only when the workspace contains at least one plot.
- **Download plot** in a plot's pane: preselects that plot.
- **Download plots** in the bulk pane (several plots selected): preselects the selection.

To paste one figure straight into slides or a document, select the plot and press `Ctrl+C` (`Cmd+C` on Mac), or right-click it and choose **Copy as image**: it puts the figure on the clipboard as a PNG at twice screen resolution with the default 20 px margin, no dialog.

## Steps

The dialog works as described in [Steps](/docs/export/#steps) and [Pick Lists](/docs/export/#pick-lists).

- **Figures**: every plot in the workspace in reading order (top to bottom, left to right), each with its subtitle (stimulus, participant selection) as its second line to tell same-type plots apart.
- **Output**: answered as, for example, `PNG, 300 DPI, 20 px margin`. After an export, the dialog reopens with that export's format, margin and resolution, remembered in this browser.
  - **Image format**: PNG (lossless, recommended) or JPG.
  - **Margin / px**: uniform white margin carved out of each figure, applied to all figures; 20 px by default.
  - **Resolution / DPI**: free entry from 72 DPI, 300 by default, with preset buttons **96 DPI, screen**, **150 DPI**, **300 DPI, print**, and **600 DPI**.
- **Check and export**: where the dialog opens. It says what will be written, for example `The figure downloads as a PNG image.` or `3 figures download as one ZIP of PNG images.`, then shows each selected figure exactly as it will export, scaled to fit the dialog; with several figures, arrows page through the set. The caption states the real output size, in pixels and in physical print size at the chosen resolution, for example `2500 × 1563 px, 21.2 × 13.2 cm at 300 DPI`.

Each figure is exported at its current workspace size and aspect ratio; the resolution only scales the output pixel density (96 DPI equals on-screen size). To change a figure's exported size or proportions, resize the plot in the workspace.

The export button reads **Export figure** for one figure and, for example, **Export 5 figures** for several.

## Download Contents

A single selected figure downloads as a bare image file named after its plot and subtitle (e.g. `GazePlotter-ScarfPlot - SMI Base, All Participants.png`). With several figures, a `GazePlotter-Figures.zip` archive downloads in which each figure is one image, named by its workspace position, plot type, and subtitle, for example:

```
01 Scarf Plot - SMI Base, All Participants.png
02 AOI Comparison - SMI Base.png
03 Transition Matrix - SMI Base.png
```

The position prefix preserves workspace order and keeps names unique. Characters not allowed in file names are replaced with spaces.

Figures render sequentially with a progress readout. A figure that cannot be rendered is reported and left out; the remaining figures still export, and the completion message states how many of the selected figures were included.

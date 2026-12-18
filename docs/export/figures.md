# Export eye-tracking figures as PNG, JPG or SVG

GazePlotter exports each plot as one picture file, in the size the plot has on the board: PNG or JPG at a resolution you set, or SVG as a vector drawing. Open the dialog with **Export**, **Figures…**.

For a paper, the usual choice is PNG at 300 DPI. Choose SVG to edit the figure in a drawing program, or when a journal asks for vector files. Do not choose SVG for a Fixation Heatmap, because its colored surface becomes [a coarse picture](#svg-vector-figures).

## The file

| Format | Content | Choose it for |
| --- | --- | --- |
| *PNG* (default) | Pixels, without loss | Papers, slides, documents |
| *JPG* | Pixels, smaller file, slight loss (quality 95%) | A plot on a photograph, where the file must be small |
| *SVG, vector* | Shapes without a resolution | Editing, vector figures in print |

- The figure has the plot's size on the board, on a white background, with a white margin around it.
- It has the axes, the legend, your highlights and the stimulus picture.
- On a video, it has the frame at which you paused the playback or let go of its bar. Without such a moment, such as before you first play, a Scanpath has the first frame, and a [Fixation Heatmap](/docs/visualizations/fixation-heatmap/#playback) has no frame.
- The name of the plot, the stimulus and the participants are not in the figure. Write them in the caption.

One figure downloads as an image named after its plot, stimulus and participants. Several figures download as `GazePlotter-Figures.zip`. They are numbered in their order on the board, from top to bottom and left to right:

```txt
01 Scarf Plot - Promo video, All participants.png
02 Transition Matrix - Promo video, All participants.png
```

## Size for print

The plot's size on the board is its printed size: 96 px are 2.54 cm. A higher resolution adds pixels but does not change the size of the text or the lines.

1. Make the plot as wide on the board as it will be printed: [drag one of its corners](/docs/workspace/#plot-manipulation). The width changes in steps of 50 px, which is 1.3 cm.
2. Open the export and choose *300 DPI, print*, or the resolution the journal asks for.
3. Read the width in centimeters below the preview. In your document, set the picture to this width.

> An AOI Comparison of 580 × 558 px with a margin of 20 px gives a page of 620 × 598 px. At 300 DPI it is 1938 × 1869 px, or 16.4 × 15.8 cm.

- Axis text is 9 pt at this size. If you shrink the figure in the document to half its width, the text becomes 4.5 pt.
- No plot can be made as narrow as one column of 8.5 cm. With a margin of 0, the smallest widths are 18.0 cm for the Scarf Plot, 15.3 cm for the Scanpath and the Fixation Heatmap, and 14.0 cm for all other plots.
- Shrunk from 14.0 to 8.5 cm, the text becomes 5.5 pt. If that is too small, print the figure across two columns.
- PNG files do not carry the DPI value, so a word processor may place the figure larger than planned. Set the width by hand.

## SVG vector figures

- Marks are shapes that a drawing program can move and recolor.
- Text is drawn as outlines. It looks the same on every computer, but it cannot be retyped or found by a search.
- Some parts are pictures inside the SVG, at screen resolution (96 DPI):
  - the surface of a Fixation Heatmap
  - the color bar of a legend
  - matrices of more than 4096 cells, such as a Recurrence Plot of more than 64 fixations
  - rows of more than 20000 marks
- The stimulus picture or video frame is also a picture inside the SVG, at its own resolution.

For a Fixation Heatmap or a large matrix in print, choose PNG at 300 DPI or more. It is sharper than the picture inside the SVG.

## The dialog

The dialog opens at **Check and export**, with a preview of each figure and its size in pixels and centimeters. [Steps and lists](/docs/export/#steps) work as in every export.

- **Figures**: all plots, or only those you had selected on the board.
- **Output**:
  - **Image format**: *PNG* (default), *JPG* or *SVG, vector*.
    - **Resolution / DPI**, for PNG and JPG: 72 or more, 300 by default. Buttons set *96 DPI, screen*, *150 DPI*, *300 DPI, print* and *600 DPI*.
  - **Margin / px**: 0 or more, 20 by default, the same for all figures.

Click **Export figure**. With several figures, the button gives their number.

A plot that has nothing to draw, or fails, is left out, and a message names it.

## One plot

Right-click the plot and click **Download plot**. To paste it into a document or slide, click **Copy as image** (`Ctrl+C`, `Cmd+C` on a Mac). The copy is a PNG at twice the screen resolution, with a margin of 20 px. Some browsers cannot copy images; use **Download plot** there. [All downloads from a plot](/docs/workspace/#download-from-a-plot) are listed with the workspace.

To make figures from a script, use the [command line](/docs/advanced/headless/#plots). It writes PNG and SVG, without the stimulus picture.

## Check before you publish

- Exported figures do not share a scale, even when the plots share one on the board. To compare two figures, [type the same range](/docs/visualizations/#shared-scales) into both plots.
- If a title is too long for the figure, it loses everything in brackets: the statistic, the time range and N. [Make the plot wider](/docs/visualizations/#who-is-left-out-by-a-time-range) on the board until the brackets are back.
- A figure does not name every setting that changes its numbers. [What to report](/docs/guide/paper/#what-to-report) lists what belongs in the caption or the methods.
- You need the right to publish the stimulus picture. If you do not have it, set **Background** of the Scanpath or Fixation Heatmap to *None* before the export.

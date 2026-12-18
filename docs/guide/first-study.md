# Eye-tracking tutorial with the demo study

This tutorial uses the demo study, which opens with GazePlotter, to get one number and one figure. The question: do people look at faces for longer when they estimate ages than when they remember clothes?

In the demo study they do. With the task *Estimate ages*, people spent on average 46.8% of their fixation time on the women's faces. With *Remember clothes*, it was 16.0%. Fixation time is the time in which the eyes rest on one place.

You need a computer with a browser. A phone does not work for this tutorial, because plots there have no **Duplicate** button.

## The question and the data

In the demo study, 13 people looked at the same painting three times, each time with another task. The painting is *Unexpected Visitors* by Ilya Repin. Yarbus (1967) used it with similar tasks in a classic experiment.

Each task is a separate stimulus, which is a picture or video shown to the participants: *Yarbus Free viewing*, *Yarbus Estimate ages* and *Yarbus Remember clothes*. The painting is divided into 8 [Areas of Interest](/docs/guide/words/#area-of-interest-aoi) (AOIs), named parts such as *Women faces*.

## From the demo study to a number

1. Open [gazeplotter.com](https://gazeplotter.com). The demo study opens by itself. If another study is open, click **Import**, then **Demo study**.
2. Click **Add plot** and pick **AOI Comparison** under **Metrics**. The plot appears with its settings open.
3. In **Stimulus**, pick *Yarbus Estimate ages*.
4. In **Metric**, pick *Relative dwell time*. It is the time a participant's eyes rested on an AOI, as a percentage of the time they rested anywhere.
5. Find the row *Women faces*. Each dot is one participant, and the black tick is the mean. Move the pointer to an empty place in the row. It shows "n = 13" and "Mean = 46.8 %".
6. Click **Duplicate**. In the settings of the copy, pick *Yarbus Remember clothes* in **Stimulus**.
7. Point at an empty place in the row *Women faces* of the copy. It shows "Mean = 16.0 %".

The usual metric for "how long did they look" is *Absolute dwell time*, in ms. Take the percentage, as here, when the recordings differ in length, because a longer recording gives more dwell time. Here they lasted 12195 ms on average with *Estimate ages* and 10324 ms with *Remember clothes*.

## From the plots to a figure

1. `Ctrl`-click the first plot (`Cmd`-click on a Mac), so that both plots are selected.
2. Tick **AOIs only**. It hides the rows *No AOI* and *Outside the stimulus* and changes no other number.
3. Type 70 into **Scale max**. On the board, the two plots share a scale, but [exported figures do not](/docs/visualizations/#shared-scales). With 70 in both, the same length means the same percentage.
4. Right-click one of the plots and click **Download 2 plots**, then **Export 2 figures**. You get a ZIP file with two PNG pictures at 300 DPI.

The pictures do not name the stimulus or the participants. Write both in the caption, for example:

> Relative dwell time on eight AOIs of the painting with the task Estimate ages (left) and Remember clothes (right). Dots are participants, n = 13 in each. Black ticks are means with 95% confidence intervals.

## What the result says

With *Estimate ages*, each of the 13 participants gave the women's faces a larger share of their time than with *Remember clothes*. For the women's bodies it is the opposite, also for all 13.

- This describes 13 people and one painting. GazePlotter does not test whether it holds for other people. For that, use a [paired test](/docs/guide/statistics/#the-same-people-on-two-stimuli), because the same people did both tasks.
- The demo study does not say in which order the tasks came. Part of the difference may come from seeing the painting for the second or third time.

## Use it in class

- Every student who opens the page gets the same demo study. It has 13 participants, whose real names were replaced, and 4 stimuli.
- If the internet connection is weak, prepare the computers to [work offline](/docs/advanced/download-gazeplotter/#work-offline).
- GazePlotter does not save by itself, and it closes the demo study without asking. To hand in work, students press `Ctrl+S` to save the [study file](/docs/export/workspace/), or send the figures.
- To give everyone your own study, [share it as a link](/docs/upload-data/#open-a-study-from-a-link). Anyone who has the link can open it.

Questions for students, with the answers:

| Question | Answer |
| --- | --- |
| How much of the time do the women's faces get with *Yarbus Free viewing*? | 29.5%, between the other two tasks |
| What does *Absolute dwell time* give for *Women faces*? | 5176 ms with *Estimate ages*, 1341 ms with *Remember clothes* |
| With *Time to first fixation* on *Yarbus Remember clothes*, why does *Visitor face* have "n = 8"? | 5 of 13 never looked at the face, so they [have no value and are not in the mean](/docs/guide/missing-data/#in-the-plot-but-not-in-the-mean) |
| Do people who read captions look at faces differently? | See [Compare two groups](/docs/guide/compare-groups/) |

## Check

Both plots show all participants, and n is 13 in every row:

| Mean relative dwell time | *Estimate ages* | *Remember clothes* |
| --- | --- | --- |
| *Women faces* | 46.8% | 16.0% |
| *Women bodies* | 7.9% | 34.0% |

If your numbers differ, check **Metric** (*Relative dwell time*), **Participants** (*All*) and **Areas of Interest** (*All*).

Next, [load your own data](/docs/upload-data/), [draw AOIs](/docs/workspace/aoi-library/#draw-aois) and find [the plot for your question](/docs/visualizations/).

## Reference

Yarbus, A. L. (1967). *Eye Movements and Vision*. Plenum Press.

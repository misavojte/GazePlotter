# Eye-tracking terms in GazePlotter

This glossary explains the eye-tracking terms used in GazePlotter and in this guide, in alphabetical order. Where Tobii Pro Lab or SMI BeGaze uses another name for the same thing, that name is given too. The full comparison is in [Coming from Tobii Pro Lab or SMI BeGaze](/docs/guide/coming-from-tobii-smi/).

| About | Terms |
| --- | --- |
| The data | [Stimulus](#stimulus), [Trial](#trial), [Gaze sample](#gaze-sample), [Fixation](#fixation), [Saccade](#saccade), [Visual angle](#visual-angle) |
| Areas | [Area of Interest](#area-of-interest-aoi), [Outline](#outline), [Marks from a file](#marks-from-a-file), [Keyframe](#keyframe) |
| Time | [Time 0](#time-0), [Time range](#time-range), [Bin](#bin), [Event](#event), [Occurrence](#occurrence) |
| What is measured | [Dwell time](#dwell-time), [Visit](#visit), [Latency](#latency), [Transition](#transition), [Scanpath](#scanpath) |
| People and numbers | [Group](#group), [Selection](#selection), [No value](#no-value), [Confidence interval](#confidence-interval), [Quartile](#quartile) |

## Area of Interest (AOI)

An AOI is a named part of a stimulus, such as the legend of a map. Metrics such as dwell time are computed for each AOI. An AOI counts fixations by its [outline](#outline) or by [marks from a file](#marks-from-a-file). See [how to draw AOIs](/docs/workspace/aoi-library/#draw-aois).

## Bin

A bin is one of the equal parts of time into which a timeline cuts each recording, such as 500 ms. Bins can also overlap. For recurrence metrics, a bin is a number of fixations instead of a time. See [Time bins](/docs/metrics/#time-bins).

## Confidence interval

A 95% confidence interval is a range around a mean. If a study were repeated 100 times, about 95 of these ranges would hold the true mean. It does not show the range of the participants' values. See [what it says about two groups](/docs/guide/compare-groups/#what-the-confidence-interval-says).

## Dwell time

Dwell time is the summed duration of a participant's fixations on an AOI, without the saccades between them. [Absolute dwell time](/docs/metrics/durations/#absolute-dwell-time) is in ms. Relative dwell time is the same as a percentage of all the participant's fixation time. In Tobii Pro Lab it is *Total duration of fixations*, in SMI BeGaze *Fixation time [ms]*. BeGaze also has a metric called *Dwell time [ms]*. It adds saccades, so it is as long as GazePlotter's dwell time or longer.

## Event

An event is something that happened at a known time during a recording, such as a key press, a click or a task. An event can have a duration or be a single moment. Events come [in your recordings or in separate files](/docs/upload-data/events/).

## Fixation

A fixation is a period in which the eyes rest on about the same place. It is computed from [gaze samples](#gaze-sample), by the eye tracker's software or by [GazePlotter](/docs/workspace/classification/). Different methods give different fixations. Tobii Pro Lab calls its method a *gaze filter*.

## Gaze sample

A gaze sample is one raw gaze point that the eye tracker measured, with its time. There are many samples in one fixation. GazePlotter reads them only from [Tobii Pro Lab data](/docs/upload-data/tobii-pro-lab/#gaze-samples).

## Group

A group is all participants with the same value of a variable, such as *control* in a column *Group*. GazePlotter makes it from a [table of your participants](/docs/workspace/participant-library/#add-a-table). To choose people by hand, use a [selection](#selection).

## Keyframe

A keyframe stores the place and shape of an AOI's outline at one moment of a video. Between two keyframes, the outline moves evenly from one to the next. If the first keyframe is set to hold, the outline stays in place and jumps at the next keyframe. See [AOIs on videos](/docs/workspace/aoi-library/#video-stimuli).

## Latency

A latency is the time until something first happens, counted from [time 0](#time-0) or from the start of the [time range](#time-range). The most used one is [Time to first fixation](/docs/metrics/counts-latency/#time-to-first-fixation) on an AOI, which SMI BeGaze calls *Entry Time [ms]*.

## Marks from a file

Marks are the AOI names that the eye tracker's software wrote into your file for each fixation or gaze sample. They say that a fixation was on the AOI, but not where the AOI is. See [count by marks or by outlines](/docs/workspace/aoi-library/#count-by-marks-or-by-outlines).

## No value

A participant has no value when there was nothing to measure, such as the time to first fixation of someone who never looked. In a table it is an empty cell. It is not 0, and it is left out of every mean. See [Empty and 0](/docs/methods/counting/#empty-and-0).

## Occurrence

An occurrence is one time that an [event](#event) happened in a recording. A task done twice has two occurrences. A time range uses one occurrence or [every one](/docs/methods/counting/#several-occurrences-of-an-event).

## Outline

An outline is the shape of an AOI, drawn on the picture or video. A fixation is on the AOI when the fixation's position is inside the outline. See [which AOI a fixation counts on](/docs/methods/counting/#which-aoi-a-fixation-counts-on).

## Quartile

The quartiles cut the sorted values into four parts of equal size. A quarter of the values lie below the first quartile and three quarters below the third. The second is the median. The box of a boxplot goes from the first to the third.

## Saccade

A saccade is the fast movement of the eyes from one fixation to the next. [Some formats](/docs/upload-data/#what-each-format-brings) bring only fixations and no saccades.

## Scanpath

A scanpath is the sequence of one participant's fixations on a stimulus. The [Scanpath](/docs/visualizations/scanpath/) plot, also called a gaze plot, draws it over the picture. [Scanpath similarity](/docs/metrics/scanpath-similarity/) compares the scanpaths of two people.

## Selection

A selection is a saved set of participants, AOIs, stimuli, events or eye-movement types that you picked by hand. A plot that uses a selection shows only its members. See [participant selections](/docs/workspace/participant-library/#participant-selections).

## Stimulus

A stimulus is what participants looked at: a picture, a video, a web page or a scene. A plot shows one stimulus, or [compares several](/docs/visualizations/stimulus-comparison/).

## Time 0

Time 0 is the moment from which times on a stimulus count. In some formats, it is the moment the stimulus appeared. In others, it is the first record in the file. See [time 0 by format](/docs/methods/counting/#time-0-and-the-end-of-a-recording).

## Time range

A time range limits a plot or an export to a part of each recording, from a start to an end. Each of them is a time in ms or an [event](#event). The nearest thing in Tobii Pro Lab is a *Time of Interest*. See [how to set it](/docs/visualizations/#time-range).

## Transition

A transition is a step from one fixation to the next. The step can go to another AOI or stay within the same AOI. With the setting *Visit changes*, only steps between different AOIs count. See [transition metrics](/docs/metrics/transitions/).

## Trial

A trial is one showing of one stimulus to one participant. SMI BeGaze uses this word. This guide mostly says recording.

## Visit

A visit is one or more fixations in a row on the same AOI. It ends when the next fixation is somewhere else. Tobii Pro Lab counts them as *Number of Visits*, SMI BeGaze as *Glances count*. The [duration of a visit](/docs/metrics/durations/#visit-duration) is the sum of its fixations. Pro Lab also adds the saccades, blinks and invalid data between them.

## Visual angle

Visual angle is the size of a thing, or the distance between two points, as seen from the eye, in degrees. It depends on the size of the screen and on the distance of the eye. GazePlotter needs it to [classify eye movements](/docs/workspace/classification/#what-a-method-needs).

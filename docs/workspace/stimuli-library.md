# Stimuli: pictures, videos, screen size and viewing distance

The stimuli library holds what your participants looked at: each stimulus with its picture or video, and the screen it was shown on. Open it with **Stimuli** in the panel, or with **Edit stimuli & selections** in a plot's settings.

| To | Do this | Needed for |
| --- | --- | --- |
| Show the picture or video behind the gaze | [Attach it](#pictures-and-videos) | drawing AOIs, the background of a scanpath or heatmap |
| Say where on the screen a picture was shown | [Pick its placement](#where-a-picture-was-shown) | counting fixations on the AOIs you draw on a picture |
| Give each participant their own screen recording | [Add the videos](#each-participants-own-video) | studies of an app or a website |
| Enter the screen's size and the viewing distance | [Type them in](#screens-real-pictures-and-distance) | degrees of visual angle |
| Say from which corner, and in which unit, the gaze is measured | [Answer **Gaze starts**](#where-the-gaze-data-start) | files that do not say, such as a CSV |
| Count two stimuli as one | [Join them](#join-stimuli) | two versions or two names of one stimulus |
| Show only some stimuli in a plot | [Make a selection](#stimulus-selections) | plots over several stimuli |

An orange circle marks a question you should answer. Until you answer it, positions or AOI hits may be wrong. New names and a new order change no numbers.

Also on this page: [checks](#checks), [what the library shows](#what-the-library-shows), [what it cannot do](#what-the-library-cannot-do).

## Pictures and videos

If you opened a Tobii Pro Lab project or a BeGaze experiment, its pictures and videos are already there. For other data, attach the files:

1. Name each file after its stimulus, such as `Shelf A.png`. Capitals do not matter.
2. Drop the files on the page, together with the recordings or later. You can also click **Actions**, **Add files…**.
3. If **Attach pictures and videos** opens, check which file goes to which stimulus. If a file matches no stimulus, pick one for it or leave the file out.
4. Click the button, such as "Attach 6".
5. If you attached pictures, look for an orange circle. It asks [where the picture was shown](#where-a-picture-was-shown).

To attach one file, click the stimulus, then **Attach picture or video…**.

Once a stimulus has a picture or video, fixations off it count as [Outside the stimulus](/docs/workspace/aoi-library/#no-aoi-outside-the-stimulus-and-no-gaze-position) instead of No AOI. For a picture, GazePlotter must also know [where it was shown](#where-a-picture-was-shown).

### File formats

Use PNG or JPEG for pictures and MP4 with H.264 for videos. These work in every common browser. Other files:

| File | Can GazePlotter read it? |
| --- | --- |
| Other pictures | Yes, if your browser can show them |
| MP4, MOV, WebM, MKV or AVI with H.264, HEVC, VP8, VP9 or AV1 video | Yes, if your browser can play that kind of video |
| Xvid, DivX or TechSmith video (Camtasia, Tobii screen recordings) | Yes, in every browser |
| WMV, FLV, MPG, MTS | No. Convert them to MP4 |

### When the video begins

If the video and the fixations are out of step, type the right value at **Starts at** on the stimulus's page. **Starts at** is the moment the video's first frame was shown, in ms from the start of the stimulus in the recording. It is negative if the video started first.

The value is 0 unless your eye tracker's project or an AOI file gives another.

When you change **Starts at**, the outlines you drew or checked on the video move in time with it. Outlines from an AOI file, and copies that nobody has checked, keep their time in the recording.

### Replace or remove a file

**Replace picture…** puts another file in the same place, at the same size. **Remove picture** takes only the file away. In both cases the AOI outlines and their hits stay.

If you replace a video, give the new one the same length. GazePlotter does not check it.

If a stimulus says "Shelf A.png not found", the study knows where the picture was shown but does not hold the file. Click **Attach picture again…**.

## Where a picture was shown

Gaze is measured in pixels of the screen. To know which part of the picture a fixation hit, GazePlotter needs to know where on the screen the picture was. The answer is in the script or the settings of your experiment. Pick it under **Placement**:

| Answer | The picture was shown | Needs the screen's size |
| --- | --- | --- |
| **Fitted** | In the middle, made as large as the screen allows, in proportion. Other software calls it Fit or Scale to screen | yes |
| **Own size, centred** | In the middle, at its own size in pixels | yes |
| **Own size, top left** | In the top left corner, at its own size in pixels | no |
| **Stretched** | Over the whole screen, out of proportion | yes |
| **At a position** | Where you type it: left, top, width and height in pixels of the screen | no |
| **It moved, or not known** | It scrolled, panned or zoomed, or nobody knows | no |

The answer changes which part of the picture a fixation hits:

> A picture of 800 by 600 px was shown on a screen of 1920 by 1080 px. A fixation is at x = 700, y = 500 on the screen. With *Own size, top left* it hits the picture at 700, 500. With *Own size, centred* it hits it at 140, 260. With *Fitted* it hits it at about 256, 278.

There is no usual answer. If the screen's size is known, the page shows how your fixations would lie on the picture with four of the answers. Do not pick the one that looks best: the gaze would then decide its own AOI hits.

What happens to the numbers:

- Before you answer, the picture counts as *Own size, top left*. The [codebook](/docs/export/metric-data/#codebook) of a metric export names the stimuli without an answer.
- If your answer needs the screen's size, the page asks for it. Until you type the size, AOIs drawn on the picture have no hits: no value, not 0.
- With *It moved, or not known*, AOIs drawn on the picture have no hits. Marks from your file still count. To get hits, attach [each participant's screen recording](#each-participants-own-video), or import gaze that the eye tracker's software mapped onto the picture.
- If people had screens of different sizes, one answer is still enough. GazePlotter places the picture on each person's own screen.

GazePlotter does not ask in three cases:

- The picture is exactly as large as the screen.
- The file states the placement, as a Tobii Pro Lab project does.
- The gaze has no positions, or was already mapped onto the picture.

### Answer for many pictures at once

Click **Placement** above the tiles and pick an answer. It applies to every stimulus that has no answer yet.

To change stimuli that already have an answer, click **Actions**, **Show every picture as**. It sets all stimuli, or only those of the open selection. Then change the exceptions on their own pages.

*At a position* fits one picture only, so you can pick it only on the page of a stimulus.

### Check the answer

The page of the stimulus draws the screen, the picture and the fixations. Fixations off the picture are orange. Two counts stand below:

- **Off the screen**: people looked away or the eye tracker drifted. If there are many, check the size of the screen and [where the gaze data start](#where-the-gaze-data-start).
- **On the screen, off the picture**: these fixations count as Outside the stimulus.

If the page says "The picture is larger than the screen", your experiment probably scaled the picture down or let people scroll it.

**Fixations from** picks whose fixations are drawn. The drawing holds at most 20000 fixations, but the counts include all of them.

## Each participant's own video

In a study of an app or a website, everyone sees their own screen. You can attach one screen recording per participant to the same stimulus.

Each video must have the size of the screen in pixels. A smaller copy puts every fixation and AOI in the wrong place. If many fixations are off the video, export the video again at full size.

1. Name each video after the stimulus and the participant, such as `Checkout P05.mp4`.
2. Click **Actions**, **Add files…**, or drop the videos on the page.
3. Check where each video goes and confirm.

- A video named only after the stimulus, such as `Checkout.mp4`, is shown for everyone.
- If a name is close but not the same, such as `P5` for `P05`, tick the box "Read the close name as that participant".
- A stimulus has either one video for everyone or own videos, not both. The first own video you attach removes the video for everyone.
- AOI outlines drawn on the video for everyone are copied to each participant. You [check them there](/docs/workspace/aoi-library/#copy-to-other-participants).

**All participants** has one row per person. It shows which part of the recording the video covers, or *No video*. *File not found* means that the study does not hold the file. Click a person to see their video with their fixations, and to set its **Starts at**.

**Remove P05's video** takes only the file away. The outlines drawn on it stay and count.

A scanpath shows its participant's own video. A heatmap of several participants shows no video.

## Screens, real pictures and distance

Visual angle is the size of a thing as the eye sees it, in degrees. GazePlotter works it out from the size of the screen and the distance of the eyes. You need it for two things: the [classification](/docs/workspace/classification/) of eye movements, and the [automatic radius](/docs/visualizations/fixation-heatmap/#choosing-a-radius) of the heatmap. AOI hits do not need visual angle, but some [placements](#where-a-picture-was-shown) need the screen's size in pixels.

Click **Screen**, **Real size** or **Eye distance** above the tiles and type what is missing:

- **Screen**: the width and height in pixels that were set during the experiment.
- **Real size**: the width and height of the lit area in cm, without the frame. Measure it with a ruler.
- **Eye distance**: from the eyes to the middle of the screen, in cm.

- You can type only what the eye tracker did not record. The exception is a [stimulus shown on another screen](#several-screens).
- If the eye tracker recorded where the eyes were, that position is used at each moment. A typed distance holds for the whole recording, with the eye straight in front of the middle of the screen.
- An error in the distance changes the angles. At 60 cm, an error of 5 cm changes speeds in degrees by about 8%.
- If you change a value after GazePlotter classified the eye movements, it classifies the recordings concerned again. The [methods text](/docs/workspace/classification/#methods-text) says which recordings used typed values.

### Several screens

If some stimuli or some people were on another screen:

1. On the page of the screen, click **Some were on another screen…**.
2. Tick the stimuli or the people.
3. Pick a screen that the study already has, or type another size. For the scene video of eye-tracking glasses, pick **None: seen through glasses, or not known**.

- A size you type for stimuli replaces what the eye tracker recorded for them.
- If the eye tracker recorded a person's screen, you cannot move that person to another screen.
- If everything was on another screen, change the first screen instead.
- With **None**, there are no degrees, and [placements](#where-a-picture-was-shown) that need the screen's size do not work.
- **Put back on the first screen** undoes the change.

### Real pictures

Some software maps the gaze from eye-tracking glasses onto a picture, such as a photo of a shelf. The gaze is then measured in pixels of that picture, so there is no placement to pick. The first check is called **Measured on** instead of **Screen**.

To get degrees, attach the picture. Then type how wide the real thing was (**Whole width**) and how far away people stood (**From eyes**), both in cm.

## Where the gaze data start

Some files, such as a custom CSV, do not say from which corner their gaze positions count, or in which unit. Click **Gaze starts** above the tiles and pick what your software wrote. Files from Tobii, SMI and OGAMA say it, so you are not asked.

| The values look like | Choices |
| --- | --- |
| Pixels | **Top left** (most software) or **Bottom left** |
| Pixels, about half of them below 0 | **Centre, y up** (PsychoPy *pix*) or **Centre, y down** |
| Between 0 and 1 | **Top left** (Tobii Pro SDK, and surfaces from Pupil Cloud) or **Bottom left** (Pupil Core) |
| Around 0, within about 1 | **Centre, edges at 1** (PsychoPy *norm*) or **Centre, in heights** (PsychoPy *height*) |

PsychoPy *norm* and *height* give values that look alike. Check the units in your script.

Every answer except **Top left** in pixels also needs the size of the screen. Until you type it, plots draw the gaze without the picture, and AOIs drawn on the picture have no hits.

Before you answer:

- Values that look like pixels counted from a corner are read from the top left and marked *assumed*.
- Other values cannot be placed on the screen. Plots draw the gaze without the picture, and AOIs drawn on it have no hits.

If your files contain different kinds of values, you answer for each kind.

## Checks

The checks stand above the tiles: **Screen**, **Real size**, **Eye distance**, **Placement**, and **Gaze starts** where the file does not say. If the study has several screens, each one has its own checks. Click a check to answer it.

| Mark | Means |
| --- | --- |
| Green tick | Known |
| Orange circle | Positions or AOI hits may be wrong until you answer. The stimuli concerned have the same circle |
| Plus | Nothing is wrong. If you fill it in, you get degrees |
| Dash | It cannot be known |

Each value says where it comes from: *tracker*, *typed* or *assumed*. The command line [prints the same checks](/docs/advanced/headless/#screens-and-placement).

## Join stimuli

If one stimulus has two names or two versions, such as `Ad` and `Ad_pilot`, you can join them and read their recordings as one.

1. Click **Actions**, **Join several…** and pick the stimuli.
2. Pick the one whose name should stay.
3. Check the result and confirm.

To join only two, open one of them and click **Join into another stimulus…**.

- You cannot join stimuli if one participant has a recording on more than one of them: "Someone recorded more than one".
- The joined stimulus shows the picture and the AOI outlines of the stimulus that came first in your files, which need not be the one whose name you kept. The other pictures and outlines are kept.
- To split one off again, open the stimulus and click **Make it its own** under **Made from**. Its picture and outlines come back.
- A selection that held one of the stimuli now holds the joined one.

On import, GazePlotter ignores capital letters, and spaces at the start or end of a name. So `scene` and `Scene` become one stimulus. If one participant was recorded on both, they stay two stimuli, and the later one is called `Scene (2)`. **Import**, under **Current data**, lists these cases.

## Stimulus selections

A selection is a saved set of stimuli. You use it in plots over several stimuli, such as the [Metric Matrix](/docs/visualizations/metric-matrix/) and [Stimulus Comparison](/docs/visualizations/stimulus-comparison/). To make one, click the button above the list, then **New selection…**. The rest works as for [participant selections](/docs/workspace/participant-library/#participant-selections).

## What the library shows

**What people saw** shows each stimulus as a tile: the picture where it was shown on the screen, with the fixations over it. Fixations off the picture are orange. A dashed frame means that the placement is not known. A video shows its first frame, without fixations.

Click a row or a tile to open the stimulus. **Open AOIs** leads to [its AOIs](/docs/workspace/aoi-library/). To change many names, see [rename several](/docs/workspace/participant-library/#rename-several-participants).

Attached files are saved inside the [`.gazeplotter` file](/docs/export/workspace/).

## What the library cannot do

- It cannot correct drift of the eye tracker. GazePlotter never moves the gaze to fit a picture.
- It cannot follow a picture that scrolled. Attach a screen recording for each participant.
- It cannot show both a picture for everyone and own videos on one stimulus.
- It cannot delete a stimulus. To leave it out of plots, use a selection or pick another stimulus.

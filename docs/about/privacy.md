# Privacy: what happens to your eye-tracking data

GazePlotter at gazeplotter.com is a website that reads and computes your eye-tracking data in the browser, on your own computer. It does not upload your files, and it has no user accounts.

On this page: [what is read](#what-is-read), [what leaves your computer](#what-leaves-your-computer), [what stays in the browser](#what-stays-in-the-browser), [what a saved file holds](#what-a-saved-file-holds), [what exports hold](#what-exports-hold), [share without names](#share-a-study-without-names), [remove a participant](#remove-a-participant), [AI agents](#command-line-and-ai-agents), [without the website](#work-without-the-website), [text for an ethics application](#text-for-an-ethics-application).

- The files you load are read on your computer and sent nowhere.
- All plots and numbers are computed on your computer.
- The website itself comes from a server, which receives your IP address, the number of your internet connection.
- A study is kept only in the file you save. That file holds the participants' names as they were in your files, also after you rename them.

This page describes what the program does. It does not judge whether that meets the rules of your institution or country.

## What is read

GazePlotter reads the files and folders that you choose or drop on the page, and the table cells or the link that you paste. It reads no other files.

From a Tobii Pro Lab project folder or an SMI BeGaze experiment folder, it opens only the files it needs. It does not read participant properties such as age or eyesight, keyboard input, webcam video or audio. The page of each [format](/docs/upload-data/) lists under Not read what is left out.

## What leaves your computer

The program never sends your files or your study. These are the requests it makes:

| When | Where it goes | What is sent |
| --- | --- | --- |
| You open GazePlotter or a page of this guide | gazeplotter.com, hosted on GitHub Pages | a request for the program, the demo study or the page |
| You open a file [from a link](/docs/upload-data/#open-a-study-from-a-link) | the site that holds the file | a request for that file |
| You open an address with `?dataUrl=` | gazeplotter.com, then the site that holds the file | the whole address, which includes the address of the file |
| You click a link to another site | that site | what any click on a link sends |

Every request carries your IP address. Browsers also send their name and version. What GitHub or another site keeps of these requests is up to that site; see [GitHub's own description](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection).

The program, its fonts and the demo study all come from gazeplotter.com. GazePlotter contains no analytics, no advertising and no code that reports errors.

GazePlotter cannot share a study for you. If you put a file on a public website yourself, anyone with its address can open it.

One page of the website sends more: the [survey page](#the-survey-page).

### Problem reports

If an error or a note appears, **Copy details** puts a text on your clipboard. It can hold the names of your files, participants and stimuli. For an error, it also holds the browser and technical details. Nothing is sent until you paste the text somewhere. [Issues on GitHub](/docs/#report-a-problem) are public, so read the text before you post it.

### The survey page

The address gazeplotter.com/survey belongs to a user study about GazePlotter. No menu of the app leads there. After you consent on that page, it sends the following to eyetracking.upol.cz at Palacký University Olomouc, where it is stored:

- each action you take in the workspace, with the names you type
- your answers
- the browser, the window size, the address of the page and a session number

The consent text on that page says what is kept and for how long. Do not open your own data on that page. The app at gazeplotter.com and this guide send none of this.

## What stays in the browser

GazePlotter stores nothing of your study in the browser. If you close the tab without saving, your work is gone. GazePlotter sets no cookies. It stores only this in the browser:

- the program and the guide pages you opened, so that they can [work offline](/docs/advanced/download-gazeplotter/)
- the demo study
- your last choices in the export dialogs, such as the delimiter and the resolution
- the version of GazePlotter you last used
- the address of the page, if you opened a study with `?dataUrl=`
- the session number of the survey, if you took part

Clearing the site's data in the browser's settings removes all of it. The browser's own history and downloads are separate.

## What a saved file holds

A saved `.gazeplotter` file holds the whole study, not only what the plots show. It is not encrypted: anyone who has the file can read it.

| Content | Details |
| --- | --- |
| Names of participants | the name you see and the name from your file |
| Recordings | every fixation and other eye movement with time and position; for some formats also the name of the recording |
| Gaze samples, if imported | the gaze point, the eye position and the pupil diameter of each eye |
| Variables | each group, age or score you added, per participant |
| Events | names and times, as in your files |
| Pictures and videos | the original files, whole, with the sound and the people in them |
| Areas of Interest (AOIs), selections, plots and metrics | with the names you gave; for AOIs also the names from your files |
| [Import record](/docs/advanced/source-metadata/#current-data) | names and sizes of the files and folders, date of the import, the browser that read them, and notes, which can name participants |
| Recordings left out at import | stimulus, participant and reason |
| Changes from the command line | each command with its date, including renames |

All participants are in the file, also those that no plot shows.

> In a copy of the demo study, *Astrid* was renamed to *P01*. The plots and tables then show P01. The saved file still holds *Astrid*.

## What exports hold

- Metric tables and figures hold the names you see. The import record is not in them.
- The metric export adds the [codebook](/docs/export/metric-data/#codebook) by default, and with it the edit log. To send only the table, untick **Include metric codebook**.
- Exports of eye movements and events hold the names you see. With **Names** set to *Imported (as in the file)*, they hold the names from your files instead.
- The [edit log](/docs/export/#edit-log) holds your renames, so it has both names. It also lists who has each value of your variables.
- Most tables hold the values of each participant separately. Whoever has your list of codes, or the saved file, can tell who is who.

## Share a study without names

Renaming does not remove a name. To make a file that never held the names:

1. Replace the names with codes in the files of your eye tracker, or in its software before you export. If the names of files and folders contain a person's name, rename those too.
2. Load the files in GazePlotter.
3. Save the study.

If you have only the saved study, export the eye movements as CSV with **Names** on *Displayed (joined, renamed)*, and load that file as a new study. Pictures, AOI outlines, gaze samples, events and variables do not come along.

Faces and names in a video or a picture stay. GazePlotter cannot blur them.

## Remove a participant

GazePlotter cannot delete a participant from a study, neither in the app nor on the command line. A [participant selection](/docs/workspace/participant-library/#participant-selections) leaves someone out of plots and exports, but their data stay in the saved file.

If a participant withdraws consent:

1. Remove their recordings from your files.
2. Import the rest as a new study.
3. Delete the older saved files and exports. GazePlotter does not know where they are.

If you have only the saved study, export the eye movements of the other participants as CSV and load that file, as [above](#share-a-study-without-names). The same things are lost.

## Command line and AI agents

The [command line](/docs/advanced/headless/) reads your files on your computer and sends nothing. Only its installation downloads the program, from npm.

If an AI agent uses the command line for you, GazePlotter still sends nothing, but the agent does. What the agent reads goes to the company that runs its model, unless the model runs on your computer. The agent reads:

- the names of participants, stimuli, AOIs, events and files, which `inspect` prints
- the old names as well: after a rename, `inspect` lists the name from the file beside the new one
- the groups and other variables, and every table it opens; the run record beside a table lists the participants too
- any other file on the computer that you let it read

To keep names from reaching the model, replace them in the files before the agent starts.

## Work without the website

- After two visits with a connection, GazePlotter can [run without one](/docs/advanced/download-gazeplotter/).
- You can [build the website from its source code](/docs/advanced/app-dev-build/) and run it on your own computer or server. It then comes from there, not from GitHub.

The source code is [public](https://github.com/misavojte/GazePlotter), so these statements can be checked.

This page covers gazeplotter.com and the command line. Other programs can contain GazePlotter, and they may store or send more.

## Text for an ethics application

Change the parts in brackets to what you do:

> Eye-tracking recordings are analyzed with GazePlotter [2.0.0], a web application that reads the files and computes the results in the browser on [a computer of the department]. The recordings are not uploaded. The program is delivered by gazeplotter.com, hosted on GitHub Pages, which receives the IP address of that computer and no recordings. Participants are named by codes in the files before they are loaded. The saved study file, which holds all recordings under these codes, is stored on [storage] and deleted [when].

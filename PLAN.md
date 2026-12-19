# 2.0.0: Prepare, vendor folders, samples and I-VT

Owner, 2026-12-09: the release becomes 2.0.0 and carries, beside Prepare, reading the vendors' own study folders (SMI BeGaze, Tobii Pro Lab) and gaze samples with GazePlotter's own I-VT. Numbers differ from 1.x (Outside the stimulus, refused overlaps, real frame grids), workspaces do not open in 1.x, and the tool now prepares studies instead of only plotting exports. Done properly, not held small.

### Release checklist

- Before pushing 2.0.0: read the Tobii Pro Lab licence text (shown at installation) for a clause against disclosing benchmark or comparison results. If present, reword docs/advanced/validation.md to method and scripts only, without published figures (legal memo 2026-12-09).

- Run `scripts/validation` on the reference projects (the Pro Lab project the demo comes from, the BeGaze UrbanPlanner folder with its Event Statistics export) and update `docs/advanced/validation.md` with the figures, the GazePlotter version and the date.

## Workspace and Prepare

The workspace stays the one home of the app. Preparing the data (stimuli, AOIs, participants, events, eye movements) opens beside it, never instead of it. One release, one PR. Branched from 1-11-1; rebase onto main once 1.11.1 (#74) is merged.

Decided 2026-12-04 after an expert comparison (product designer, HCI researcher, eye-tracking lab lead): all three rejected the step model (header tabs Import | Prepare | Visualize | Export, step pages, slide transitions). It reads as a pipeline novices feel they must walk, it puts many choices in front of people before they ask for any, and it has several ways out with different meanings (Back to plot, the Visualize tab, browser Back). This plan describes the end state only.

## Header

As on main: brand on the left; on the right quiet icon and label buttons, a divider, then the red **Read guide** button (Guide on phones; in the guide it reads Launch app).

- **Import**: opens the Import dialog (below).
- **Prepare ⌄**: the only button with a menu (below).
- **Export**: opens the export dialog, as on main, with the unsaved-changes dot.
- No Metadata button: its report belongs to Import.
- Phones: the brand mark without the word; Import, Prepare and Export as icons (their names stay for screen readers), as on main; Read guide reads Guide.

## Import

- With no data loaded, the empty workspace itself is the drop zone. Files dropped anywhere load.
- Before data: the Import button opens the file picker and the supported formats.
- Once data is loaded: Import opens the import report, with **Load other data** inside it. The report leads with Not imported (what was excluded and why), then counts and per-stimulus tables under displayed names, then merges; build, parsing, errors and memory fold into Technical details. Download as CSV keeps everything.
- Opening a workspace file also shows the report, so recordings left out are visible before anyone compares numbers.
- The exclusion warning toast has a Show report button.

## Prepare

The menu lists the libraries by the names the rest of the app uses: **Stimuli**, **Areas of Interest**, **Participants**, **Events** (only when the data has events), **Eye movements**. Items that do not apply to the loaded data are hidden.

### The library page

- Every library opens in the workspace's own panel, as a plot's settings do (first line with the way back, the title, the stimulus picker under it; then the list, a page or a task; Undo and Redo in the panel's foot), and shows its data on the grey surface over the board. Changed from a nearly full screen dialog on 2026-12-13 (owner): Prepare reads as part of the same app, not a window over it. The panel's view under the library (the study or a plot's settings) and the board stay mounted and out of reach, so closing shows them as they were and the plots follow every edit. The panel drills with the plot settings' short slide (16 px, 200 ms; the M3 shared axis was tried on 2026-12-13 and the owner preferred the quieter slide); the data side comes in by a fade through.
- Libraries stack only when one opens another (Stimuli from an AOI's page); Back names the library below. Picking another library from the menu replaces the one open. Layer ids are one count with the dialogs, which the history router uses to tell the front layer.
- A plot pane's Edit link (Edit AOIs, Edit stimuli, Edit participants, Edit events) opens its library on that plot's stimulus. Opened from the menu, a library shows the last stimulus used.
- The back arrow, Escape or Back closes it; focus returns to the link or menu it was opened from.
- Escape first cancels what is in progress (an outline being drawn, a field being edited); only then does it close the page.
- Edits apply as they are made, one undo step each; closing keeps them. Undo and redo work while the page is open and after it closes. No Save, no Discard.
- Browser Back and the phone back gesture close the open page instead of leaving the app.
- The title is the library's name, the same word as in the menu, the pane links and the docs.

### Inside the libraries

All five libraries are built from one kit (slice 3a) and speak one language. Each is a list with the open item beside it. The list and its selections work as the participant and stimulus lists did; the open item, its verbs and the save model work as the AOI library did. The AOI library then moves onto the v7 model below: one list across stimuli, an explicit counting source per AOI (Count by outline), and Delete. Stimuli keep media and placement on their page.

Still to build inside: slices 3a, 4 to 11.

## Visualize

- A category over several AOIs ("All logos") is an AOI, made by Join with **Keep them as AOIs too** ticked (decided 2026-12-05, owner; replaces the per-plot "Each AOI / Each selection" unit). A selection only picks which AOIs a plot shows (ledger 14v); no plot has a mode that merges, so every AOI means the same in every plot and export.
- A joined AOI is always recomputed from the union of its parts' hits, never by summing their values.
- AOI overlap rule (owner approved 2026-12-07, design-notes/audit-2026-12-06/overlap-decision.md). Marginal measures (dwell, counts, TTFF, was fixated, visits, AOIs fixated, scarf, heatmaps, Ridgeline and Heatmap streams, exports of those) count a fixation in every AOI it hits and never add AOIs up. Partition measures (metric category transition, rqa-aoi or scanpath, the recurrence AOI method, the stacked AOI stream, the ScanGraph export) need one AOI per fixation: they refuse, per stimulus, wherever two shown AOIs share a fixation (their hit intervals intersect with positive length, over every participant and the whole recording), naming the pairs and giving one step. Elsewhere each fixation reads as its label: the AOI held longest, No AOI only when strictly longer, ties to the AOI entered first. A split (A then B inside one fixation) is not overlap. An AOI and a part it keeps overlap by definition.
- Engine: the per-block remap (slice 6, replacing `AoiGroupReader`) maps hit items to AOI slots; a kept part maps its items to its own slot and to the joined AOI's.

## AOI system (workspace v7)

Decided 2026-12-04. An eight-seat board (eye-tracking methodologist, practitioner, HCI scientist, computer scientist, Tobii Pro Lab AOI engineer, UX designer, wearable and VR specialist, browser performance engineer) designed it, and the owner adopted the board's spec and all seven of its recommendations. v7 is the last schema bump: the container is final, and later features add code or new entries only. 1.12.0 stores only what it uses (owner decision 8, 2026-12-05).

### Principles

- Names are the only identity written to files (AOIs, parts, groups, families, media): equal after NFC and trimming, case-sensitive; case-only twins are shown, never joined. Stimuli and participants keep their row ids inside the workspace. In memory, ids are Uint32, allocated per session, never reused in a session and never saved. Inside a file, one record may point at another by its position in that file (as glTF does); a position is a pointer, never identity, and is rewritten on every save and merge.
- Three strata. Evidence (samples, vendor hit spans, presence, mapped coordinates, frame tables, import records) is written by import and never changed. Decisions change only by command. Derived data (hit index, exposure, set shapes, methods record) is never saved and never in undo.
- A hit is a time interval: the instants of a gaze unit when the AOI is active and the unit's point is inside it, edges half-open.
- Missing, absent, zero: a missing unit (not shown, not mapped, lost, uncoded) leaves numerator and denominator; an AOI never exposed has no value; an exposed AOI never hit reads 0.
- One rule per number; no number depends on display order.
- No number changes unasked. Rename, recolour, reorder and grouping change no value. Rule switches and bulk commands preview gained and lost before Apply; direct edits (shape, key, alignment) commit on release and show gained and lost after, with Undo.

### Records

- **Recording**: participant, clock origin, duration, sections. Every time is Float64 µs on its clock.
- **Unit set**: the fixations of one import or detection run. Re-detection adds a set.
- **Segments**, per recording, columnar: startUs, endUs (Float64), category, unit set. No AOI fields.
- **Media file**: name, kind, size, duration, fingerprint, linked or packed. Scene videos are always linked, packed only on request.
- **Medium**: kind `screen`, `reference`, `scene` or `objects`; extent in medium pixels; transform (`identity`, `affine`, `spans`); segments (media file, frame table with its source, sync record with offset and rate). Scene media belong to (stimulus, recording); the others to a stimulus.
- **Evidence**, per recording: samples (time Float64; x, y Float32 in the declared unit; validity runs; optional fixation id); presence per medium; mapped coordinates (unit, origin, score); given hit spans (Float64 µs, Uint32 label) with activity spans and a header (format, version, import, judged on units or rows, states recorded, cardinality).
- **AOI**: name, colour, order, counting source (`given` or `outline`), planned flag, and the AOIs it keeps as parts (empty for most). No AOI is an entry.
- **Part** (decision 10): one named source of hits, of one kind. A file part is one vendor AOI string (evidence: its name never changes); a drawn part is the name its outlines were drawn under (a decision). Later kinds: a code part (one coder), a proposal part. Each part counts for one AOI or none, study-wide; that is the only place membership lives. Whether a part counts is a pure predicate of its AOI's counting source and its kind.
- **Exception**: (stimulus, part, AOI or none), sparse, sorted: a part that counts for another AOI on one stimulus (Separate). Applied after the part's study-wide AOI.
- **Track**, one per outline, binary and columnar: part, medium, shape kind (rectangle, ellipse, polygon); keys with time (NaN when still), geometry (Float32), interpolation (linear or step) and origin (drawn, imported, accepted after viewing, accepted unseen); hidden spans (Float64 pairs); later can't-tell and reviewed spans. The medium is the stimulus now, (stimulus, recording) for scene video. The kernel reads this table as it is.
- **Proposals** (saved, never counted or exported), **codes** (assigned fixations, with coder), **groups** (study-wide, members by name), **families** (a generated set as one entry with a binary member table keyed by position).
- **Import records** and an append-only **provenance log** in `aois.json`. Undo history itself is never saved.

### Hits

- Picture outlines: the whole unit counts when its point is inside. Screen video: the fixation point is tested against each displayed frame's shape. Scene video: gaze samples only, each against its own frame, never fixation centroids.
- Given spans judged per unit (Tobii I-VT, BeGaze, Pupil, codes) cover whole units and are voided by re-detection, which is reported. Spans judged per row (Tobii raw, Varjo) are clipped per unit and survive it.
- Exposure = visibility ∩ presence ∩ activity. A still picture without activity data is exposed while shown. Video hits without it have unknown exposure, so only exposure-based measures are refused.
- Shares are over observed time: AOI rows, No AOI and Outside sum to 100 %. Not mapped is listed with a count and a time, never a percentage. Gaze off the picture is Outside on every medium kind.
- Unions are taken per unit. Single labels exist only for overlap-free sets: the state held longest, No AOI only when strictly longer, ties to the earlier start in time (never list or file order).
- Partition measures need an overlap-free set on each stimulus they compute on (the overlap rule under Visualize); 100 % holds only there. Exposure measures need known exposure.
- Agreement between a candidate and the counting source: Cohen's kappa, a confusion matrix, Bland-Altman for dwell.

### Storage

- `workspace.json` (container v7: recordings, unit sets, media files, media, metrics, layout).
- `aois/aois.json`: `catalog` ([{name, color, countBy, planned?, keeps?: [catalog index]}]), `file` ([[catalog index or -1, "vendor string"]]), `drawn` ([catalog index] when the part is named like its AOI, else [[catalog index, "name"]]), `except` ([[stimulus, part index over file then drawn, catalog index or -1]]), `groups` ([{name, members: [catalog index]}]), imports, provenance log, `features`, `requires`, entry descriptors. Each string is written once. Beside it `aois/tracks/outlines.bin` (the track columns, with a descriptor), later `proposals/`, `families/` and `codes/`.
- Import records carry their vendor labels once (`labels`) and the (label, stimulus) pairs they declare; given spans' label is an index into its import's labels, so evidence never names an AOI.
- `evidence/samples/`, `given/`, `presence/`, `mapped/`, `frames/` and `segments/`, per recording. `media/` for packed files.
- Entry paths are opaque and stable; a descriptor names each entry's owner, layout, version and columns.
- Uint32 for every id, offset and count; Float64 µs for every time.
- Unknown kinds, columns and entries are kept verbatim, left out of counts, reported once and saved back. An unknown required feature opens AOIs read-only (as glTF's `extensionsRequired`).
- The AOI file (later) is a declared projection of `aois/` that never carries codes, proposals or samples.

### Compute

- Hit index blocks per (medium, recording, unit kind): whole-unit runs (row0, row1, item; Uint32), partial entries for moving outlines (row, item, t0, t1), unit state as runs, and a remap from items to AOI slots. An item is a part id (file spans through the import's label-to-part table, tracks through their part), so blocks never depend on catalog order, names or counting sources; they rebuild only when evidence or geometry changes. One study remap serves every stimulus; a stimulus with exceptions gets its own. Readers union per unit.
- One pure kernel over timed points: bounding-box reject up to 64 AOIs, else a CSR grid; moving outlines swept over the frame grid. It runs in workers with transferables (no SharedArrayBuffer), and inline when headless. Samples live in workers.
- The data epoch carries the changed blocks and a kind (`appearance`, `remap`, `hits`). Plot caches key on their own blocks, so a key drag re-derives only the plots of that recording.
- Budgets (estimates, to be measured): picture outline edit 0.1 ms; screen study rebuild 10 to 30 ms warm; scene counting from samples 1 to 4 s in workers; samples 115 MB for 30 participants × 20 min at 200 Hz.

### Owner decisions, 2026-12-04

1. 1.12.0 stores everything and ships hand keyframes on scene video, counted from samples. Assisted tracking comes later.
2. Outlines are in medium pixels; alignment is a direct edit with Undo. Outlines were never released, so no user workspace is converted.
3. v6 Varjo "fixations" become object spans in the migration, reported, with no-object time listed for re-import.
4. Outside is one state on every medium. In migrated screen studies AOI shares do not change; No AOI splits into No AOI and Outside, and the report says so.
5. Per-recording videos are always linked by fingerprint and packed only on request.
6. Groups are study-wide. Per-stimulus scope can be added later without a migration.
7. Two gates:
   - a real Pro Lab export (moving AOI, overlapping AOIs, tags, " - " names, a zero-hit AOI, a snapshot) before the Tobii ingest changes merge;
   - a clickable prototype test before the video screens are built out (7 of 8 novices succeed unaided; nobody misreads which rule an AOI counts by).

### Owner decisions, 2026-12-05

8. 1.12.0 stores only what 1.12.0 uses. A record kind enters the file in the release that builds the feature reading and writing it, as a new described entry under `features`, kept verbatim by older builds and gated by `requires` when needed; never a schema bump. Not stored in 1.12.0, each left to that mechanism: proposals (assisted tracking), families and their member tables (reading studies), codes (assigned fixations), vendor-mapped coordinates (wearables), agreement records. Stored, because 1.12.0 ships hand keyframes on video (decision 1): samples, and each video file's frame times on its media file row (runs of start, step and count on file time, fitted from the container's or BeGaze's frame table when the file is attached, so they go with the file on replace, remove and undo; written for every file in one `media/frames.bin` entry that `mediaFrames` describes). Not stored (board 3 slice 1, 2026-12-07): sync records (a video's start is the medium row's `startUs`) and presence (a medium's presence is the cell's section, derived). Media are three tables in `workspace.json`: `mediaFiles`, `media` (one row per screen: shared per stimulus row, or one recording's own) and `mappings` (design-notes/prepare/board3/60-slice1-plan.md). The Records and Storage sections above describe the full design; their layout for these kinds is a sketch for the release that builds them, not a 1.12.0 commitment.
9. One way to merge AOIs: Join. Its switch **Keep them as AOIs too** makes a category ("All logos") that counts the union while its parts stay AOIs. No per-plot "Each selection" unit, no second verb, no hiding parts through a selection: selections only pick.
10. **One study-wide part table** (owner, 2026-12-05, from a computer scientist's design; replaces the name map, placements keyed by AOI name and the rename-everywhere join). Judged on the end shape only, never on the size of the change (owner: "the blast of change is not a variable"; "every saved byte counts, both in RAM and gazeplotter files"). An AOI is a set of parts (file or drawn); membership lives on the part with sparse per-stimulus exceptions. One intent changes membership: `part.put {moves: [{part, stimulus or null, aoi or none}]}` (null: study-wide, clearing that part's exceptions).
    - Create: `aoi.put`, a drawn part named like the AOI, `track.put`. Add, remove or redraw an outline: `track.put` (outlines shared, never copied). Edit one: `track.edit`, its keys by time and its hidden spans; the inverse holds only the keys it touched (that medium's blocks only).
    - Rename: `aoi.put` with the new name; drawn parts named like the old name follow, metric picks by name follow; no part or track is rewritten.
    - Join: `part.put` moves every part of the joined AOIs to the target, their exceptions follow, `aoi.put` removes them. Drawn parts keep their names, so every joined part stays listed on the AOI's page and can be moved out again. Keep them as AOIs too: `aoi.put` keeps only.
    - Make it its own: a new AOI named after the part (counting source from its kind) and `part.put` for that part; into another AOI: `part.put` only. Separate on one stimulus: exceptions for each part of the AOI on that stimulus.
    - Delete: file parts point at none and stay listed on No AOI (evidence, recoverable with Move); drawn parts and their tracks are removed (Undo restores them).
    - Undo holds the patch of what changed, never a copy of all rows or outlines; ids are never reused, so undo restores them exactly.
    - Merge and re-import: the catalog by name, parts by (kind, name), import records verbatim; a file part mapped differently in the incoming file gets exceptions on that file's stimuli, so no number changes unasked. On re-import vendor strings match file parts first.
    - In memory: AOIs and parts as typed columns by id (`countBy`, `kind` Uint8Array; `aoi` Uint32Array with none = 0xFFFFFFFF; keeps as CSR; order and slot-of arrays); tracks as rows of one outline each, the kernel's `Track` as it is (typed arrays; loaded ones are views into the file's buffer); an edit makes new arrays for the one outline it changes and shares every other row. Estimated for 30 stimuli, 40 participants, 60 AOIs, 200 outlines, 15 joins: about 11 KB in RAM (today about 88 KB plus a full outline copy per undo step) and about 12 KB in the file (today about 44 KB).
11. **Every named library on one items-and-parts model** (owner, 2026-12-05: "to have it similarly and make it all better, more performant, consistent"). Participants, stimuli, event channels and eye-movement types use the same shared data-layer module as AOIs (decision 10), the data-side counterpart of the Prepare kit: an item table (typed columns by in-memory id: name, colour, order) and a part table (one row per imported row: the original name once, the item it counts for as Uint32). Join, Make it its own and Join into another are `part.put` with patch undo in every library; files store items by position and parts as [item index, "original name"], each string once; merge matches items by name and parts by (kind, name). Membership is stored, never inferred from equal display names.
    - Participants and stimuli are the data's axes: evidence stays per original row and one remap (an item to rows CSR) gathers rows into items at read time. Merging no longer folds evidence buffers, so the merge log, buffer boundaries, AOI and channel dictionary remaps and the fold and unfold at save go. No per-stimulus exceptions on these axes.
    - Event channels have two part kinds: imported channels and interval channels the event library derives. Eye-movement types have file parts only; Fixation stays locked.

## Slices, in order

1. Header and dialogs: restore main's header (HeaderAction buttons, divider, Read guide), Import and Export as dialogs, the Prepare menu. Remove the step model: step tabs, StepPage, step routing and history entries, slide transitions, the Prepare page with its second tab row, Back to plot. The Import and Export pages' content moves into their dialogs. **Done** (`21c9afa1`).
2. Import: empty workspace as drop zone, report on Import once loaded, report on opening a workspace file. **Done** (`21c9afa1`).
3. Library dialog: one dialog host for every library, pane Edit links, last stimulus remembered, Escape and Back rules, focus return, full screen on phones. **Done** (`21c9afa1`). The library is an ordinary dialog of the shared modal system: `defineModal({ size: 'fill', keepsShortcuts: true })` in `src/lib/prepare/definitions.ts`, content `LibraryDialog.svelte`, state `panelState.svelte.ts` (the open library is read from the modal stack). A dialog's content puts its own controls in the header and claims Escape through `getModalEntry()` (`src/lib/modals/modalEntry.ts`). Every dialog lost its footer; the header is one row: Back when stacked, title, the content's controls, close. Back maps open dialogs to history entries in `src/routes/+page.svelte`. The panel opening and the libraries' doc pages are updated; the rest of the library docs still describe the old dialogs (slice 7).
3a. **One library kit.** **Done** (`b8612b66`, order task `49556cf8`). Decided 2026-12-05 (owner). The AOI library was built apart; every library now shares its components and words. Built fresh in `src/lib/prepare/kit/`, never grafted onto `EditableEntityList`.
   - The main list has no selection (owner, 2026-12-05): a click opens the item's page, nothing else. No checkboxes, no Cmd or Shift-click, no selection pane, no multi-drag. Picking several happens only inside a task, in the kit's one "pick several" step, so every library's bulk change works the same way. Saved selections stay in the list head; a selection's page shows its members and "Change members…". New selection and Join of several are tasks (name or target, pick, Check). A row can be double height (stimuli: picture, name, and a second line).
   - Order: superseded by 3b (drag the row on the list, Sort in Actions). Every other sort key (imported order, fixations, colour) stays gone.
   - Screens give way through the kit's `Swap` (M3 tokens): shared axis X in the AOI panel (a page in from the right, back the reverse), fade through on the page pane beside the other lists (the list stays still). Reduced motion swaps at once.
   - Tasks are made for novices who may fear breaking something: numbered steps, and a Check step that says in plain words what will change, shows it where it can, and ends "You can undo this afterwards." Red only on the final commit, Cancel beside it. Motion uses the M3 tokens in `src/lib/shared/motion.ts` and only uncovers a step, confirms a commit, moves a row or carries the panel from one screen to the next.
   - From the AOI library, for every library:
     - every edit applies at once, one undo step, the step named on Undo ("Undo rename"). No draft: `libraryDraft`, `draftDock`, `SelectionTray`, `leaveGuard` and `holdsDraft` go, and so do the dialog's AOI branches;
     - the open item is a page (its layout: 3b), Esc climbing one level per press;
     - destination edits are task screens (3b); removals apply at once with a named Undo (3b). Rename by pattern becomes a task; the regex flyout goes;
     - one notice table per library in the AOI table's shape; toasts only for effects that leave the view.
   - One word, Join, for making several items one. Paths: the "Join into another …" task, and a taken name offering Join. Check-then-Merge, the "when saved" notes and the Undo buttons inside notes go.
   - A joined item's page lists its parts ("Made from N …"), each with "Make it its own", which replaces Split.
   - One list row (row, column head, Find, empty line); the row's content comes from the library (fixation counts and "Not here" for AOIs, a picture for stimuli).
   - The AOI Selections screens (SelectionsList, SelectionPage with its ticks) go.
   - Defect: a press inside the selection pane ends the open selection before the click lands (`data-selection-keep` missing on the pane).
   - Tests: the kit's selection and Esc rules on one fake library; each library's join, make-its-own, rename and reorder as one undo step.
3b. **Kit upgrade: one way to everything.** Decided 2026-12-05 (owner), designed on the canvas https://claude.ai/artifact/ABtLv5MEoZMxYhNhH5q2EG after three adversarial UX reviews and the owner's comments. The canvas inventory board is the checklist: every operation has exactly one way in.
   - Two rules, in every library: to change one thing, open it; for the whole list, use Actions. Nothing is hidden behind ⋯; no search, no Cmd K, no hint lines, no tours.
   - Layout: left is what it is, right is how it looks in the data. The list, a page and every task take the left, one at a time, pushed sideways (about 200 ms, X only). The right keeps showing the data: the picture (AOIs, Stimuli), recordings per stimulus (Participants), occurrences (Events). Eye movements: a work-in-progress mark, its data view in a later release. On a phone the left shows first and the data is one tap away. No focus or widening mode, no card, scrim or dim inside the dialog.
   - The list:
     - a row ends in a chevron (it opens); a grip shows at its left edge on hover, always on touch; dragging the row moves it, one undo step "Change order"; Alt+Up and Alt+Down move the focused row. The Reorder screen (`kit/OrderTask.svelte`) and the uncommitted Frame focus mode go.
     - the value on a row is "14 of 15 people": participants with at least one fixation in it on this stimulus, out of every participant in the dataset; under All stimuli, on any stimulus. The same unit on No AOI and Outside the picture. "0 of 15 people" in grey, never a warning. Fixation counts live on the pages.
     - the list head is a button ("All 24 AOIs ▾") with the saved selections, how many plots use each, and New selection….
     - Actions: Join several… (tick rows, or Pick by name), Rename several…, Sort A to Z, Sort Z to A, plus a library's own (Create intervals…). The library's main act stays a footer button (New AOI…, also on every AOI page so Add outline is not mistaken for it).
     - right-click on a row opens the same items as its page's links, an unadvertised accelerator.
   - The page:
     - a small back link naming the context ("‹ AOIs on Cereal shelf"), no repeated name;
     - the name, editable in place, with a pencil (always visible); the colour swatch with ▾;
     - one plain table. AOIs: Looked at by, Fixations on <stimulus>, Fixations on all stimuli, Not counted on (each stimulus with its reason: no gaze data, no outline), Counted by (Outlines or Tobii marks; opens the two radios with the exact `ruleMeaning` sentences; a pick applies), Made from (N names in your file; opens them with Make it its own);
     - the AOI's outlines on this stimulus as tiles ("Outline 1", plus Not counted, Moves or Still; no counts on tiles) and Add outline; Make it its own on <stimulus>… there; not on this stimulus: "Not on Shelf B yet" and Draw it here; outlines that do not count are dashed on the picture;
     - actions as visible links: Join into another …; Delete <name> last, in red.
   - Tasks: a header with the task's title and a quiet status, no back and no X; Cancel beside a commit that names its result ("Join 3 into P07"). Join several: tapping a row picks it and shows it on the right; Into starts empty (with two picked, the one shown). Numbered steps stay only where a task truly has steps (New AOI: name, shape, draw).
   - Undo and deletes: removals apply at once, no Check step; Undo in the header always names the edit ("Undo delete Price tag") and is greyed when there is nothing.
   - Rename several: the result of every row before the commit; a row landing on an existing name reads "p07 → P07, joins P07" and the commit names both ("Rename 12 and join 2"). Never a silent join.
   - Data work: participants-with-a-fixation per (AOI or bucket, stimulus) and per AOI over all stimuli, from the binary readers, no per-row allocation, fast on 10 GB imports.
   - Keep from the uncommitted kit work: `kit/Rows.svelte` (its drag moves into the list), the task header without a way out, focus returning to the way in, the dialog hiding the stimulus picker while it changes nothing.
   - Docs: re-check docs/metrics and the library pages after the change.
   - **Done** (`4576f7cc`, 2026-12-05). Differences from the above:
     - Eye movements has its real view on the right (shares per participant), no work-in-progress mark: the view already existed.
     - A name in your file, on an AOI's page, has one action, Make it its own…, which opens the Move task (its own AOI, or into another).
     - Kit: `Rows` (drag, chevron, grip, right-click), `ActionsMenu`, `PageLinks`, `PickRows`, `DataView`, `NameField title`, `Frame` (phone: one side at a time); AOI Join and Rename several are `AoiBulkTask`, TaskPanel keeps New AOI, Copy, Own AOI and Move. The library pages and the workspace index ("How every library works") describe it.
3c. **One camera.** Decided 2026-12-05 (owner, with the recommendations below). Three surfaces have a view onto 2D content, each with its own code:
   - Workspace: `WorkspaceCamera` (`workspace/camera.svelte.ts`, 429 lines) with `cameraGestures.ts` (188). State `{x, y, zoom}`, zoom 0.25 to 1, soft wall, animated fit, reveal and steps, the Ctrl+wheel hint, a TouchEvent pinch with slack, cooperative and canvas-first modes.
   - Stimuli stage: `StimulusStage.svelte` plus `stage.ts` and `mediaAlignment.ts`. State `View {scale, offsetX, offsetY}`, the same thing under other names. `manualView ?? fitView(...)`, unbounded zoom, no wall (the picture can be lost off screen), a fixed ×1.15 per wheel event (a trackpad pinch sends dozens, so it races), ×1.25 buttons, a second pinch built on pointer events (`Pinch`, `pinchView`), its own wheel listener, no animation.
   - AOIs stage: `aoi-library/Stage.svelte`. A fixed fit with its own padding (24 px, band) and its own `toScreen`/`toMedium`. No zoom or pan, so small AOIs are hard to draw. It also breaks `stageInsets`' promise that a stimulus sits at the same place and scale on both tabs.
   - Target: one model in `src/lib/shared/camera/`, which every surface uses. The workspace camera is the base because it is the mature one.
     - `core.ts`, pure: `View = {x, y, zoom}`, `toScreen`, `toWorld`, `fit(world, frame, insets, limits)`, `zoomAround(view, zoom, anchor, limits)`, `wall(view, world, frame, margin)`, `wheelZoom(view, event)`. `View`, `fitView`, `zoomView`, `toView` and `toWorld` leave `mediaAlignment.ts`, which keeps rects, snapping and hit tests. `plots/shared/stimulusSpace.ts` calls `core.fit`.
     - `camera.svelte.ts`: one `Camera` class, the current `WorkspaceCamera` made generic. Options: `limits: () => {min, max}`, `insets`, `wall` margin. It observes its own frame size (stages drop their ResizeObserver and `bind:` sizes) and has a `fitted` state: while fitted, a resize or new content refits. Any gesture clears it; `fit()` sets it. This replaces the stage's `manualView ?? fitView` and its "new stimulus resets" effect (`camera.fit()` on stimulus change).
     - `gestures.ts`: the current `cameraWheelAction` and `cameraTouchAction` as one attachment `cameraGestures(camera, { wheel: 'cooperative' | 'pan', oneFinger: panTarget | null, onPinchStart, onPlainWheel })`. It stays on TouchEvents: under the workspace's `touch-action: pan-x pan-y` the browser cancels pointer streams on a two-finger move, which is why the workspace is on touch events. `onPinchStart` is how a stage drops a half-made drag or draw when a second finger lands.
     - `ZoomControls.svelte`: zoom out, zoom in and fit, taking a camera; used by both stages. The workspace keeps `WorkspaceControls` (100 % and shortcuts), calling the same camera methods.
   - Workspace-only stays in the workspace as pure functions that compute a target view and call `camera.jump(view)` or `camera.animateTo(view)`: `open` (document from the top, never below 0.5), `enter` (pull back from 1:1), `followShift`. Selection `reveal` is generic and stays on the class.
   - One zoom rule everywhere: a factor per step, not a sum. The workspace's +0.05 is a 20 % step at 25 % and a 5 % step at 100 %. Wheel zoom is `zoom × exp(−deltaY × k)` with `deltaMode` handled, so a mouse notch and a trackpad pinch both feel right. Behaviour change on both surfaces.
   - Limits: workspace 0.25 to 1 as now. Stages: from half the fitted zoom up to 8 screen px per media px, so the fit is always reachable and a pixel can be inspected.
   - Stages get the soft wall (some of the picture always stays in view) and double-click fit, both tabs. The AOIs stage gains zoom, pinch and pan. Pan on the AOIs stage: drag on empty picture with no tool active, middle-button drag always, two fingers always. A drawing tool keeps one finger and the left button.
   - Both stages fit with `stageInsets`, so the AOIs stage drops its own padding and band arithmetic. The stimulus is at the same place on both tabs, as `stageInsets` already claims.
   - Deleted: `Pinch`, `pinchView`, `zoomByButton`, `ZOOM_STEP` and the stage's wheel effect, pan drag view maths and `manualView` (`stage.ts`, `StimulusStage.svelte`); the AOIs stage's `fit`, `toScreen`, `toMedium` and ResizeObserver; `fitView` and `zoomView` in `mediaAlignment.ts`; `cameraGestures.ts` as a workspace file. Estimate: about 250 lines out, and the AOIs stage gains zoom without code of its own.
   - Tests: `workspaceCamera.test.ts` becomes `camera.test.ts` (core + class + gestures; the touch cases carry over as they are). The `pinchView`, `Pinch` and `zoomByButton` cases in `prepareStage.test.ts` go, covered by the shared gesture tests. The `fitView`/`zoomView` cases in `mediaAlignment.test.ts` move to the core. One new case per stage: a fitted camera refits on resize and stops after a gesture.
   - Order (one PR, part of 1.12.0): core and class with the workspace on it, nothing visible changing except the factor zoom; then the Stimuli stage; then the AOIs stage. svelte-check and the suite after each.
   - For the owner:
     - Camera motion in Prepare. The workspace animates fit and zoom steps (200 ms, off under reduced motion). The motion rule allows motion only for steps, commits and reorders. Recommendation: the same animated camera on the stages, since a camera move is a view change, not chrome; else stages pass `animate: false`.
     - The AOIs stage pan rule above (empty drag without a tool, middle button, two fingers).
   - **Done** (`92c3b815`, 2026-12-05), revised to one feel (owner). Differences from the above:
     - One behaviour on every surface: fit on open (a new load, a new stimulus), stay fitted on resize (owner, 2026-12-07: a fit refits at once as the frame changes size, the workspace plot settings pane included, until the first pan, zoom or other camera move; fitting again makes it fitted again; the workspace's open view is not a fit), soft wall 120 px, zoom from min(25 %, the fit) up to the surface's ceiling (workspace 1:1, stages 8 screen px per picture px), double-click fits everywhere (workspace: on the bare desk). No zoom buttons on the stages (`ZoomControls` and the stage hint placement `hintSlot` are gone).
     - One Svelte attachment, `{@attach camera.surface(params)}` (code in `shared/camera/gestures.ts`, no import at the call site): it makes its node the camera's frame and handles wheel, two-finger pinch, the touch pinch guard (`camera.pinching`, `onPinch`), double-click fit and, with `pan` (default on), the middle button and presses a stage hands over with `camera.pan(event)`. Double-click never fits on a control or inside `[data-no-fit]` (plots, the action chip, the stage panels); `fits` adds a condition (AOIs stage: not while drawing). The workspace passes `pan: false` and keeps its pan in the grid drag controller.
     - `Camera` options are only `maxZoom`, `insets`, `content` and `initial` (the workspace sets its content later with `setContentBounds`). `workspace/camera.ts` holds `openLayout`/`enterLayout`, which take the layout bounds.
     - The plots use the camera `View {x, y, zoom}`; `shared/camera/core` is in the engine's allowed pure modules.
     - Canvas-first plain-wheel pan now follows the one-finger targets (not over a selected plot or controls).
     - Size, against HEAD: source 890 lines in, 1047 out (−157); code characters without comments and whitespace −2,251 (−2 %), the AOIs stage's new zoom and pan included.
3d. **The AOI library on the kit.** Decided 2026-12-05 (owner): as many reusable parts as possible live in `src/lib/prepare/kit` and every library uses them. The AOI library had re-implemented the kit's middle layer (controller, shell, Join and Rename several, Actions, pages), because the kit keyed rows by number and the AOI library by name. **Done** (2026-12-05, not committed):
   - AOI rows carry numbers from the data layer (`AoiRows` in `data/library/commands.ts`), never saved; a rename, a rename by pattern and a join keep the number. The planner stays name-based; `named(command)` translates at the data boundary. Rename, join, reorder, selections and rename-names are the kit's `NamedCommand` for AOIs too.
   - One controller, `kit/libraryUi.svelte.ts`; the AOI controller extends it with only the stimulus in view, drawing, outlines, buckets, video and media. The kit owns info toasts with Undo from a per-library notice table, the spoken live region, landing after undo and redo, the Esc guard (`TaskGuard`) and the Actions menu.
   - One shell, `kit/Library.svelte` (was `NamedLibrary`): page and extra-screen slots, the list foot, the right pane, Cmd+Z and Shift+Cmd+Z in every library. AOI pages use the kit's page model; only the bucket pages and Without outline are AOI screens.
   - One Join and Rename several task (`kit/NamedTask`); `AoiBulkTask`, `AoiRow`, the AOI Actions menu and `namedLibraryUi` are gone. One page component (`kit/ItemPage`, a plain renderer; `namedPage` fills it for named libraries), one row text (`kit/RowText`), one swatch.
   - One rename by pattern (`renameByPattern`), one `freeName`, one planner for named commands (`planNamed`) in `data/library/namedItems.ts`; one data contract (`KitLibraryData<C, O, F>`).
   - The AOI fixture moved to `tests/helpers/aoiLibraryFixture.ts`.
   - Behaviour changes: Participants, Stimuli, Events and Eye movements gain Cmd+Z in the dialog, the spoken region and toasts lifted above the phone footer; their Rename several reads "Rename 1 and join 1" where two rows meet one name (as AOIs did); a Participants or Stimuli join into itself is refused as such; the AOI list marks the first row current before any is opened; the Move task's taken-name sentence no longer claims names ignore case.
   - Size: `prepare/` and `data/library/` 16,249 to 14,591 lines (889 of it the fixture leaving `src/`). Tests: only the two stale files fail (29, baseline 30).
   - Left: `stepLog.ts` holds the class `LoggedLibraryData`; `LibraryData.named` stays public for the notice words.

4. **v7 container.** **Done.** Built in `382446fe` (AOI v7 data layer): `workspace.json`, `aois/aois.json`, evidence entries named by descriptors, unknown columns and entries kept through a save, `features` and `requires` (an unknown required feature opens AOIs read-only). Unknown fields on a catalog entry are kept through open, every planner edit and save (`unknownFields` in `data/aois/catalog.ts`; fixed 2026-12-05, the reader had dropped them). Checked against decision 8 (2026-12-05): the `mapped` layout is gone, an old entry of it is kept as passthrough; the tests below are in `workspaceV7Container.test.ts`.
   - Zip layout, described stable entry paths, tagged unions with passthrough, `features` and `requires`, unknown entries carried through a save.
   - Files: `src/lib/data/ingest/formats/workspaceZip.ts`, `src/lib/data/export/mappers/workspace.ts`, `src/lib/data/ingest/workspace/validator.ts`, `src/lib/data/types.ts`.
   - Tests: round-trip a synthetic unknown kind, column and entry; an unknown required feature opens AOIs read-only.
5. **Time and evidence.** **Mostly built** in `382446fe` (status checked 2026-12-05):
   - Built: recordings on one µs clock with sections; a columnar segment table without AOI fields; unit sets; given spans with headers (`aoiPool`, `AOI_COUNT` and `AOI_POINTER` remain only in the v6 reader `ingest/workspace/legacySegments.ts`); samples, presence, frame tables, sync records and import records as evidence kinds (`src/lib/data/evidence/`); per-cell reads through `engine/cellView.ts`. Mapped coordinates are not stored (decision 8).
   - Parity so far: `tests/aoiParity.test.ts` recomputes every metric on six fixtures (demo.json, etvis.json, etvis26.json, demo.gazeplotter, a small CSV, Tobii glasses) against a snapshot the 1.11 engine wrote, and passes. Full coverage is slice 13, last. The file list below names files that no longer exist (`storedSegments`, `reader.segment`).
   - The original scope:
   - Recordings on one µs clock with sections; per-recording columnar segments without AOI fields; unit sets.
   - Given hit spans with headers, replacing `aoiPool`, `AOI_COUNT` and `AOI_POINTER`.
   - Presence, mapped coordinates, samples, frame tables, sync records and import records.
   - Index tables per (stimulus, participant) become views over recordings.
   - Files: `src/lib/data/binary/` (schema, storedSegments, reader.segment, converters), `src/lib/data/ingest/kernel/segmentWriter.ts` and `sink.ts`, `src/lib/data/merge/`, `src/lib/data/ingest/workspace/combine.ts`, and the 24 users of the segment layout.
   - Tests: every format's fixtures give identical fixation metrics before and after.
6. **Decisions and the derived core.** **Mostly built** in `382446fe` (status checked 2026-12-05):
   - Built: catalog, name map, outlines, groups and media; the hit kernel, blocks and remap in `src/lib/data/hits/` (`aoiHits.ts` and `reader.aoiGroup.ts` are gone); the epoch kinds (`appearance`, `remap`, `hits`); the metric cache and the scarf key on per-stimulus `hitsVersion` and `remapVersion`. Tests: `hitKernel.test.ts`, `hitWorker.test.ts`, `aoiOutlineHits.test.ts`.
   - Built 2026-12-07: the app recounts in one worker (`hits/runner.ts`: `WorkerHits`, started by the session; `inlineHits` where no worker exists). A change recounts the blocks already read in one message per stimulus, units transferred; the stimulus reads wholly as it was until they land under its ticket (a stale reply is dropped), then `hitsVersion` moves and the plots redraw. Heatmap maps and the extent cache read no hits (fixations and the picture region only), so they need no per-block key. Tests: `hitWorker.test.ts`.
   - Open: a block's first read still builds on the main thread (an answer is needed at once; a pending state would reach every reader); no bundled esbuild bench found.
   - Not stored in 1.12.0 (decision 8): proposals, codes, families, provenance beyond import records.
   - The original scope:
   - Decisions: catalog, name map, placements, binary tracks, proposals, codes, groups, families, media with transforms, provenance log.
   - The hit kernel (new `src/lib/data/hits/`: kernel, worker, blocks, remap, exposure, set shapes) replaces `src/lib/data/binary/aoiHits.ts` and `reader.aoiGroup.ts`.
   - The epoch carries changed blocks and kinds. The metric cache, heatmap maps, extent cache and scarf slices key per block.
   - Tests:
     - kernel parity, worker against inline;
     - half-open edges;
     - frame-grid overlaps on a synthetic moving square;
     - a key drag dirties only its span.
   - Bench in a bundled esbuild harness, not in vitest.
7. **Commands and planner.** **Mostly built** (`382446fe`, `8c5e9fc6`):
   - Built:
     - commands `aoi.put` (also the counting source and deletes), `aoi.rename`, `aoi.order`, `aoi.labels`, `outline.put`, `group.put`, `noAoi.put`, each reversed by `aoi.restore` (`outline.put` by itself, so nudges coalesce);
     - `updateNoAoiTreatment` and the AOI axis of `updateSelections` are gone;
     - the typed registry of AOI-name holders (`data/aois/references.ts`);
     - the planner: `planAoi(meta, intents)` in `data/aois/plan.ts` returns edit, inverse, name map and the decisions after; `reachOf` in `data/aois/reach.ts` returns the stimuli reached and per-AOI gained and lost fixation rows (a join: gains of the AOI that stays, losses of the one joined). The bus and the AOI library previews share it;
     - the 256 MB undo byte budget.
   - CLI (`c844a1fc`): `set --do` AOI lines (rename aois, selection aois, noaoi) go through the planner; `gazeplotter plan <study> --do ...` prints, as JSON, what each line would do and the fixations each AOI gains and loses, writing nothing. The other verbs are the commands the CLI had: `describe` is `help operations`, `apply` is `set --do`, `valid` is the list of lines that cannot be applied (exit 2).
   - Read-only AOIs: one rule, `aoiRefusal` in `data/aois/plan.ts`, checked by `planAoi`, so the app, the library and the CLI refuse alike; the bus refuses every AOI command the planner refuses, with the planner's words. The No AOI bucket stays editable, its undo included.
   - Open: undo showing its scope (not checked).
   - Built: `track.edit` (2026-12-06): single outlines changed by key, small inverses. Each outline edit is one undo step; the store merges none (the AOI stage merges its own run of arrow nudges).
   - Built: outline shape model v2 (2026-12-06), stages A to C:
     - Model: `OutlineShape` is a box or an oval (`angle`, `u0 v0 u1 v1` on the shape's own axes, u = x cos + y sin, v = y cos - x sin) or a polygon (`angle`, corner points). The angle is unwrapped, so a turn glides the short or the long way as drawn; a snapped angle is stored exactly (multiples of 15 degrees). Box, oval and polygon are explicit kinds, never inferred from corners.
     - Track: keys carry their shape; `TrackChange` is a list of steps (keys, hidden, corners). A kind change (`changeOf {kind: 'kind'}`) rewrites every key and makes none. A corner insert or removal covers one run of gliding keys (`cornerRunKeys`) and inverts exactly; a polygon keeps three corners; corner counts change only after a held key. Crossing edges are found by `crossingEdges` in `data/aois/shape.ts`.
     - Editor (`aoi-library/geometry.ts`, `Stage.svelte`, `OutlineShapeRows.svelte`): resize along the turned axes, clamped at the minimum, `Shift` for proportions; rotate snaps within 2 degrees of each 15, `Shift` frees it, the turn accumulates across a drag; cursors follow the turned direction; small frames drop the middle squares, then the corners; the rotate handle goes below an off-screen top; coarse pointers get a larger reach. The selected outline wins clicks; a second click on the spot picks the next in the stack. Shape row (Box, Oval, Polygon; Frame or Corners on a polygon), Delete corner (or Delete from N keyframes), and centre, size and angle as numbers, on the outline page and on a drawing task's Check. Corners: click an edge dot to add, `Tab` and arrows with a live region, `Delete` removes the selected corner, else the keyframe at the playhead. Crossing edges red and Done refused; an outline hidden at the playhead is dotted and takes no edits. Edits between keyframes add one; double-click only fits.
     - Undo: in a library dialog the workspace leaves Cmd+Z to the library, so keyboard undo stays within a running task's steps and one Redo after Cancel brings the task back.
   - Deferred: `placement.put` and `medium.put` to slice 11; `proposal.accept`, `proposal.reject` and `code.put` to Later (not stored, decision 8).
   - The original scope:
   - Commands, all with set payloads:
     - `aoi.put`; `aoi.rename` (a taken name joins, origins kept for exact undo); `aoi.order`; `aoi.setSource`;
     - `nameMap.put`, `placement.put`, `group.put`, `medium.put`;
     - `track.edit`, `proposal.accept`, `proposal.reject`, `code.put`.
   - They replace `updateAois`, `updateAoiShapes`, `updateNoAoiTreatment` and the AOI axis of `updateSelections`.
   - A typed registry of every field holding an AOI name (groups, metric `AoiRef` by name, plot settings, placements, name map) is rewritten on rename, join and delete.
   - `plan(state, intent)` returns delta, inverse, scope and reach (gained and lost as Uint32 unit rows). The UI preview, the headless API and the command bus share it.
   - Undo:
     - one gesture per step; nudges coalesce within 1 s;
     - undo shows its scope;
     - a 256 MB byte budget instead of `MAX_UNDO_STACK_SIZE` 50.
   - Headless and the CLI gain `describe`, `valid` (with failing targets), `plan` and `apply`, in the JSON an MCP server would serve.
8. **Metrics on intervals.** Built 2026-12-07 (decision: design-notes/audit-2026-12-06/interval-measures-decision.md, with the owner's answers of 2026-12-07).
   - One per-stimulus gate: `unmetNeed` (aoiSlots.ts) returns the first need of an instance the shown AOIs do not meet, with its reason. Needs are data: `partition` on the transition, recurrence and scanpath recipes, `known-visibility` on Visible time and on the TTFF switch when on (`ParamDef.whenOn`). `instanceNeeds` lists them; `help metrics` and the instance listing show them. Every consumer keeps one call: `resolveMetric` users refuse on one stimulus; plots and exports that span stimuli refuse per stimulus (Metric Matrix cells, Stimulus Comparison rows, the metrics table leaves those rows out and says why). The refusal is painted on the plot's canvas with one step. Headless `query` computes with no gate.
   - Visibility: visible spans per (stimulus, shown AOI slot), Float64 pairs with Uint32 offsets, derived and never saved, cached on the hits and remap versions like `aoiOverlaps`, cut per scan to the time range and the participant's record (`InitCtx.visible`). A still picture shows every AOI for the whole trial. A drawn outline is visible outside its hidden spans while the video plays, present before its first key. A part counted from a file on a video has unknown visibility, so its AOI is refused.
   - Measures: Time on AOI, Relative dwell time (description wording only), TTFF, First fixation duration, the counts and Was fixated keep their values, defaults, labels, starters and saved form (the parity snapshot). TTFF gains the switch "From when the AOI is visible" (off; chip "from AOI visible" when on; no extremes across AOIs when on). New metric Visible time (duration, not a starter, not windowed).
   - Unions per unit; single labels for overlap-free sets.
   - Join with **Keep them as AOIs too** (**built** 2026-12-05; the gate above covers it): one task, one switch (off: today's Join, the names become one AOI; on: the new AOI counts the union and the parts stay AOIs). The AOI page lists its parts either way, each with Make it its own. The remap gives a kept part's items two slots; the catalog entry stores its kept parts by name; renames and deletes follow through the registry of AOI-name holders. Partition plots refuse a set holding an AOI and one of its kept parts.
   - Files: `src/lib/metrics/core/` (aoiSlots, dsl, params, validation, runtime, scanner), `src/lib/metrics/filters.ts`, `definitions/ttf/`, `definitions/duration/visibleTime.ts`, `plots/shared/refusalPlaceholder.ts` and the gate's consumers.
   - Tests: `visibleMeasures.test.ts` (the switch on a still picture, a fixation in progress when the AOI appears, an AOI hidden 0 to 12 s, an outline first keyed at 12 s, a file AOI and a mixed AOI on video refused, Visible time without fixations); still open from the first list: a moving-AOI fixation cut by a time window, missing units leave both numerator and denominator, reordering AOIs changes no value, pooling two rule identities is refused.
   - Moved to Later (items 10 to 14).
9. **Ingest and migration.** Partly built: the v6 reader and the No AOI / Outside split (`legacySegments.ts`, `workspaceV6Open.test.ts`). The rest waits for gate 7 (the real Pro Lab export).
   - Tobii: hit, miss, activity and presence spans; declared AOIs kept at zero; headers split against media names and other bracketed headers, with ambiguous ones kept whole and listed; glasses samples.
   - Pupil Cloud: the mapped flag, coordinates and unit; `gaze.csv` samples; world timestamps; one clock; `aoi_fixations.csv` as a given source.
   - Varjo: object spans; unlabelled valid gaze counts as No AOI.
   - BeGaze, EyeLink, CSV, OGAMA and Gazepoint move onto recordings and given spans.
   - `aoiVisibilityServices.ts`: fix the throw at the last key; read names with `textContent`.
   - `segmentWriter.ts`: Uint32 counts and reused scratch.
   - The name map is applied first on every import.
   - The v6 migration and its report, shown in the import report:
     - cosmetic changes apart from count changes;
     - the No AOI and Outside split;
     - unknown exposure;
     - recordings that gain from re-import.
   - Tests:
     - a matrix of every accepted cell state and header form per format;
     - v6 workspaces from main open with identical AOI metrics, except for the reported changes.
   - Gate: the real Pro Lab export.
10. **AOI library screens.** **Mostly built** by 3a and 3b (audit 2026-12-05):
   - Built: one AOI list across stimuli (All stimuli); copy an outline to other stimuli; the no-outline mark as "Not counted on" with Show (the round-7 "Outlined on 3 of 29" in 3b's form); Counted by as radios with the `ruleMeaning` sentences, the consequence of the other rule previewed from the planner, a pick applying at once with header Undo; Delete with a named Undo; a taken name offering Join, which opens the Join task; drawing refused without a picture or gaze X and Y, with one band; the buckets No AOI, Outside the picture and No gaze; none of the never-shown words found in the UI text.
   - Superseded by 3b: type to filter (no search); shares (rows show "14 of 15 people"); a toast with gained and lost (no toast for in-place edits; the consequence shows before the pick); dashed now means only a focus outline that does not count.
   - Not built: "Count the assigned fixations" (codes are not stored in 1.12.0, decision 8). Rings on fixations where the outline and the file's hits disagree moved to Later (owner, 2026-12-05).
   - Names match exactly (owner, 2026-12-05): case kept and inner spaces kept, as 1.11 matched them; case-only twins show on the AOI page as "Also written as", with Join. The code had ignored case since `382446fe`.
   - The third drawing tool is Polygon (owner, 2026-12-05): Box, Oval, Polygon.
   - The original scope:
   - One AOI list across stimuli. The round-7 no-outline mark, copy to other stimuli and type to filter move onto the catalog.
   - An outline is solid if and only if it counts; dashed when drawn while the file's hits count; rings where the two disagree.
   - "Outlined on 3 of 29 stimuli" opens the missing ones.
   - Count by outline: a preview, a toast with gained and lost and Undo, and its reverse ("Count the file's hits", "Count the assigned fixations").
   - Delete. A Join preview on a taken name. Case-only twins offered, never joined.
   - Draw is hidden without a picture. Tools: Box, Oval, Polygon.
   - Shares with Outside and Not mapped.
   - Words never shown: medium, placement, source, given, candidate, track, family, catalog, presence, exposure, id.
10b. **The part table (decision 10).** Owner, 2026-12-05: adopt and build now, as one piece. Judged on the end shape only. **Built** 2026-12-05 (not committed): shared core `data/parts/table.ts`, AOI layer `data/aois/{table,tracks,aoiFile}.ts`, `references.ts` gone; tests `partTable.test.ts`, `aoiPartTable.test.ts`, `aoiOutlineHits.test.ts` (a drawn join moves out again with its outlines); `aoiParity` unchanged; source about +900 lines net. Behaviour changes: names match after NFC and trim only (inner spaces kept, as the Principles say); Outside judged in medium pixels through the picture region, only with a picture; a joined AOI's plot highlights are dropped, not moved; a removed AOI or drawn part keeps its id as a tombstone, so making it again under the same name (or Redo) gets the same id; Join carries a joined category's kept AOIs to the target; stimulus merges no longer touch AOIs (exceptions on a member stimulus do not follow its recordings; 10c removes merge folding); Analysis replay leaves an AOI with no rows in place; groups keep their id in the file (plot settings point at it).
   - Data: typed AOI and part columns, exceptions, the track table, label-to-part per import; `part.put` and `track.put` intents with patch inverses; the remap from parts; blocks keyed by part id.
   - File: `aois.json` `catalog`, `file`, `drawn`, `except`, `groups` by position; `aois/tracks/outlines.bin`; import records with `labels` and declared pairs. v7 is unreleased: v7 itself changes, no bump. v6 files convert in the one existing reader pass.
   - Goes: `aois.data` rows, `aois.outlines` object graphs, the rename-everywhere rewriting (`references.ts` rows, outlines, groups), `aoi.labels`, the join overload of `aoi.rename`, whole-copy plan inverses, the per-cell `partTrack`, the evidence label rewrite on combine.
   - UI: the AOI page's "Made from" tree lists every part (file name or drawn name) and each opens Move; No AOI lists file parts pointing at none.
   - Tests: preview equals result for every intent; undo restores ids exactly; a join of drawn AOIs moves out again with its outlines; save and open round-trip; merge by name; `aoiParity` unchanged.

10c. **Every named library on the part model (decision 11).** After 10b lands, on the shared core 10b builds (`src/lib/data/parts/`, kept free of AOI specifics). **Built** 2026-12-05 (not committed): `data/parts/library.ts` (item.put and part.put patches for join, own, rename, colour, order; lead ids; the library file form), `data/libraries.ts`, `engine/eventView.ts`, `library/partLibraryData.ts` (one class family for the four libraries), `ingest/workspace/librariesFromV6.ts` (the one reader of the row form); the core gains only the item to parts CSR (`PartTable.members`). Gone: the `[originalName, displayedName, colour]` rows, `data/merge/` (fold, unfold, merge log, `eventContributions`, `channelDictRemap`), `groupByDisplayedName`, the entity and category updaters, `mergeAxisLibraryData.ts`, `colouredLibraryData.ts`, and the commands `updateEntities`, `updateCategories`, `updateEventChannels`, `updateEventData`, `importEventData`, `mergeEntities`, `unmergeEntities`, `reconcileMerges`, all replaced by `library.put` (patch plus, for channels, occurrence edits; its reverse is the inverse patch). Tests `partRows.test.ts`, `partLibrary.test.ts`, `libraryFiles.test.ts`; `aoiParity` unchanged; source about 1800 lines net smaller. Behaviour changes: participants, stimuli and eye-movement types keep lead ids (an item's id is its lowest row), so plots, selections and media hold rows and a row reads its item; a joined stimulus shows the picture, outlines and exceptions of its lowest row, the others' are kept and come back with Make it its own, and a plot on a row that stops being its item's id moves to the item in the same undo step; selections are no longer rewritten by a join (a selection holds an item when it holds any of its rows); event channels are study-wide, so the Events list is one list, its stimulus picker only chooses where the counts and the per-participant view are read, and an analysis `rename events ... in` is refused; combining workspaces joins items of the same name (it used to number them) and refuses one participant with two recordings of one stimulus; a v6 channel shown under different names on different stimuli takes its first name everywhere (reported), a v6 type shown as Fixation becomes Fixation (2); renaming one file name of a joined item in the analysis takes it out; the import report lists Joined instead of Merges; event names from an added event file match after NFC and trim.
   - Data: participants, stimuli, event channels, eye-movement types as item and part tables; `[originalName, displayedName, colour]` rows and the display-name matching in `namedItems.ts` go; `NamedItem` and `NamedPart` read the tables.
   - Participants and stimuli: read-time gather through an item to rows index; `mergeStimuli.ts` fold and unfold, `eventContributions`, `aoiDictRemap`, `channelDictRemap` and the merge log go; plots and metrics read items through the index.
   - Commands: the kit's join, own and rename become `part.put` and `item.put` with patch inverses, one undo step each, as for AOIs.
   - File: items by position, parts as [item index, "original name"]; v7 changes in place (unreleased), v6 converts in the existing reader pass.
   - Tests: preview equals result, undo exact, save and open round-trip, merge by name, and `aoiParity` plus the per-format parity of slice 13 unchanged.

10d. **One highlight reference.** Decided 2026-12-08 (owner): every plot highlight is one packed integer, participants included, "so there is full consistency and less code to understand". **Built** 2026-12-08 (not committed). Before, the same entity had three string forms (Scarf `a12`, `aN`, `ac2`, `e1`; AOI Timeline, Transition Matrix and AOI Comparison `12`, `-1`, `-2`; the shared link entity `aoi:12`), translated by `prefixedHighlights` share and local, with a prefix-collision rule because `a` prefixes `ac`.
   - `data/highlightRef.ts` (data layer: it is a persisted form, and the migration reads it): `HighlightRef` (branded number) `= (id << 3) | kind`, kinds AOI layer (AOI slot, No AOI -1, Outside -2), category, event, stimulus, participant. `isKind`, `idOf`, `isStimulusScoped` (AOI layer and event). `NonAoiEntry.id` is the number -1 or -2.
   - Every `highlights` setting is `HighlightRef[]`: Scarf, AOI Timeline, Transition Matrix, the four comparisons, and Scanpath Similarity, whose `highlightedParticipants` became `highlights` with participant refs.
   - A definition declares the kinds it shows (`highlights: ['aoi', 'category', 'event']`), replacing `PlotHighlightSpec`. `plots/shared/highlightLink.ts` carries a click's ref to every selected plot that shows the kind, on the same stimulus item for a per-stimulus kind; Stimulus Comparison and Scanpath Similarity now link too. The kit action is `toggleHighlight(ref)`; the generic `toggle(key, value)` and `toggleInArray` are gone. `reconcileHighlights` rewrites a moved AOI's id and drops refs the plot can no longer show; `aoiLayerHighlights` is the one list of valid AOI-layer refs.
   - Scarf: the identifier maps (`getScarfIdentifierSystem`, `createStyleArrays`) are gone; style arrays and the highlight mask are built by style index from the style items. `listed` stays a set of refs, because the legend sync unions it across plots.
   - Deleted: `SCARF_IDENTIFIERS`, `isAoiLayerHighlight`, `isStimulusScopedHighlight`, `prefixedHighlights`, `PlotHighlightSpec`, `LinkedHighlight`, `slotOfEntity`.
   - Migration: `migrateHighlightRefs`, version-independent, after `migrateAoiCatalog`: string highlights convert by their plot type's old scheme, unknown ones are dropped, numbers stay, `highlightedParticipants` moves into `highlights`. No schema bump.
   - Tests: `highlightRef.test.ts` (encoding, declared kinds, linking, the Scarf mask, every old saved form); the kit, registry, sync, catalog and matrix tests on refs. Full suite passes.
   - Size: source about 108 lines of code smaller net (migration and the new module included); measured on a copy of the logic (Node 22), highlight paths 1.7 to 3.9 times faster, Scarf styling structures about 20% smaller, saved highlights about half the bytes.

11. **Video screens**, after the prototype test.
   - Attaching videos:
     - folder drop, matched by path with duration checks;
     - the review table always opens, mismatches first;
     - relink by fingerprint;
     - "Anna's video not found", while plots still compute.
   - Frame stepping with WebCodecs: one decoder, frames cached in 256 MB.
   - Hand keyframes and visibility, can't-tell and reviewed spans.
   - The timeline under the video for the opened AOI.
   - The per-participant list of mini-timelines, unreviewed first.
   - Assign fixations: a button per AOI, plus None and Can't tell, with random access.
   - Where WebCodecs is missing, editing is hidden and playback is kept.
12. User docs (`src/routes/docs`), changelog.
13. **Parity, last.** Decided 2026-12-05 (owner): before release, after every other slice, a test shows that no number changed unasked. A silent change in dwell or fixation counts is the worst bug this release can ship.
   - Extend `tests/aoiParity.test.ts` to every format in `src/lib/data/ingest/formats/registry.ts`: Tobii screen and glasses, BeGaze, OGAMA, Gazepoint, CSV (plain, segmented by duration, segmented from-to, with events), Varjo, Pupil Cloud, and v6 workspace files (json and zip). One realistic fixture per format, from the parser tests or a real export (the gate 7 Pro Lab export included).
   - Expected values come from main: run the test on main (1.11.x) in a worktree with `PARITY_WRITE=1`, commit the snapshot, compare on the branch. Never write the snapshot from the branch.
   - Every metric, per (stimulus, participant), per AOI name, plus No AOI and any fixation.
   - Only listed differences pass, each checked rather than skipped: No AOI splitting into No AOI and Outside (decision 4); Float32 ms to Float64 µs rounding; and each count change the v6 migration report names (slice 9), such as declared AOIs kept at zero or Varjo label runs no longer read as fixations. Anything else fails.
   - The plots' numbers come from the same metrics, so no plot-level parity test.

**Defects fixed along the way.** Eleven are released on main.
- Slices 5 and 9:
  - unfixated AOIs dropped;
  - " - " headers cut;
  - only "1" cells read;
  - three colour writers;
  - the Pupil mapped flag and clock reset;
  - Varjo label runs stored as fixations;
  - the visibility import's throw at the last key, and its `innerHTML` names;
  - Uint8 AOI counts;
  - the Float32 AOI pointer.
- Slices 6, 7 and 10:
  - hit source per part;
  - shared edges counted twice;
  - merge losing outlines;
  - Draw without a picture;
  - rename missing metric picks.
- Slice 7: undo capped at 50.

**Fixtures needed:**
- the real Pro Lab export from gate 7;
- a Pupil Cloud Reference Image Mapper export with unmapped fixations and `gaze.csv`;
- a Glasses 3 export with a scene video;
- a Varjo log with no-object time.

## SMI BeGaze experiment folder

Owner, 2026-12-09: SMI studies load from the BeGaze experiment folder itself, scientifically as correct as possible, not a copy of BeGaze's own numbers. Xvid screen recordings play as they are, through one frame source (variant A), in this release. Evidence: two real projects decoded and checked against BeGaze exports (memory note `project_begaze_database_format`); decoder spike below.

### What the folder holds

- `experiment.sql`, a SQLite index: experiment, subjects, runs (one `.idf` each), trials (raw start µs, events file, samples file, stimulus), stimuli (name, kind, file, size, linked AOI list), and extra rows keyed by type.
- Extensionless files named by GUID: stimulus images (JPG/PNG; text stimuli already rendered at screen size), videos (Xvid in Matroska), webcam videos and audio, .NET-serialized lists (AOIs, frame time tables), event and sample streams.
- Eye events per trial: typed records (message, blink, fixation, saccade), start and duration in µs, channel 1 left and 2 right, fixation x and y as doubles. Checked: 424,251 and 288,110 events equal to BeGaze exports, none different.
- AOI lists (MS-NRBF `List<DynamicAOI>`): name, group, kind (rectangle, polygon, ellipse), points, enabled, keyframes (µs on the video, visible, points, angle). Hidden before the first key, linear between keys.
- Screen recordings: one per participant and Experiment Center stimulus; the shared stimulus is the GUID that `StimuliiExtra` type 2 and the run's `StimuliInfo` carry. Frame table (`TimeLookupInfo`): frame number and its time on the video.
- Custom trials: their own run, events in segment time; `CSegmentationInfo` names the source run, trial and the segment on the source (µs).

### Model

- Participants: subject names (P01). Participant properties are not read: GazePlotter has no participant attributes, and the folder holds personal data (names, age, eyesight) that must not travel into a workspace.
- Stimuli: picture and text stimuli by name; one stimulus per Experiment Center screen-recording stimulus ("Screen recording 1" to "11" in experiment order, renamed in the Stimuli Library), each participant's recording its own video. Custom trials: one stimulus per custom-trial name, each participant's own video being the same recording, its **starts at** set so the segment begins at 0.
- Eyes: the existing BeGaze question (left or right), same note in Metadata; the other eye is not stored.
- Time: trial-relative µs from the events file. A screen recording's **starts at** is its first frame's time from the frame table (about 42 ms); the folder carries no other eye-to-video sync, and the docs say so. Users can still move it.
- AOIs: every enabled AOI list becomes outlines through the same path as BeGaze AOI XML (`outlineOf` in `aoiFiles.ts`, exported once, used by both), on the stimulus or the participant's own video. Reading AOIs (paragraph, sentence, word) keep their group as a selection; disabled ones (characters) are left out.
- Hits: GazePlotter's own rule (a fixation counts when its point is inside the outline in any frame it lasts). BeGaze's labels are not imported; the docs state that BeGaze's rule differs (it agrees on 99.7 % of 72,423 fixations in the test project).
- Messages: mouse clicks become an event channel, as from the BeGaze export. Keyboard text is not read.
- Webcam video and audio are never read.

### Pieces

1. **Folder input.** Drop of a folder (`DataTransferItem` entries) and a folder picker; files carry their relative path into ingest; CLI accepts a folder path. A folder whose root holds a SQLite `experiment.sql` with BeGaze's tables is claimed whole by the BeGaze folder format; other folders fall back to their files.
2. **Readers**, pure TS, browser and Node, under `src/lib/data/ingest/formats/begazeFolder/`: a read-only SQLite reader (pages, records, overflow; no dependency), an MS-NRBF reader, the event stream reader, AOI list and frame table readers. Unknown assembly versions, record types or schema refuse with a message naming them; nothing is guessed.
3. **Format and its screens.** Built 2026-12-09 on the readers (`study.ts`, `events.ts`, `aois.ts`, `frames.ts`, `segments.ts`); all 288,110 export events equal.
   - The `archive` kind takes files by reference: `{ path, file: Blob }` (path relative to the dropped folder), never whole buffers; Pupil Cloud reads its zips from the Blob. A folder whose root holds BeGaze's `experiment.sql` is one archive group, claimed whole; the format reads ranges of the files it needs and never opens the others.
   - Segments and events go into the sink as for every format. What a screen shows comes back beside the dataset: `screens`, each a target by names (stimulus, participant or null) with a picture or video `Blob` and its read (size, frame table times) and/or an `AoiFileRead` built by `outlineOf`. The main thread resolves the names after applying the dataset and plans them with `planMediaChanges` in the same undo step as the import: the path a dropped picture, video or AOI file takes, with the target known instead of matched by name.
   - Video timing from the frame table (authoritative: the stored frame count differs from it in 113 of 275 videos, by -1 to +7); starts at = first frame time. Saccades carry no positions (the order of their 11 doubles is unproven). Ellipse AOIs and tracked keyframes refuse (none in either project; the type number is unknown).
4. **Frame source**, one for every video, replacing the `<video>` paths: `VideoPlayer` (Prepare stage), `MediaElementCache` and `PlaybackClock.bindVideo`/`syncVideo`/`parkVideo` (plots), `stills`, and the `mediaUpload` probes.
   - Probe: demux headers only (Matroska/WebM, AVI, MP4/MOV; own readers over ranged reads, no dependency) into a track and a frame table (time µs, offset, size, key, repeat). Duration, size and frame times come from the table, so `frameSource` is always `'file'` and the frame grid is the real one (variable frame rate included).
   - Decode in one media worker: WebCodecs `VideoDecoder` when `isConfigSupported` accepts the track, else the wasm MPEG-4 Part 2 decoder, else the file is refused naming its codec. Frames come back as `ImageBitmap`, cached per source within a byte budget (256 MB, slice 11), decoded ahead while playing.
   - API: `open(blob) -> source {frames, width, height}`, `frameAt(us) -> Promise<ImageBitmap>` (the frame shown at `us`), `peek(us) -> ImageBitmap | null` for drawing, `ahead(us, rate)`, `close()`. Clocks always lead (wall clock); the video never does, so the seek-coalescing, held-canvas and video-leads code in `VideoPlayer` and `PlaybackClock` goes.
   - `NOT_PLAYED` and "Convert it to MP4 first" go for every codec the source decodes.
5. **Decoder build**: libavcodec with only the `mpeg4` decoder (since joined by `tscc` and `tscc2`: scripts/soft-decoder), Emscripten, SIMD; source pinned (FFmpeg tag), a build script in the repo, the `.wasm` committed with its LGPL notice. Spike 2026-12-09 on a real recording: 754 kB (237 kB gzip), 1,166 of 1,166 frames, frame times equal to BeGaze's frame table, 465 fps at 1920 x 1200 on one thread (19 times real time).
6. **Tests**: readers against the pseudonymized UrbanPlanner copy reduced to a small synthetic fixture (no real participant data in the repo); event and AOI parity against the exports in a local-only test; the frame source on a short Xvid clip made for the test.
7. **Docs**: SMI page leads with the folder (where BeGaze keeps it), then the export as before.

### Owner decisions, 2026-12-09

1. Videos are packed into the `.gazeplotter` file, as today; this replaces decision 5 of 2026-12-04 (link by fingerprint). The test project packs 9.7 GB (274 recordings; the folder is 13 GB with webcam and audio, never read), and the browser alone must save and open it. Measured 2026-12-09 (production build): Chromium writes it in 32.5 s, a second save in 0.4 s; reopen under 1 s in Chromium and Firefox; main-thread heap under 230 MB:
   - The zip already streams (`writeBlobZip`: parts are `File` references, stored entries are slices; `download.ts` writes through the File System Access API in Chromium, a blob download elsewhere). Nothing is held whole in memory.
   - CRC-32 is computed once per `Blob`, never again on a later save: slicing-by-8 (953 MB/s, 14 s for 13 GB, was 48 s), remembered by Blob, and an entry read from a workspace brings its CRC from the central directory (done 2026-12-09, `blobZip.ts`).
   - Test: save and reopen a multi-GB workspace in Chromium, Firefox and WebKit (Playwright), checking memory stays flat.
2. The frame source serves every video; all `<video>` paths go.

## Tobii Pro Lab project, samples and I-VT

Decoded 2026-12-09 on the project the demo comes from (memory note `project_tobii_prolab_format`): raw gaze samples, stimulus intervals, AOIs with keyframes and recording metadata are readable, and the layout matches the demo's fixations in all 52 cells. Pro Lab stores no fixations (only a cache of its I-VT run), so reading the project needs GazePlotter's own classifier.

### Model

- **Samples** are evidence (`SampleRecord`, written by no importer until now): per recording, time µs, the gaze point in stimulus pixels, and what the velocity needs in degrees. Tobii gives the gaze origin and the gaze point in mm per sample, so the visual angle is exact per sample, with no study-wide viewing distance (it varies within participants: Later item 7). Eye selection is the recording's (Pro Lab setting) or asked, as for BeGaze. Judge by bytes: 56 bytes a sample with both eyes, 242 MB an hour at 1200 Hz, held as a Blob and read a recording at a time.
- **I-VT** is a derivation from samples with stored parameters, re-run when they change, like interval channels (`project_interval_recipe`); a vendor's own fixations import verbatim and stay. Algorithm: Olsen (2012), *The Tobii I-VT Fixation Filter*: gap fill-in (75 ms), eye selection, noise reduction (optional moving median), velocity over a 20 ms window, threshold 30 deg/s, merge adjacent (75 ms, 0.5 deg), discard short (60 ms). Defaults are Pro Lab's and read from the project when it stores them. Fixation position = mean of its samples. The methods text states the parameters.
- **Where fixations come from** is said per recording (vendor's, GazePlotter I-VT with these parameters) in Metadata and exports.
- **Pro Lab project**: participants, stimuli (images, videos, screen recordings with own videos), stimulus intervals from presentation records, AOIs with keyframes, samples; I-VT run on import with the project's settings. Keyboard text never read. Unknown database versions refuse with a message that names the version and points to the export.
- **Video** (done): the TSCC codec (TechSmith screen capture, Pro Lab's and Tobii Studio's AVI screen recordings) and TSC2 decode in the software decoder (`softdec.wasm`, FFmpeg `tscc` and `tscc2` with zlib 1.3.1, LGPL and zlib license; scripts/soft-decoder). All 7 CDEtest AVIs (16-bit tscc) decode with rising frame times; random access matches playing through.

### Pieces

1. Pro Lab readers and format (SQLite through `begazeFolder/sqlite.ts`, moved to a shared place; `.rec`/`.exp`/media XML; `.data`/`.index` sensors; AOI KeyFrameData XML), screens through the same path as BeGaze.
2. Samples in the sink and the workspace (writer for `SampleRecord`, joins, combine).
3. I-VT module, pure and typed-array, in the engine; the Eye movements library shows the parameters and re-runs it.
4. Validation: fixation by fixation against Pro Lab's cached I-VT output on the demo project, and against the demo's export.
5. Open: stimulus time zero (the export's stimulus start is 24 to 40 ms after the presentation record for images, 87 to 111 ms for video); settled with a TSV export of the demo project (Recording timestamp, Presented Stimulus name, Event, Eye movement type and index, Validity).
6. TSCC in the decoder build.
9. **I2MC, in 2.0.0** (owner, 2026-12-09; built 2026-12-10): the second classifier beside I-VT, for noisy data with lost samples, as with infants. Hessels, Niehorster, Kemner and Hooge (2017), *Noise-robust fixation detection in eye movement data: Identification by two-means clustering (I2MC)*, Behavior Research Methods 49(5), 1802-1823. Steffen interpolation of short gaps, two-means clustering in moving 200 ms windows at several down-sampling factors, weights, cut at mean + 2 SD, fixation edges, merge and minimum duration; distances in millimetres and angles at each fixation's eye position, never a study-wide viewing distance; a recording without visual angle keeps its file's eye movements. Shipped after I2MC_Python 2.2.8 (MIT): 99.44 % of samples the same class on the demo project (kappa median 0.981, pooled 0.978), 94.8 % of fixations within one sample. **Rate rule** (owner 2026-12-10, no rate floor): the authors' values resolve per recording rate as their README suggests (above 120 Hz the defaults; 120 Hz down-sampling 2, 3, 5 and order 7; below, no filter, down-sampling 2, 3, step 0; `I2MC_AUTHORS_SPLIT_HZ`); a recording is refused only where the reference would fail mechanically (filter longer than the window, a factor not dividing the rate, a window too short at the largest factor), with the fix *Use the authors' values for {rate} Hz*. Down-sampled agreement with itself at 300 Hz (kappa 0.90, 0.86, 0.81 at 150, 120, 60 Hz; fixation counts within 3 %) is evidence, not a gate: the relative criterion (kappa no lower than I-VT's) was dropped since it failed the authors' own 150 Hz values. Below 60 Hz not tested. Docs: docs/workspace/classification.md, docs/advanced/validation.md sections 4 and 5.
10. **Classification UI, in 2.0.0** (owner, 2026-12-09; built 2026-12-10 as approved 2026-12-10): one setting per study, `Classifier | null` (the files, or I-VT or I2MC with values), in Prepare, Eye movements, the Classification row and page: the files, each preset and custom values in one list, applied at once with Undo; **Change values…** opens the method's values as a dependency tree. A recording reads GazePlotter's eye movements when the method classified it, else its file's; the page says which recordings, why (the capability lacking, or the rate refusal with its fix) and what would change it. **Compare with** in the page's table, per recording and overall (fixations, mean duration, time in fixations, outliers bold), and the trace of a recording with both sides; kappa only in `inspect --classification`. The methods paragraph (`CLASSIFIERS[m].methods`) on the page, in `inspect` and in the metric codebook; a per-recording `Classified_By` (metrics) and `classifiedby` (segments) column from one word function (`recordingClassifiedBy`); mixed sources always shown. CLI: the `classification` operation, the inspect `classification` block, `--classification`.
8. **BeGaze samples, in 2.0.0** (owner, 2026-12-09): the Samples files decode (local spike, scripts kept in the git-excluded `.claude/scratch/begaze-samples/`, decoder `smp.py`); they join 2.0 once checked sample for sample against a BeGaze raw data export. **2026-12-10:** the owner provides a Raw Data Export of UrbanPlanner (2 to 3 participants, both eyes, all sample columns); check every sample (time, per-eye gaze, pupil, eye position, validity) against the decoded files, then build the reader into the BeGaze folder format with the geometry I-VT needs, or record why it cannot.

7. Docs: Tobii page leads with the project folder; an I-VT page with the parameters and the methods text.

## Plot engine, in 2.0.0

Decided 2026-12-12 (owner): plots are drawn by one retained-scene engine, and it ships in 2.0.0. Three needs meet in it: zoom, resize and drag where nothing jumps (her rule: not by a tenth of a pixel, in motion or when motion stops; sharpness may give way); plots rendered without a browser (the CLI, for LLM-built dashboards and story maps); a plot as a component that can be embedded and driven. Today's drawing can do none of the three: positions are rounded and re-laid out in steps under a lens, export needs a mounted Svelte figure, text is measured through `document`, the CLI draws nothing and there is no SVG.

Proven so far by a spike (`spike/engine/`, a standalone page, synthetic data, never imported by the app): with text drawn from glyph outlines, pixels follow the continuous position within 0.05 device px in slow zoom, pan and resize; 500 tiles and a scarf of ten million segments hold 60 Hz at 6x CPU throttle with under 1 ms of script per frame and one draw call for the board. The spike is evidence, not code to move over.

### Model

- A plot is data, not drawing code. A kit turns its input into a **scene**: typed arrays of primitives (marks, fields, text runs, images) with stable ids, in one binary format read by the screen, the export, Node and a worker.
- Every position is `box origin + unit position * box size + offset * content scale`, where a box is a named rectangle of the plot. Per frame a kit only **places** its boxes: arithmetic, no allocation, no text measuring, no rounding.
- Layout is a stateless function of the decision, size and content scale (content scale stays `clamp(zoom, 0.5, 1) ** 0.26`), continuous under one decision. Same size in, same layout out, so the export equals the screen. A new decision is reached by a short morph of the boxes (Placement under zoom); otherwise only opacity changes with time.
- Nothing is snapped to the pixel grid. Edges are antialiased by exact coverage in the shader; text is drawn from Figtree's own outlines and measured from its own tables, never by the platform.
- One WebGL2 canvas draws the whole board; an export or an embedded plot is a surface with one plot. Tilings (scarf rows, matrix cells, rasters) are fields evaluated per pixel, not abutting rects. Time is stored as integers and the window origin subtracted before it becomes a float.
- Highlight, hover, playback time and colour scale are parameters of a scene, never a rebuild.
- TypeScript and WebGL2, scene building in workers, as MapLibre GL JS does it. No WebAssembly in the engine unless a measurement asks for one kernel (the soft video decoder shows the way: a built `.wasm` committed with its build script). MapLibre is the reference for what works and for what to avoid; the notes are in `design-notes/maplibre-lessons-2026-12-12.md`.
- The same scene renders to SVG (a serializer) and to PNG (a software painter with the shader's coverage formulas), in the browser and in Node. Node renders stills; a video frame is supplied as an image.

### Kit contract

`decide(input, size)` discrete choices at stepped sizes; `place(decision, size, contentScale, boxes)` every frame; `emit(input, decision, scene)` on a change of input or decision; `overlay` and `hit` in unit space. A kit may not round, measure text or allocate in `place`, nor emit abutting rects where a field exists; a test over emitted geometry enforces it.

### Placement under zoom: the best frame per size, morphed between

Decided 2026-12-13 (owner), after the zoom check (`npm run zoom`, demo board) showed the ink's centre up to 16 % of the plot area off the tile's centre (Metric Timeline, Stimulus Comparison, Eye-movement Comparison, Scarf Plot #2). A first rewrite in closed forms (smoothstep ramps, a band easing in over its own length) was built the same day and dropped by the owner: a continuous ramp always has sizes where a band is half given way and empty, so a still at such a zoom looks unfinished and off centre (a scarf at zoom 0.42 with no axis and no legend and a white band under the data).

- The purpose: a plot looks finished at every zoom, standing still. At rest everything is whole or absent, never half faded, never half reserved.
- **decide** picks the frame that stands at its stepped size (`fitFrame`, `chrome/frame.ts`): a band of names or its index ladder, and which bands give way to DATA's least size, each band whole or dropped (the legend first, then the colour bar, BOTTOM and TOP, the outermost first; LEFT with the spills for the least width; over an aspect-held DATA only the legend, and the colour bar from COLORBAR_FROM times its band). The legend stands at the height of the layout `decideLegend` chooses at that width. Bands are judged with the names at their reserve, and names are judged on that frame, which is the length the kit's `decideNames` reads (`frameBoxes`), so the two never disagree.
- **place** puts that frame at the exact size by + - * / min max, and centres the group (DATA and its bands): DATA stands off the centre by half the difference of what stands on either side. Continuous under one decision; no ramps, no iteration.
- **The surface morphs** between decisions (`board/surface.ts`): when the stepped size changes it places the old decision once more at the new size, and the difference to the new one decays over `MORPH_MS` (180 ms, (1 - t)^2). Measured at one size, the morph never holds back a zoom; restarted mid-way it starts from where it stood; reduced motion, a new input or a plot coming into view shows the new frame at once. Time now changes opacities and the morph, nothing else.
- Kit rules: `place-continuous` judges a step only under one decision (a new decision may move a box); no bend law, no monotone law (reversals are fine, owner 2026-12-13). `still-centred` (61 zooms from 0.25 to 1, ink centre within 4 %) is the goal per size.
- Axes: a horizontal axis judges its labels where they stand, an end label moved in over the data included, and `axisLeast` gives the least data length at which an axis reads (a kit's `minDataWidth` or `minDataHeight`). Over an aspect-held DATA the axis bands stand or go together. A value axis's rule, first label and joins fade with their band (`FADE.AXIS_BOTTOM`, `AXIS_LEFT`), so nothing of a dropped axis stays.
- Done 2026-12-13: frame, surface, rules; fixation heatmap and scanpath meet every rule. 2026-12-14: recurrence plot meets every rule. 2026-12-18: every matrix meets every rule; the SPLOM is the correlation heatmap with scatters below the diagonal (colour bar, values by the heatmap's rule), the title-only key is gone. Also 2026-12-18: an axis title is a band of the frame, whole, without its qualifiers or absent with its line (fitFrame), and so is the colour bar's title line; LEFT holds the labels its decided axis shows (labelsReserve), not every level's; no band takes DATA's last pixel (LEAST_DATA); the legend gives up whole rows before DATA its least height, and goes only where not one row is left (so it never comes and goes as a plot grows), and a row count that would show only the count of the rest is no legend height; the scangraph's force layout is centred on its area. Row names beside a free DATA (AOI and Metric Timeline heatmaps, scarf, horizontal beeswarm) stand at their longest cut whose band is not squeezed (freeRows, SIDE_SHARE as over a matrix), whole wherever that fits, so no name runs off the plot and a narrower plot only shortens them; without names their title stands alone (AOI, Participant); both heatmaps share their least row height (HEAT_ROW_LEAST) and so keep their key alike. Beside a free DATA an axis title stands only where its line leaves DATA TITLE_KEEP (85 %) of its side, and its room is read beside the row names at their reserve, so a shrinking plot only gives bands up: names first, then the title, which never comes back as the names go. Over an aspect-held DATA (recurrence) the titles stand together on the axis bands, or the axes stand without them, never bare because a title came; the matrix sweep: matrices unchanged, recurrence 29 to 53 jumps (axes, then both titles a step later, where the old reserve held an empty title line), largest jump 0.325 to 0.18, no reversals. Every kit meets every rule but these, checked without still-centred because their ink is the data's or the card's, not the layout's: a synced ridgeline (the group's headroom), the scanpath's thin extent held at 3:1, beeswarm's lying proportional bars where the value axis gives way, the tile with a failure sheet. The legend's whole rows are fitted before bestFrame too, so a legend beside names over a fixed aspect is never clipped. The scarf's rows shrink in one order, each step a form that meets the next (sceneRows: lane gaps go whole, the pads give way with the bar held at COMPACT_MODE_THRESHOLD and the lanes at their floor, then the bar), drawn once instead of two cross-faded layouts, for any number of lanes; dividers sit in the row gap and go only where plain bars touch. Open: the zoom check's margin goals for portrait pictures in landscape tiles; the motion check against the morph.

### Gates before the app is touched

The spike's second round must show: positions unchanged from the frame of the last input; zero reversals in the slow zoom; a scanpath over video in sync (frame and trail picked together from the app's own `VideoFrame` source) at 60 Hz; the page running in Safari and Firefox; text the owner accepts on her screen (plain outline coverage is the only method that held the 0.1 px rule; darkening and distance fields wobble). Also to measure: scene build for ten million segments and one PNG in Node in TypeScript, GPU time, Chrome with acceleration off.

Second round, 2026-12-12 (tables in `spike/engine/measure/out/`): with stateless placement nothing moves after the last input (0.0000 px) and the slow zoom has zero reversals, deviation at most 0.032 px; a scanpath over video is exact with `VideoFrame` objects (0.00 ms) and within 0.33 ms with a `<video>` element, 12 videos playing hold 60 Hz; Firefox and WebKit render everything. Against the best Canvas 2D drawing of the same scene: canvas marks are as exact (0.005 to 0.016 px) and ordinary boards hold 60 Hz unthrottled, but canvas text cannot meet the rule (upright `fillText` snaps its baseline to whole pixels, 150 to 300 reversals in a slow zoom; glyph paths 0.75 px off), 50 tiles miss frames at 6x CPU, and ten million segments run at 30 Hz with stalls. So WebGL2 draws the screen, for text first and headroom second. Closing round (on battery, 60 Hz): a dragged tile's own edges follow within 0.004 px (the earlier 0.19 px was a neighbour's shadow crossing the measured title); Firefox uploads `VideoFrame`s at 30 a second in sync (the slow figure was the measurement's own readback), and its `requestVideoFrameCallback` is unreliable, so the element source is not used; after a simulated context loss positions are identical and recovery takes 22 to 76 ms; tables for ten million segments build in about 50 ms in a worker; on Chrome's software GL the page runs at 33 to 100 ms a frame. **Tile headers go on the canvas**: HTML headers glued to tiles were up to 0.58 px off during zoom in Chrome and moved in whole pixels and a frame late in Firefox. Not measured: WebKit at 60 Hz (the machine was in Low Power Mode), raw-buffer `VideoFrame`s (I420, I444, BGRX) from the soft decoder, a real GPU crash.

Chosen from the measurements, 2026-12-12 (owner left the choice to the tests; she tried the page and said it feels good):

- Screen: WebGL2, presenting on the main thread (a worker made nothing cheaper).
- Text: plain outline coverage, no darkening, no distance field, never platform `fillText`.
- Layout: stateless and monotone in `place`; time moves opacity only (120 ms).
- Ticks: a nested ladder (each finer level contains the coarser), every level emitted once with its own fade.
- Matrix: header depth fixed at the steepest name's depth; names turn continuously.
- Scarf: cumulative dwell per AOI in tables, so dwell shares are exact at any density; mixed colours give way to stacked shares between about 1.5 and 5 segments per pixel.
- Video: the app's own `VideoFrame` source, frame and trail time picked together; downscaled with a box filter over the pixel footprint (least shimmer on 1x; its cost against mipmaps still to confirm).
- Render scale under load: 0.5 only if ever needed (0.75 shifted ink by 0.15 px); not planned.
- Embedded plots on one page share one canvas (browsers cap WebGL contexts per page).

### Slices

0. **Checks.** `npm run motion` gains the rule per tracked edge (deviation from the continuous position under 0.1 device px, zero reversals, nothing after the last input) and loses the 1:1 bitmap test; a headless render test (Node PNG and SVG per plot type against goldens).
1. **Text.** Font tables for Figtree 400 and 600 built by a script; every measuring call in plots moves to them; `src/lib/shared/textMeasure.ts`'s canvas path goes. Layout then runs in Node.
2. **Engine, all kits, one board surface.** `src/lib/render/` (scene, surface, clock, WebGL2 backend, painter, SVG, hit); the nine kits behind the fourteen plots move to `decide`, `place`, `emit`, each tuned on its own (the scarf draws dwell shares in legend colours where several AOIs fall in one pixel, exact segments when zoomed in; matrix names turn continuously). Export and a CLI `plot` command use the same scene. Deleted: `usePlot.svelte.ts`, `plotStages.svelte.ts`, `renderScale.svelte.ts`, `plotShownSize`, the sizing, snapping, scheduler and raster-cache helpers of `canvasUtils.ts`, `registerCanvasExportSource`, `FigureRenderHost.svelte`, the draw halves of `plotArea.ts`, `legendRendering.ts`, `legendGradient.ts`, `matrixRenderer.ts`, the scarf renderer, the `.exact` and `--render-scale` CSS. Cannot be split by kit: kits lose `draw` together. Deletion done (2026-12-13): the old kits, their canvas renderers, layouts and helpers, the canvas plot components (`PlotCanvas`, `PlaybackFigure`, `PlotViewFigure`, `PlaybackBar`, `BasePlot`, `PlotPlaceholder`), `displayPixelRatio`, the tile edge and their tests are gone; `memoByRef` lives in `plots/shared/memoByRef.ts`.
3. **Embedding API** on the same surface (create, set input, highlight, time, theme, hit, export), used by the board itself.
4. **Docs**: export formats, the CLI `plot` command, what differs from 1.x pictures.

### Costs accepted

Text is a little softer than platform text at rest, most on 1x displays. Names outside Figtree's scripts need fallback font data (Greek, Cyrillic, CJK) and a shaper for Arabic, Indic and Thai; until then those runs are drawn unshaped and the product says so. Without WebGL2 the browser's software path is slower; with none at all plots show as stills from the painter.

## 2.1.0: Placing pictures on the screen

Decided 2026-12-06 (owner), after a board: an eye-tracking methodologist, a UX designer, and a survey of other software. Problem: a picture smaller than the screen sits at 0,0 until someone works out its place by hand. The demo's Yarbus.jpg is 1126 by 1080, shown centred on 1920 by 1080, so x = (1920 - 1126) / 2 = 397. One release, all four cases together.

- **The export says where the picture was:** placed exactly, with no clicks. Tobii Pro Lab exports Presented Media position and dimensions, Original Media dimensions and Recording resolution, but only when that option is ticked. EyeLink writes `DISPLAY_COORDS` and `!V IMGLOAD CENTER|TOP_LEFT|FILL`. No importer keeps any of these today, and the Gazepoint importer does not read `FPOGX`/`FPOGY` at all. Check the column names on real exports first.
- **The export gives only the screen size** (Tobii Recording resolution, EyeLink `DISPLAY_COORDS`, Gazepoint `SCREEN_SIZE`, SMI Calibration Area): the picture is centred at its own size. That is the default in PsychoPy, OpenSesame and EyeLink Experiment Builder. Open: place it at once, or only after one click (the methodologist wants the click).
- **Nothing is known:** the screen outline on the stage is labelled "Screen size unknown". A click on the label offers common sizes or a typed one. It is set once for the study, and every picture is placed.
- **Stimulus page:** the screen is drawn as a thin outline labelled with its size, and a click on the label changes it. The bar offers Centred, Fit and Top left. Hovering one draws a dashed preview with its count of fixations on the picture, and a click applies it. The lit option is derived from the placement, never stored. Dragging snaps to the screen's centre and edges, Alt drags freely, and arrow keys never snap. Actions in the Stimuli list places every picture by one rule in one undo step. The overview grid draws the screen on each tile, so a misplaced picture stands out.
- **Model:** the screen comes from each recording's import, kept as evidence. Each stimulus keeps one rectangle. A stimulus whose recordings had different screens is listed, never averaged. Attaching a first picture away from 0,0 maps existing outlines into its pixels in the same undo step (`planMediaChanges` assumes 0,0 today).
- **Rejected:**
  - Guessing the screen from gaze extents: the demo would come out as 1280 by 1024.
  - Fitting the picture to the fixations: circular, because the placement decides AOI hits.
  - Stretched, wizards, and "placed" toasts.
- **Related:** data whose origin is the screen centre with y up (PsychoPy, OpenSesame) is converted to top-left pixels on import.

## Later

In this order. Each adds code, or an optional record, kind or column under `features`, and never changes what 2.0.0 writes.

1. Assisted tracking and Auto shapes: an Apache-2.0 model (SAM 2.1 tiny or EdgeTAM), downloaded on first use, writing the proposal tier.
2. AOI files, landing as candidates: GazePlotter's own projection first, then Tobii `.aois`, BeGaze XML and EyeLink `.ias`.
3. Reading studies: word and line AOIs generated from a text layout as families, a per-word export, reading measures.
4. Samples for screen recordings.
5. Scrolled web pages: the importer for the `spans` transform.
6. Three additions together:
   - hand mapping onto a reference image;
   - presented-frame timing on shared video;
   - alignment between recordings.
7. Visual angles: recording setup (screen size, viewing distance), AOI size and hit margin in degrees, with data quality per recording. Decided 2026-12-04:
   - Viewing distance changes between and within participants without a chin rest.
   - Accuracy differs per person (glasses, calibration), so one study-wide value would misstate both.
   - Until then, shapes count as drawn, with no margin.
8. 3D object hit points in VR.
9. Rings on fixations where an AOI's outline and the file's hits disagree: a check of outlines against the vendor's hits (deferred from slice 10, owner 2026-12-05).
10. Share of fixation time while an AOI is visible: a new metric, 1.13 at the earliest; whether it divides by fixation time or clock time while visible is open.
11. Was fixated counting only participants who saw the AOI, and a detection-over-time curve (Kaplan-Meier of TTFF from when the AOI is visible).
12. Agreement between drawn outlines and a file's marks (kappa, confusion matrix, Bland-Altman) as an AOI check view in Prepare, not a metric, with the methods record; joins item 9.
13. Set shapes in plot and metric contracts beyond the per-stimulus needs (`unit`, `drawable`, `rules`), with reasons.
14. Visibility for AOIs counted from a file on video and for scene video, from vendor activity spans once slice 9 reads them: lifts the visibility refusal there.
15. Inference, about 1.14.0 (owner, 2026-12-07): mixed models over the cell, with participants and stimuli as crossed random effects. The family is picked from the metric's declared measurement class, not by the user:
    - counts: Poisson or negative binomial, with Visible time as the exposure offset;
    - Was fixated: logistic;
    - durations: gamma or log-normal;
    - TTFF: time to event, with never-fixated cells censored, not dropped.

    Needs a study design first (participant groups and conditions beyond selections), a fitting engine (browser or CLI), and honest reporting (formula, convergence). Gets its own panel before design. Goal: a beginner gets a valid model without asking anyone.

## Open

- One colour grammar (visual review): red only for primary actions, blue for selected objects and focus, ink for current or chosen states. That means `--c-on` (checkboxes, chosen radios) turns ink: the user's call.
- Info and success toasts in ink rather than blue (visual review).

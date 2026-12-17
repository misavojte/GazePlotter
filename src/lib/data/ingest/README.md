# Ingest

**A Job probes Sources, the Registry's first matching Format reads them into
the Sink, and the Result is a dataset or a workspace; event files
are claimed at detection but parse after the dataset exists, contributing
events through the same sink currency.**

That sentence is the whole architecture. Everything in this directory is one
of those nouns:

| Noun         | What it is                                                        | Where                 |
| ------------ | ----------------------------------------------------------------- | --------------------- |
| **Source**   | Named one-shot byte stream coming in (a dropped file by its path) | `kernel/source.ts`    |
| **Probe**    | The first chunk of a source, decoded — all that detection may see | `kernel/source.ts`    |
| **Format**   | Self-contained module that detects its files and reads them       | `formats/*.ts`        |
| **Registry** | The ordered list of all formats — order IS the detection contract | `formats/registry.ts` |
| **Sink**     | Typed dataset contributions out (segments and events)             | `kernel/sink.ts`      |
| **Job**      | One upload: probe → detect → read → finalize                      | `kernel/job.ts`       |
| **Result**   | `{ kind: 'dataset', screens }` or `{ kind: 'workspace' }`         | `kernel/result.ts`    |

Reading order for a newcomer: this file → `kernel/format.ts` → any small
format (`formats/csv.ts`) → `formats/registry.ts`. That is full competence
for adding a format; open `kernel/job.ts` only when changing orchestration.

## Vocabulary

The five banned words are **adapter, deserializer, reducer, pipeline,
classifier** — pre-refactor code used all five for overlapping concepts,
which made retrieval (by humans and LLMs alike) unreliable. They must not
reappear in this directory; a guard test (`tests/ingestVocabulary.test.ts`)
enforces it. The replacement for all of them: a **format** detects, and its
**RowParser** (for row-oriented text) parses.

## Adding a format

1. Create `formats/<vendor>.ts`:
   - Row-oriented text export → call `defineRowFormat` with a `detect`
     sniff, a column delimiter, and a `createRowParser` factory (a
     `RowParser` subclass in `formats/lib/rows/`). See `formats/csv.ts`
     (smallest) or `formats/tobii.ts` (prompt + variants).
   - Binary bundle or experiment folder → implement
     `ArchiveFormatDefinition`: `claim` takes the files it reads from the
     upload's `{ path, file }` list (by name, or a whole folder by its
     index file), and `read` gets them by reference, a `Blob` each, and
     reads only the ranges it needs. It may return `screens` (pictures,
     videos and AOI outlines by stimulus and participant names), which the
     main thread puts on the study in the same undo step as the import.
     See `formats/pupilCloudZip.ts` (a zip) and `formats/begazeFolder/`
     (a folder).
2. Add it to the matching list in `formats/registry.ts`, at the right
   specificity position. Done — detection, the worker, persistence, and the
   UI all derive from the registry.

If the format needs a decision before reading, describe the question as data in
`formats/questions.ts` and declare `ask: { question, when }`: the app's one
question dialog and the command line's `--prompt` render it, and nothing else
changes.

**Companion files** (a vendor exporting `data.csv` + `meta.json` that only
make sense together): write a `detect` that recognizes _both_ shapes and
sort them out inside `read` — the job hands a format every source it
claimed. Pupil already works this way (every zip detects as pupil; `read`
iterates). No grouping machinery exists or is needed in the kernel.

**Event contributions** (`sink.addEvent`): formats whose files interleave
events with gaze rows emit them inline — Tobii's Event column is the live
example (prompt-gated suffix pairing, see `lib/rows/tobiiParsingConfig.ts`).
Resolution against stimulus/participant names happens once, at
`buildFinalData`, via `mergeEvents` — contributions buffer raw names, so
emission order never matters. Future marker streams (e.g. EEG triggers)
use the same call; the sink, not the format contract, is the seam that
grows.

**Event files** (`formats/csvEvent.ts`), as opposed to event columns: the
main-thread partition (`partitionUploadFiles`) claims them by their header
before anything reaches the worker, and they are parsed after the dataset
exists, since their names resolve against dictionaries that segments
produce. The worker job never sees them.

## Invariants

1. **Registry order is semantic.** First `detect()` win decides — more
   specific sniffs must precede weaker ones (`csv-segmented-duration` before
   `csv-segmented` before `csv`; `varjo` last among vendors). Pinned by
   `tests/ingestRegistry.test.ts`.
2. **Type ids are append-only.** `parseSettings.type` values are persisted
   inside saved workspace JSON. Never rename or reuse one.
3. **No allocation per row.** Hot loops (the row scanner, RowParsers, the
   segment writer's byte dictionaries) work on `Uint8Array` subarrays and
   bound function refs; kernel indirection happens per file and per chunk
   only. Benchmark budget: ±5% vs `tests/ingestBenchmark.baseline.md`.
4. **Prompts are sequential.** The job reads sources one at a time, so at
   most one `IngestContext.prompt` is pending — prompt implementations may
   rely on it. One upload asks each question once; closing it stops the upload.
5. **One row spine.** `lib/rows/rowScan.ts` splits rows and scans columns
   in one pass for every row format, encoding (UTF-8, UTF-16LE/BE; UTF-16
   in code units) and row ending (LF, CRLF, CR), including the header rows
   (`LeadingRows`) and `RowParser.processRowBytes`. A scanner is generated
   per layout; AOI blocks skip runs of tabs by word. Pinned against a naive
   reference (`tests/helpers/referenceRowScan.ts`) in `tests/rowScan.test.ts`,
   which also requires every encoding / row ending of a file to import to
   the same dataset. A WASM SIMD kernel was measured and dropped: large
   files are bound by browser file reading either way.
6. **The worker reads files itself.** The main thread posts each `File`
   (a reference, not a copy); `blobSource` reads 8 MB slices with four reads
   in flight. Never transfer `file.stream()` instead: Chrome relays every
   64 KB chunk through the main thread (measured 3x slower on 8.4 GB).

## Policy: mixed uploads

Workspace files anywhere in an upload are the study, read first; several
combine into one workspace (`workspace/combine.ts`: entities match by
original name, the earliest file's layout and names win, a cell held by two
files is refused). A participant or stimulus whose original name was given
two names over the files, or stands under two items in one, is as many rows
as it has names, and a warning says so; two that share only a
shown name are one, said too (`workspace/matchRows.ts`). A recording two files
hold under two names is refused, whatever the classification of each. The participants'
variables join by name and their values by participant, the earliest file's
value winning, and a warning names what differs (`data/variables/merge.ts`).
The other gaze files are recordings: with a study they
are added to it as a later collection, the study's name map applied first,
so a vendor string the study counts for an AOI counts for it again and no
name of theirs decides anything (`IngestJob`, characterized in
`tests/workspaceCombine.test.ts` and
`tests/ingestCharacterization.protocol.test.ts`). Recordings are read with
archive files first (each archive format claims its files, in registry
order), then stream files sequentially in upload order (dictionary ids are
assigned first-seen, so order is observable). A dropped folder that an
archive format claims whole (`claimsWholeFolder`, e.g. a BeGaze experiment
folder by its `experiment.sql`) goes to the job as one upload, its files
named `Folder/path`; any other folder goes as its files, as if dropped one
by one.
Event files are claimed during the main-thread partition (a lone
.json upload is never claimed: it is a workspace) and processed after
the dataset exists; fresh datasets that gained event channels surface a
non-blocking toast pointing at Events & selections; no import-time
prompt, since events are additive and curated later.

## Hosts

The kernel never imports the worker, the DOM, or Svelte. `ingest.ts` holds
the steps around a Job that every host shares (partition uploads, seed the
starter metrics, apply CSV event files) and `ingest()`, the whole upload in
process for the command line. `worker.ts` is a thin
message bridge that wires `IngestContext` to `postMessage`; characterization
tests run the same `IngestJob` in-process. The app's main-thread side lives
outside the engine, in `src/lib/session/ingestService.svelte.ts` (send
sources to the worker, apply the Result, the interactive mapping modal for
legacy event files, media attachment, the question dialog).

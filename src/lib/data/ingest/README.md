# Ingest

**A Job probes Sources, the Registry's first matching Format reads them into
the Sink, and the Result is a dataset or a workspace; enrichment formats
are claimed at detection but parse after the dataset exists, contributing
events through the same sink currency.**

That sentence is the whole architecture. Everything in this directory is one
of those nouns:

| Noun         | What it is                                                        | Where                 |
| ------------ | ----------------------------------------------------------------- | --------------------- |
| **Source**   | Named one-shot byte stream coming in (a dropped file, a buffer)   | `kernel/source.ts`    |
| **Probe**    | The first chunk of a source, decoded — all that detection may see | `kernel/source.ts`    |
| **Format**   | Self-contained module that detects its files and reads them       | `formats/*.ts`        |
| **Registry** | The ordered list of all formats — order IS the detection contract | `formats/registry.ts` |
| **Sink**     | Typed dataset contributions out (segments and events)             | `kernel/sink.ts`      |
| **Job**      | One upload: probe → detect → read → finalize                      | `kernel/job.ts`       |
| **Result**   | `{ kind: 'dataset' }` or `{ kind: 'workspace' }` envelope         | `kernel/result.ts`    |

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
   - Binary bundle → implement `ArchiveFormatDefinition` (claimed by file
     name, receives all its files as buffers in one call). See
     `formats/pupilCloudZip.ts`.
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

**Enrichment formats** (`kind: 'enrichment'`, e.g. `formats/csvEvent.ts`):
event FILES, as opposed to event columns. Claimed by registry detection
like every other kind (the main-thread service partitions uploads with
`detectEnrichmentFormat` BEFORE anything reaches the worker), but parsed
after the dataset exists — their names resolve against dictionaries that
segments produce. Two consumption modes: `'contributions'` formats are
pure text→`EventContribution[]` parses; `'interactive'` formats (legacy
AOI-visibility XML/JSON) need the mapping modal and stay in
`src/lib/session/ingestService.svelte.ts`. The worker job never sees enrichment sources.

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

If the FIRST file of an upload is a workspace file, every file must be one
and they combine into one workspace (`workspace/combine.ts`: entities match
by original name, the first file's layout and names win, a cell held by two
files is refused); a non-workspace file alongside is an error (characterized
in `tests/ingestCharacterization.protocol.test.ts`). Otherwise archive files are
read first as one group, then stream files sequentially in upload order
(dictionary ids are assigned first-seen, so order is observable).
Enrichment sources are claimed during the main-thread partition (a lone
.json upload is never claimed — workspace precedence) and processed after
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

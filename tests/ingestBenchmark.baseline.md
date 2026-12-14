# Ingest pipeline performance baseline

Reference numbers for ingest changes. Re-run `npm run bench` after each
phase and compare against this table. **Budget: mean within ±5% of
baseline** (noise band) — the kernel must add no per-row or per-chunk
overhead. When ambient noise exceeds the budget (rme above ~5%), do a
PAIRED run instead: stash the change, benchmark, pop, benchmark, compare
the pair recorded in the same session.

Recorded on branch `1-9-0`, 2026-06-11, against the post-refactor
`IngestJob` kernel (the bench harness was migrated from the deleted
`EyePipeline` API on this date — numbers are NOT comparable to the
pre-refactor table recorded under vitest 1.6.1).
Machine: Windows 10 Enterprise 10.0.19045, vitest 4.1.8.
Numbers are machine-specific — re-record when benchmarking elsewhere.

| Benchmark | mean | hz | rme | samples |
| --- | --- | --- | --- | --- |
| csv 120k rows → DataType | 302.79 ms | 3.30 | ±10.00% | 10 |
| tobii-with-event ~33k rows → DataType | 60.76 ms | 16.46 | ±7.35% | 51 |

Paired run for the keyed-JSON prompt config change (B1, 2026-06-11):
pre 59.68 ms vs post 60.76 ms on tobii (+1.8%, within budget); csv path
untouched (ran faster post-change inside its noise band).

Paired run for inline event extraction (B2, 2026-06-11): pre 57.94 ms vs
post 58.88 ms on tobii (mean +1.6%, min −3.5% — within budget). Event
handling is composed INTO the stimulus updater so an empty Event cell
costs exactly the baseline's one getBytes + length check; a first
implementation with a separate per-row event updater measured +8% and was
rejected. getBytes now returns a shared EMPTY_BYTES (allocation removed
from the per-row path).

Paired run for provisional-group gating (B3, 2026-06-16, macOS, vitest
4.1.5): interval-stimulus segments are now gated PROVISIONAL at emission and
only committed if their markers validate, replacing post-hoc `excludeGroup`.
pre 18.84 ms vs post 18.81 ms on tobii (mean −0.2%, min 17.62 → 17.79 ms,
+1.0% — within budget); csv path untouched (97.97 → 97.37 ms min). The gate
is one `Map.has` per emitted SEGMENT (not per row, in `createSegmentsFor-
Intervals`), reusing the composite key already computed for the base-time
lookup; the per-row hot path is unchanged. A first noisy sample showed a
188 ms GC outlier — discarded; the clean re-run (rme ±0.65%) is the figure.

Workloads are defined in `tests/ingestPipeline.bench.ts`:
- **csv**: synthetic 4 stimuli × 25 participants × 1200 rows, generic
  compiled row parser + byte dictionaries.
- **tobii**: the real `TobiiRowParser.test.data` body repeated ×200, each
  copy its own recording (a recording's clock never runs back),
  interval-based media parsing (keyed-JSON stimulus suffixes), AOI-hit
  columns.

One-pass row scan (2026-10-10, Windows 11, vitest 4.1.10): rows and columns
are scanned in one pass by `formats/lib/rows/rowScan.ts` for every encoding
and row end; the worker reads posted Files in 8 MB slices, 4 in flight.
Paired bench: tobii mean 15.28 -> 9.18 ms; csv 86.45 -> 85.78 ms
(writer-bound). In Chrome, the 8.4 GB / 704-column Tobii export went from
~37 s to ~12 s (reading alone takes ~11.4 s); UTF-16 imports ~2x faster.
Every sample format kept a byte-identical dataset.

Device-clock recordings (2026-12-09, macOS, vitest 4.1.5): each Tobii
recording is written once on its own clock with stimuli as sections; the
provisional-group gate above is gone (an unpaired interval gets no
section). The workload now names each of its 200 copies a recording of its
own: before, the copies shared one recording whose clock ran back, which
the interval pairing rightly refuses. tobii mean 13.31 ms (min 10.76 ms,
rme ±1.6 %); no paired pre-change figure, the workload changed with it.

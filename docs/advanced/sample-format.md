# Gaze sample format of .gazeplotter files

A `.gazeplotter` file can keep the raw gaze samples of each recording: every single gaze position that the eye tracker measured. This page specifies how they are stored, so that any program can read them without GazePlotter.

The format is fixed from GazePlotter 2.0.0, and later versions read every file written this way. [A reader in Python](#read-the-samples-in-python) is at the end of the page.

A study holds samples only if the imported data had them: a [Tobii Pro Lab project folder](/docs/upload-data/tobii-pro-lab/#load-the-project-folder), or a [Pro Lab TSV export](/docs/upload-data/tobii-pro-lab/#gaze-samples) with the gaze point columns of one or both eyes. GazePlotter uses the samples to [classify the eye movements](/docs/workspace/classification/) again without the original files.

On this page: [Where the samples are](#where-the-samples-are), [The descriptor](#the-descriptor), [Columns](#columns), [How a column is stored](#how-a-column-is-stored), [Read the samples in Python](#read-the-samples-in-python), [Compare two files](#compare-two-files).

## Where the samples are

A `.gazeplotter` file is a zip archive.

- `workspace.json` describes the study. Its `data.evidence.entries` lists every binary entry of the archive.
- Each recording with samples has one entry whose `layout` is `samples`. Its `path` says where it is in the archive, such as `evidence/samples/0`. Do not build paths yourself.
- The entry is stored in the zip without zip compression. Inside it, each column is compressed on its own.
- Raw deflate has no checksum of its own. Check the whole entry against its zip CRC-32, as GazePlotter does before it uses the samples. Python's `zipfile` checks it when it reads the entry.
- `owner.recording` is the recording's `id` in `data.evidence.recordings`. That record holds the recording's `name`, `participant`, `clock` and `sections`. The sections say when each stimulus was shown, in µs on the same clock as the samples.

## The descriptor

One entry of `data.evidence.entries` for samples:

```json
{
  "path": "evidence/samples/1",
  "owner": { "recording": 1 },
  "layout": "samples",
  "version": 1,
  "rows": 5000,
  "columns": [
    { "name": "timeUs", "type": "f64", "unit": "us", "offset": 0, "size": 253 },
    { "name": "lx", "type": "f32", "unit": "px", "offset": 253, "size": 12462 },
    { "name": "ly", "type": "f32", "unit": "px", "offset": 12715, "size": 12459 },
    { "name": "lp", "type": "f32", "unit": "mm", "offset": 25174, "size": 12488 }
  ],
  "header": { "importRecord": 0, "nominalHz": 1000, "eyes": "left", "corners": null, "widthPx": null, "heightPx": null, "eyeDistanceMm": null }
}
```

- `version`: the version of the `samples` layout, 1.
- `rows`: the number of samples. Every column decodes to this many values.
- `columns`: for each column its name, type and unit, and where its compressed stream lies in the entry: `size` bytes from `offset`. The streams follow one another without gaps.
- `header`:
  - `nominalHz`: the tracker's nominal sampling rate.
  - `eyes`: the eyes that the recording holds: `both`, `left` or `right`.
  - `corners`, `widthPx`, `heightPx`: the plane of the screen, or null if the source does not give it. `corners` holds 9 numbers: x, y and z of the top-left, top-right and bottom-left corners of the screen, in mm, in the frame of the eye positions. The screen is `widthPx` by `heightPx` pixels. A gaze point (x, y) in px lies at `tl + (x / widthPx)(tr - tl) + (y / heightPx)(bl - tl)`.
  - `eyeDistanceMm`: the median distance of the eyes from the screen in mm, computed from the eye position columns. Null if there are no eye positions.
  - `importRecord`: the import that brought the samples, an `id` in `data.evidence.importRecords`.

A reader must ignore columns and header fields that it does not know. A later version of GazePlotter can add them and keep version 1. Only a change to how an existing column is stored would make version 2.

A screen size or viewing distance that a person types in GazePlotter is not part of the samples. It is kept with the stimuli in `workspace.json`.

## Columns

| Column | Type | Unit | Meaning |
|---|---|---|---|
| `timeUs` | f64 | µs | Time of the sample on the recording's clock, in order. Never NaN |
| `lx`, `ly` | f32 | px | Left eye gaze point on the screen, from its top-left corner |
| `rx`, `ry` | f32 | px | Right eye gaze point |
| `lox`, `loy`, `loz` | f32 | mm | Left eye position, in the frame of the display corners |
| `rox`, `roy`, `roz` | f32 | mm | Right eye position |
| `lp`, `rp` | f32 | mm | Pupil diameter of the left and right eye |

- f64 and f32 are IEEE 754 floating point numbers, 8 and 4 bytes, little-endian.
- NaN means that the tracker gave no valid value for that eye in that sample, for example during a blink.
- `timeUs` is always present, and so is the gaze point of each eye that `eyes` names.
- The three eye position columns of an eye are present together or not at all.
- The pupil column of an eye may be absent.

## How a column is stored

Each column is transformed and compressed on its own. The transform works on the bit pattern of each value, so decoding gives back exactly the stored bits, including NaN payloads, negative zero and subnormal numbers. To write a column of `n` values, each `w` bits wide (64 for f64, 32 for f32):

1. Bit patterns: read each value's bits as an unsigned `w`-bit integer `b`.
2. Value order: if the sign bit of `b` is set, flip every bit; otherwise flip only the sign bit. The result `o` sorts in the same order as the values.
3. Difference: `d[i] = o[i] - o[i-1]`, with `o[-1] = 0`, modulo 2^w.
4. Zigzag: read `d` as a signed `w`-bit integer and map it to `z = (d << 1) XOR (d >> (w - 1))` (arithmetic shift), so that small steps up or down become small numbers.
5. Byte planes: write byte 0 (the lowest) of every `z`, then byte 1 of every `z`, up to byte `w/8 - 1`. The planes are `n * w/8` bytes.
6. Deflate: compress the planes with raw deflate (RFC 1951, no zlib or gzip header). This is the column's stream.

To read a column, undo the steps in reverse order:

1. Inflate the stream. It must give exactly `rows * w/8` bytes.
2. Put the bytes of each value back together from the planes, little-endian: `z`.
3. `d = (z >> 1) XOR -(z AND 1)`, modulo 2^w.
4. `o` is the running sum of `d`, modulo 2^w.
5. If the sign bit of `o` is set, flip only the sign bit; otherwise flip every bit. This is the bit pattern `b`.
6. Read `b` as an f64 or f32 value.

## Read the samples in Python

This example needs only Python 3 and numpy. For every recording, it prints the time span, and for every column the share of valid values.

```python
import json
import sys
import zipfile
import zlib

import numpy as np


def decode_column(stream: bytes, rows: int, column_type: str) -> np.ndarray:
    """One column of a samples entry, from its deflated stream to its values, bit exact."""
    width = {"f64": 8, "f32": 4}[column_type]
    unsigned = {8: np.uint64, 4: np.uint32}[width]
    planes = zlib.decompress(stream, wbits=-15)  # raw deflate
    if len(planes) != rows * width:
        raise ValueError("damaged column")
    # Byte planes back to little-endian words.
    z = np.frombuffer(planes, np.uint8).reshape(width, rows).T.copy().view("<" + np.dtype(unsigned).str[1:]).ravel()
    # Zigzag back to the difference, then the running sum, both modulo 2^w.
    d = (z >> unsigned(1)) ^ (unsigned(0) - (z & unsigned(1)))
    o = np.cumsum(d, dtype=unsigned)
    # Value order back to the bit pattern.
    sign = unsigned(1) << unsigned(8 * width - 1)
    bits = np.where(o & sign, o ^ sign, ~o)
    return bits.view({8: "<f8", 4: "<f4"}[width])


def read_samples(path: str) -> dict:
    """Every recording's samples in a .gazeplotter file: {recording id: {column name: values}}."""
    with zipfile.ZipFile(path) as archive:
        workspace = json.loads(archive.read("workspace.json"))
        recordings = {}
        for entry in workspace["data"]["evidence"]["entries"]:
            if entry["layout"] != "samples":
                continue
            if entry["version"] != 1:
                raise ValueError("samples layout version %d is newer than this reader" % entry["version"])
            data = archive.read(entry["path"])
            columns = {}
            for column in entry["columns"]:
                if column["type"] not in ("f64", "f32"):
                    continue  # a column added later, still version 1
                stream = data[column["offset"] : column["offset"] + column["size"]]
                columns[column["name"]] = decode_column(stream, entry["rows"], column["type"])
            recordings[entry["owner"]["recording"]] = columns
        return recordings


if __name__ == "__main__":
    for recording, columns in read_samples(sys.argv[1]).items():
        time = columns["timeUs"]
        if len(time) == 0:
            print("recording", recording, "has no samples")
            continue
        print("recording", recording, len(time), "samples from", time[0], "to", time[-1], "us")
        for name, values in columns.items():
            print("  ", name, values.dtype, "valid", round(float(np.mean(~np.isnan(values))), 3))
```

`read_samples` returns numpy arrays. Pass them to pandas, for example `pandas.DataFrame(read_samples("study.gazeplotter")[0])`.

## Compare two files

To compare the samples of two files, compare the decoded columns, not the bytes. Browsers and Node.js can compress the same data into different bytes, so two saves of one study can differ in size. They still decode to the same values.

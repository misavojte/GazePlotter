# Gaze sample format

When an import brings raw gaze samples (for example a Tobii Pro Lab project folder), GazePlotter keeps them in the saved `.gazeplotter` workspace, so fixations can be classified again later without the original files. This page describes how the samples are stored, so that any program can read them without GazePlotter. The format is fixed from GazePlotter 2.0.0: later versions read every file written this way.

## Where the samples are

A `.gazeplotter` file is a zip archive.

- `workspace.json` describes the study. Its `data.evidence.entries` lists every binary entry of the archive.
- Each recording with samples has one entry whose `layout` is `samples`, at the path its `path` names, such as `evidence/samples/0`. The entry is stored in the zip without zip compression; its columns are compressed one by one inside it. Raw deflate carries no checksum, so GazePlotter checks the whole entry against its zip CRC-32 the first time it reads the recording's samples, and refuses that recording's samples if they differ.
- `owner.recording` is the recording's `id` in `data.evidence.recordings`. That record holds the recording's `name`, its `participant`, its `clock` and its `sections` (where each stimulus was shown, in µs on the same clock as the samples).

Do not build entry paths yourself: always take them from the descriptor.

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
  "header": { "importRecord": 0, "nominalHz": 1000, "eyes": "left", "corners": null, "widthPx": null, "heightPx": null }
}
```

- **version**: the version of the `samples` layout, 1.
- **rows**: the number of samples. Every column decodes to this many values.
- **columns**: for each column its name, type, unit, and the byte range of its compressed stream in the entry: from `offset`, `size` bytes. Streams follow one another without gaps.
- **header**:
  - **nominalHz**: the tracker's nominal sampling rate.
  - **eyes**: `both`, `left` or `right`: which eyes the recording holds.
  - **corners**, **widthPx**, **heightPx**: the display plane, or null when the source gives no geometry. `corners` holds the top-left, top-right and bottom-left corners of the screen (x, y, z each, 9 numbers) in the mm frame of the eye origins; the screen is `widthPx` by `heightPx` pixels. A gaze point (x, y) in px lies at `tl + (x / widthPx)(tr - tl) + (y / heightPx)(bl - tl)`.
  - **importRecord**: the import that brought the samples, an `id` in `data.evidence.importRecords`.

A reader should ignore a column whose name it does not know: a later version may add columns. Adding a column or a header field keeps version 1; only a change to how an existing column is stored makes version 2. The screen size and viewing distance typed in GazePlotter are not part of the samples: they are kept with the stimuli in `workspace.json`.

## Columns

| Column | Type | Unit | Meaning |
|---|---|---|---|
| `timeUs` | f64 | µs | Time of the sample on the recording's clock, in order, never NaN |
| `lx`, `ly` | f32 | px | Left eye gaze point on the screen, from its top-left corner |
| `rx`, `ry` | f32 | px | Right eye gaze point |
| `lox`, `loy`, `loz` | f32 | mm | Left eye position, in the frame of the display corners |
| `rox`, `roy`, `roz` | f32 | mm | Right eye position |
| `lp`, `rp` | f32 | mm | Pupil diameter of the left and right eye |

- f64 and f32 are IEEE 754 floating point numbers, 8 and 4 bytes, little-endian.
- NaN means the tracker gave no valid value for that eye in that sample, for example during a blink.
- `timeUs` and the gaze point of each eye that `eyes` names are always present. The three eye position columns of an eye are present together or not at all; the pupil column of an eye may be absent.

## How a column is stored

Each column is transformed and compressed on its own. The transform works on the bit pattern of each value, so decoding gives back exactly the bits that were stored, NaN payloads, negative zero and subnormal numbers included. To write a column of `n` values, each `w` bits wide (64 for f64, 32 for f32):

1. **Bit patterns**: read each value's bits as an unsigned `w`-bit integer `b`.
2. **Value order**: if the sign bit of `b` is set, flip every bit; otherwise flip only the sign bit. The result `o` sorts in the same order as the values.
3. **Difference**: `d[i] = o[i] - o[i-1]`, with `o[-1] = 0`, modulo 2^w.
4. **Zigzag**: read `d` as a signed `w`-bit integer and map it to `z = (d << 1) XOR (d >> (w - 1))` (arithmetic shift), so that small steps up or down become small numbers.
5. **Byte planes**: write byte 0 (the lowest) of every `z`, then byte 1 of every `z`, up to byte `w/8 - 1`. The planes are `n * w/8` bytes.
6. **Deflate**: compress the planes with raw deflate (RFC 1951, no zlib or gzip header). This is the column's stream.

To read a column, undo the steps in reverse order:

1. Inflate the stream. It must give exactly `rows * w/8` bytes.
2. Put the bytes of each value back together from the planes, little-endian: `z`.
3. `d = (z >> 1) XOR -(z AND 1)`, modulo 2^w.
4. `o` is the running sum of `d`, modulo 2^w.
5. If the sign bit of `o` is set, flip only the sign bit; otherwise flip every bit. This is the bit pattern `b`.
6. Read `b` as an f64 or f32 value.

## Reading samples in Python

This example needs only Python 3 and numpy. It prints the time span and the share of valid values of every column of every recording.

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

`read_samples` returns numpy arrays you can pass to pandas, for example `pandas.DataFrame(read_samples("study.gazeplotter")[0])`.

## The same values, not always the same bytes

Browsers and Node.js may compress the same planes into different deflate bytes, so two saves of the same data can differ in size and bytes. They always decode to the same values: compare decoded columns, not files.

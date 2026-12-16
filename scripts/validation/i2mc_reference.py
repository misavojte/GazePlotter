# The I2MC reference implementation (I2MC_Python, pip install I2MC==2.2.8) as
# a black box behind a pipe, for scripts/validation/i2mc-reference.ts and
# i2mc-rates.ts. Nothing is written to disk.
#
# Per stretch of a recording on one screen, stdin carries one JSON line with the sample count `n` and the
# reference's options, then 5 * n little-endian float64: the times (ms), then
# the left eye's x and y, then the right eye's (px, NaN where lost). stdout
# answers one JSON line: the fixations' first and last sample indices and
# their positions, the cutoff, or an error. Run with `python -I`.
import json
import sys
import warnings

import numpy as np
import pandas as pd
import I2MC


def main():
    # The reference divides by zero on still stretches (numpy warns, the result is right); the answer is on stdout.
    warnings.filterwarnings("ignore", category=RuntimeWarning)
    stdin = sys.stdin.buffer
    while True:
        header = stdin.readline()
        if not header:
            return
        job = json.loads(header)
        n = int(job["n"])
        raw = stdin.read(8 * 5 * n)
        values = np.frombuffer(raw, dtype="<f8").reshape(5, n)
        options = dict(job["options"])
        missing_x = float(options["missingx"])
        missing_y = float(options["missingy"])
        frame = pd.DataFrame({
            "time": values[0],
            "L_X": np.where(np.isnan(values[1]), missing_x, values[1]),
            "L_Y": np.where(np.isnan(values[2]), missing_y, values[2]),
            "R_X": np.where(np.isnan(values[3]), missing_x, values[3]),
            "R_Y": np.where(np.isnan(values[4]), missing_y, values[4]),
        })
        try:
            result = I2MC.I2MC(frame, options, logging=False)
            fix = result[0] if isinstance(result, tuple) else result
            if fix is False:
                answer = {"error": "the reference refused the recording"}
            else:
                answer = {
                    "start": [int(v) for v in fix["start"]],
                    "end": [int(v) for v in fix["end"]],
                    "x": [float(v) for v in fix["xpos"]],
                    "y": [float(v) for v in fix["ypos"]],
                    "cutoff": float(fix["cutoff"]),
                }
        except Exception as error:  # the reference's own refusal, worded by it
            answer = {"error": f"{type(error).__name__}: {error}"}
        sys.stdout.write(json.dumps(answer) + "\n")
        sys.stdout.flush()


main()

# Software video decoder (WebAssembly)

`src/lib/media/decode/softdec.wasm` decodes the video codecs browsers do not
decode themselves:

- MPEG-4 Part 2 (Xvid, DivX and kin), libavcodec's `mpeg4` decoder;
- the TechSmith Screen Capture Codec (fourcc `tscc`: Camtasia, Morae and
  Tobii Pro Lab screen recordings), libavcodec's `tscc` decoder with zlib;
- TechSmith Screen Codec 2 (fourcc `TSC2`), libavcodec's `tscc2` decoder.

The decoders come from FFmpeg, with the small C API in `softdec.c`, compiled
with Emscripten to one standalone WebAssembly module with SIMD. The module
has no Emscripten JavaScript glue: `src/lib/media/decode/softDecoder.ts`
instantiates it and stubs its few WASI imports. It runs in browsers (main
thread and workers) and in Node. The track's codec (Matroska codec id or VFW
fourcc, `softCodecOf` in `src/lib/media/demux/types.ts`) picks the decoder.

Pictures come out in three layouts: I420 (MPEG-4), I444 (tscc2), and BGRX,
which `softdec.c` converts every tscc depth to (8-bit palette, 16-bit RGB555
with 5 bits widened to 8 by repeating the top bits, 24 and 32-bit BGR). The
media worker hands each to the browser as a `VideoFrame` of that format.

## Licenses

The FFmpeg code in the module is under the GNU Lesser General Public License,
version 2.1 or later (`COPYING.LGPLv2.1` in this folder); no GPL parts of
FFmpeg are enabled. Its source is FFmpeg tag `n7.1` (commit
`b08d7969c550a804a59511c7b83f2dd8cc0499b8`), unmodified, from
https://github.com/FFmpeg/FFmpeg. zlib `1.3.1` (the release tarball
`zlib-1.3.1.tar.gz`, sha256
`9a93b2b7dfdac77ceba5a558a580e74667dd6fede4585b91eefb60f03b72df23`, from
https://github.com/madler/zlib/releases), unmodified, is under the zlib
license (`COPYING.zlib`). `softdec.c` and the loader are part of GazePlotter
(GPL-3.0). Anyone can rebuild the module from these sources with `build.sh`
and replace it.

## Rebuild

```sh
scripts/soft-decoder/build.sh
```

The script fetches the pinned FFmpeg tag, zlib tarball (checked against its
sha256) and Emscripten SDK (`7.0.4`) into `~/.cache/gazeplotter-soft-decoder`
(or `$SOFT_DECODER_CACHE`), compiles zlib to a static library, configures
libavcodec with only the `mpeg4`, `tscc` and `tscc2` decoders and zlib, links,
and writes the module over `src/lib/media/decode/softdec.wasm`. It needs git,
curl, make and Python 3.10 or later; when the SDK does not find one, set
`EMSDK_PYTHON` to it. A fresh build reproduces the committed file byte for
byte:

- 801,366 bytes (about 254,700 gzip -9)
- sha256 `d6460c23e25741e95ed5b0d2be1b76c7fcbf32d0966402182da7902c8add851a`

Of that, tscc with zlib adds 33,897 bytes (15,805 gzip) and tscc2 11,267
bytes (6,005 gzip) to the 756,202 bytes (232,910 gzip) of the MPEG-4 decoder
alone.

A new codec goes into `DECODERS` in `build.sh`, the codec switch in
`softdec.c` and `SOFT_CODECS` in `src/lib/media/demux/types.ts`, in the same
order. A new export in `softdec.c` goes into `-sEXPORTED_FUNCTIONS` in
`build.sh` and into the loader. A new import (the linker adds them for libc
calls) must get a stub in the loader, which refuses to start otherwise.

## Test clips

`tests/mediaDemux.test.data.ts` holds a synthetic 12-frame MPEG-4 clip with
B-frames, made by `mpeg4-test-clip.c` (a gray field with a moving square; no
real recording). To make it again, build FFmpeg `n7.1` natively with the
encoder:

```sh
./configure --prefix="$PWD/out" --disable-asm --disable-programs --disable-doc \
  --disable-debug --disable-everything --disable-network --disable-autodetect \
  --disable-avdevice --disable-avformat --disable-avfilter --disable-swresample \
  --disable-swscale --disable-postproc --enable-encoder=mpeg4
make -j8 && make install
cc -I out/include scripts/soft-decoder/mpeg4-test-clip.c out/lib/libavcodec.a out/lib/libavutil.a -lm -o mpeg4-test-clip
./mpeg4-test-clip   # one line per packet: frame number, keyframe, base64 bytes
```

FFmpeg has no tscc encoder: `tests/mediaDecodeTscc.test.ts` codes its clip
itself (MS RLE, then zlib), at 8, 16, 24 and 32 bits. There is no tscc2
encoder either; the decoder was checked against FFmpeg's own reference
(`tests/ref/fate/tscc2-avi`, sample `tscc/tsc2_16bpp.avi` from
https://fate-suite.ffmpeg.org): all 24 frames give the same I444 bytes.

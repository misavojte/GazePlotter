#!/usr/bin/env bash
# Builds src/lib/media/decode/softdec.wasm, the app's software video decoder
# for codecs browsers lack: libavcodec's mpeg4 (Xvid, DivX), tscc (TechSmith
# Screen Capture Codec) and tscc2 decoders, zlib for tscc, and the C API in
# softdec.c, as one standalone WebAssembly module with SIMD. See README.md in
# this folder.
#
# Sources are pinned and fetched into a cache outside the repo
# (SOFT_DECODER_CACHE, default ~/.cache/gazeplotter-soft-decoder).
# Needs git, curl, python3, make and a POSIX shell.
set -euo pipefail

FFMPEG_TAG=n7.1
FFMPEG_COMMIT=b08d7969c550a804a59511c7b83f2dd8cc0499b8
ZLIB_VERSION=1.3.1
ZLIB_SHA256=9a93b2b7dfdac77ceba5a558a580e74667dd6fede4585b91eefb60f03b72df23
EMSDK_VERSION=7.0.4
DECODERS=mpeg4,tscc,tscc2

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
out="$repo/src/lib/media/decode/softdec.wasm"
cache="${SOFT_DECODER_CACHE:-$HOME/.cache/gazeplotter-soft-decoder}"
mkdir -p "$cache"

if [ ! -d "$cache/emsdk" ]; then
  git clone --depth 1 https://github.com/emscripten-core/emsdk.git "$cache/emsdk"
fi
(cd "$cache/emsdk" && ./emsdk install "$EMSDK_VERSION" && ./emsdk activate "$EMSDK_VERSION" >/dev/null)
# shellcheck disable=SC1091
source "$cache/emsdk/emsdk_env.sh" >/dev/null 2>&1
emcc --version | head -1

# zlib, for tscc: the release tarball, checked against its pinned checksum,
# compiled to a static library with the same compiler and flags.
zlib_tar="$cache/zlib-$ZLIB_VERSION.tar.gz"
if [ ! -f "$zlib_tar" ]; then
  curl -fsSL -o "$zlib_tar" "https://github.com/madler/zlib/releases/download/v$ZLIB_VERSION/zlib-$ZLIB_VERSION.tar.gz"
fi
actual="$(shasum -a 256 "$zlib_tar" | cut -d' ' -f1)"
if [ "$actual" != "$ZLIB_SHA256" ]; then
  echo "zlib $ZLIB_VERSION tarball has sha256 $actual, expected $ZLIB_SHA256" >&2
  exit 1
fi
zlib="$cache/zlib-$ZLIB_VERSION-wasm"
if [ ! -f "$zlib/lib/libz.a" ]; then
  rm -rf "$cache/zlib-$ZLIB_VERSION"
  tar -xzf "$zlib_tar" -C "$cache"
  (
    cd "$cache/zlib-$ZLIB_VERSION"
    mkdir -p "$zlib/include" "$zlib/lib"
    objs=()
    for src in adler32 crc32 deflate infback inffast inflate inftrees trees zutil compress uncompr; do
      emcc -O3 -msimd128 -DHAVE_UNISTD_H -c "$src.c" -o "$src.o"
      objs+=("$src.o")
    done
    emar rcs "$zlib/lib/libz.a" "${objs[@]}"
    cp zlib.h zconf.h "$zlib/include/"
  )
fi

if [ ! -d "$cache/ffmpeg-$FFMPEG_TAG" ]; then
  git clone --depth 1 --branch "$FFMPEG_TAG" https://github.com/FFmpeg/FFmpeg.git "$cache/ffmpeg-$FFMPEG_TAG"
fi
actual="$(git -C "$cache/ffmpeg-$FFMPEG_TAG" rev-parse HEAD)"
if [ "$actual" != "$FFMPEG_COMMIT" ]; then
  echo "FFmpeg $FFMPEG_TAG is at $actual, expected $FFMPEG_COMMIT" >&2
  exit 1
fi

# One build folder per decoder set, so a changed set never links a stale library.
prefix="$cache/build-$FFMPEG_TAG-${DECODERS//,/-}"
if [ ! -f "$prefix/lib/libavcodec.a" ]; then
  (
    cd "$cache/ffmpeg-$FFMPEG_TAG"
    make distclean >/dev/null 2>&1 || true
    ./configure --prefix="$prefix" \
      --cc=emcc --cxx=em++ --ar=emar --ranlib=emranlib --nm=emnm \
      --enable-cross-compile --target-os=none --arch=x86_32 --cpu=generic \
      --disable-asm --disable-inline-asm --disable-x86asm --disable-stripping \
      --disable-programs --disable-doc --disable-debug --disable-everything \
      --disable-network --disable-autodetect --disable-pthreads \
      --disable-w32threads --disable-os2threads \
      --disable-avdevice --disable-avformat --disable-avfilter \
      --disable-swresample --disable-swscale --disable-postproc \
      --enable-zlib --enable-decoder="$DECODERS" --enable-parser=mpeg4video \
      --extra-cflags="-O3 -msimd128 -I$zlib/include" --extra-ldflags="-L$zlib/lib"
    make -j"$(getconf _NPROCESSORS_ONLN)"
    make install
  )
fi

# Standalone wasm: no Emscripten JS glue. Its few WASI imports are stubbed by
# the hand-written loader in src/lib/media/decode/softDecoder.ts.
emcc -O3 -msimd128 -flto \
  -I"$prefix/include" "$here/softdec.c" \
  "$prefix/lib/libavcodec.a" "$prefix/lib/libavutil.a" "$zlib/lib/libz.a" \
  --no-entry -sSTANDALONE_WASM=1 -sALLOW_MEMORY_GROWTH=1 -sFILESYSTEM=0 \
  -sEXPORTED_FUNCTIONS=_dec_open,_dec_alloc,_dec_free,_dec_send,_dec_receive,_dec_width,_dec_height,_dec_format,_dec_time,_dec_plane,_dec_stride,_dec_delay,_dec_reset \
  -o "$out"

echo "wrote $out ($(wc -c <"$out" | tr -d ' ') bytes, $(gzip -9c "$out" | wc -c | tr -d ' ') gzip)"
shasum -a 256 "$out"

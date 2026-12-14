// C API over libavcodec's decoders for the video codecs browsers lack,
// compiled to a standalone WebAssembly module (src/lib/media/decode/softdec.wasm):
// MPEG-4 Part 2 (Xvid, DivX), the TechSmith Screen Capture Codec (tscc) and
// TechSmith Screen Codec 2 (tscc2). One instance holds one decoder: the JS
// side (src/lib/media/decode/softDecoder.ts) creates an instance per video, so
// no handle is passed around.
//
// Times travel as microseconds in a double through pkt->pts. libavcodec keeps
// each packet's properties with the picture decoded from it and hands them out
// with that picture, so frame->pts comes back in display order when B-frames
// are reordered.
//
// Pictures come out in one of three layouts (dec_format): I420 and I444 as
// the decoder made them, or BGRX, which every RGB and palette format of the
// screen codecs is converted to here, so the JS side handles three layouts
// and never a palette.
#include <libavcodec/avcodec.h>
#include <libavutil/intreadwrite.h>
#include <libavutil/log.h>
#include <libavutil/macros.h>
#include <libavutil/mem.h>
#include <stdint.h>
#include <string.h>

// The codec numbers of dec_open, in the order of SOFT_CODECS in src/lib/media/demux/types.ts.
enum { CODEC_MPEG4, CODEC_TSCC, CODEC_TSCC2 };
// The picture layouts of dec_format, in the order of SOFT_FRAME_FORMATS in softDecoder.ts.
enum { OUT_I420, OUT_I444, OUT_BGRX };

static AVCodecContext *ctx;
static AVPacket *pkt;
static AVFrame *frame;
// A palette from the stream header (8-bit tscc), sent with the first packet after dec_open.
static uint8_t *palette;
// The BGRX picture converted from an RGB or palette frame.
static uint8_t *bgrx;
static int bgrx_size;
static int out_format;

// Opens the decoder. codec: CODEC_*. extra: codec private data (the bytes
// after a BITMAPINFOHEADER, which hold the palette of an 8-bit stream, or
// Matroska CodecPrivate); may be empty. bit_count: the BITMAPINFOHEADER's
// bits per pixel, which tscc needs (0 when the container gives none).
// Returns 0, or a negative libavcodec error.
int dec_open(int codec, const uint8_t *extra, int extra_size, int width, int height, int bit_count) {
  av_log_set_level(AV_LOG_QUIET);
  enum AVCodecID id;
  unsigned tag;
  switch (codec) {
  case CODEC_MPEG4:
    id = AV_CODEC_ID_MPEG4;
    // The tag only steers workarounds for encoder bugs, which libavcodec also
    // detects from the bitstream's user data; XVID is the common case.
    tag = MKTAG('X', 'V', 'I', 'D');
    break;
  case CODEC_TSCC:
    id = AV_CODEC_ID_TSCC;
    tag = MKTAG('t', 's', 'c', 'c');
    break;
  case CODEC_TSCC2:
    id = AV_CODEC_ID_TSCC2;
    tag = MKTAG('T', 'S', 'C', '2');
    break;
  default:
    return AVERROR(EINVAL);
  }
  const AVCodec *decoder = avcodec_find_decoder(id);
  if (!decoder) return AVERROR_DECODER_NOT_FOUND;
  ctx = avcodec_alloc_context3(decoder);
  pkt = av_packet_alloc();
  frame = av_frame_alloc();
  if (!ctx || !pkt || !frame) return AVERROR(ENOMEM);
  ctx->width = width;
  ctx->height = height;
  ctx->codec_tag = tag;
  ctx->bits_per_coded_sample = bit_count;
  if (extra_size > 0) {
    ctx->extradata = av_mallocz(extra_size + AV_INPUT_BUFFER_PADDING_SIZE);
    if (!ctx->extradata) return AVERROR(ENOMEM);
    memcpy(ctx->extradata, extra, extra_size);
    ctx->extradata_size = extra_size;
  }
  if (codec == CODEC_TSCC && bit_count == 8) {
    // RGBQUADs after the header, as FFmpeg's AVI reader hands them to the decoder: opaque, unused entries black.
    palette = av_mallocz(AVPALETTE_SIZE);
    if (!palette) return AVERROR(ENOMEM);
    int entries = FFMIN(extra_size / 4, AVPALETTE_COUNT);
    for (int i = 0; i < entries; i++) AV_WN32(palette + 4 * i, 0xFFU << 24 | AV_RL32(extra + 4 * i));
  }
  return avcodec_open2(ctx, decoder, NULL);
}

// A buffer for packet bytes, with the zeroed padding libavcodec reads past the end.
uint8_t *dec_alloc(int size) { return av_mallocz(size + AV_INPUT_BUFFER_PADDING_SIZE); }
void dec_free(uint8_t *p) { av_free(p); }

// Sends one packet; size 0 starts draining at the end of the stream.
// Returns 0, 1 when the decoder must hand out frames before it takes this
// packet (send it again after dec_receive returns 0), or a negative error.
int dec_send(uint8_t *data, int size, double time_us) {
  int r;
  if (size == 0) {
    r = avcodec_send_packet(ctx, NULL);
  } else {
    av_packet_unref(pkt);
    pkt->data = data;
    pkt->size = size;
    pkt->pts = (int64_t)time_us;
    if (palette) {
      uint8_t *side = av_packet_new_side_data(pkt, AV_PKT_DATA_PALETTE, AVPALETTE_SIZE);
      if (!side) return AVERROR(ENOMEM);
      memcpy(side, palette, AVPALETTE_SIZE);
    }
    r = avcodec_send_packet(ctx, pkt);
    // The decoder keeps the palette from here on.
    if (palette && r == 0) av_freep(&palette);
  }
  if (r == AVERROR(EAGAIN)) return 1;
  return r == AVERROR_EOF ? 0 : r;
}

// Expands 5 bits to 8 by repeating the top bits, so 0 stays 0 and 31 becomes 255.
static inline uint8_t five(unsigned v) { return (uint8_t)(v << 3 | v >> 2); }

// Converts an RGB or palette frame into the BGRX buffer, rows top to bottom.
static int to_bgrx(void) {
  int w = frame->width, h = frame->height;
  int size = w * h * 4;
  if (size > bgrx_size) {
    av_free(bgrx);
    bgrx = av_malloc(size);
    bgrx_size = bgrx ? size : 0;
    if (!bgrx) return AVERROR(ENOMEM);
  }
  for (int y = 0; y < h; y++) {
    const uint8_t *s = frame->data[0] + y * frame->linesize[0];
    uint8_t *d = bgrx + y * w * 4;
    switch (frame->format) {
    case AV_PIX_FMT_RGB555LE:
      for (int x = 0; x < w; x++, s += 2, d += 4) {
        unsigned v = AV_RL16(s);
        d[0] = five(v & 31);
        d[1] = five(v >> 5 & 31);
        d[2] = five(v >> 10 & 31);
        d[3] = 255;
      }
      break;
    case AV_PIX_FMT_BGR24:
      for (int x = 0; x < w; x++, s += 3, d += 4) {
        d[0] = s[0];
        d[1] = s[1];
        d[2] = s[2];
        d[3] = 255;
      }
      break;
    case AV_PIX_FMT_BGR0:
      for (int x = 0; x < w; x++, s += 4, d += 4) {
        d[0] = s[0];
        d[1] = s[1];
        d[2] = s[2];
        d[3] = 255;
      }
      break;
    case AV_PIX_FMT_PAL8: {
      // Entries are native-endian ARGB words: B, G, R, A in memory.
      const uint8_t *pal = frame->data[1];
      for (int x = 0; x < w; x++, d += 4) {
        const uint8_t *c = pal + 4 * s[x];
        d[0] = c[0];
        d[1] = c[1];
        d[2] = c[2];
        d[3] = 255;
      }
      break;
    }
    default:
      return AVERROR_PATCHWELCOME;
    }
  }
  return 0;
}

// Takes the next decoded frame: 1 when one is ready, 0 when the decoder needs
// more input, or a negative error (also for a pixel format this file does not handle).
int dec_receive(void) {
  int r = avcodec_receive_frame(ctx, frame);
  if (r == AVERROR(EAGAIN) || r == AVERROR_EOF) return 0;
  if (r < 0) return r;
  if (frame->format == AV_PIX_FMT_YUV420P) {
    out_format = OUT_I420;
  } else if (frame->format == AV_PIX_FMT_YUV444P) {
    out_format = OUT_I444;
  } else {
    r = to_bgrx();
    if (r < 0) return r;
    out_format = OUT_BGRX;
  }
  return 1;
}

int dec_width(void) { return frame->width; }
int dec_height(void) { return frame->height; }
// The layout of the picture's planes: OUT_I420, OUT_I444 or OUT_BGRX.
int dec_format(void) { return out_format; }
double dec_time(void) { return (double)frame->pts; }
uint8_t *dec_plane(int i) { return out_format == OUT_BGRX ? bgrx : frame->data[i]; }
int dec_stride(int i) { return out_format == OUT_BGRX ? frame->width * 4 : frame->linesize[i]; }
// Frames the decoder holds back to reorder B-frames.
int dec_delay(void) { return ctx->has_b_frames; }

// Drops buffered frames and state, for a seek; the next packet must be a keyframe.
void dec_reset(void) { avcodec_flush_buffers(ctx); }

// Writes the synthetic MPEG-4 Part 2 clip that tests/mediaDecode.test.ts
// decodes: 64 x 48, 12 frames at 25 fps, a keyframe every 6 frames, up to 2
// B-frames, the VOL headers in band (as Xvid writes them into AVI). Each
// frame is a gray field with a bright 16 x 16 square at x = 4 t and chroma
// 128 + 4 t, 128 - 4 t, so a frame shown at the wrong time is plain to see.
// Built natively against a libavcodec with the mpeg4 encoder (README.md);
// prints one line per packet: pts, keyframe (0 or 1), base64 bytes.
#include <libavcodec/avcodec.h>
#include <stdio.h>
#include <string.h>

enum { W = 64, H = 48, FRAMES = 12 };

static void base64(const uint8_t *b, int n) {
  static const char t[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (int i = 0; i < n; i += 3) {
    unsigned v = b[i] << 16 | (i + 1 < n ? b[i + 1] << 8 : 0) | (i + 2 < n ? b[i + 2] : 0);
    putchar(t[v >> 18 & 63]);
    putchar(t[v >> 12 & 63]);
    putchar(i + 1 < n ? t[v >> 6 & 63] : '=');
    putchar(i + 2 < n ? t[v & 63] : '=');
  }
}

static void drain(AVCodecContext *c, AVPacket *p) {
  while (avcodec_receive_packet(c, p) == 0) {
    printf("%lld %d ", (long long)p->pts, (p->flags & AV_PKT_FLAG_KEY) ? 1 : 0);
    base64(p->data, p->size);
    putchar('\n');
    av_packet_unref(p);
  }
}

int main(void) {
  const AVCodec *codec = avcodec_find_encoder(AV_CODEC_ID_MPEG4);
  AVCodecContext *c = avcodec_alloc_context3(codec);
  c->width = W;
  c->height = H;
  c->time_base = (AVRational){1, 25};
  c->pix_fmt = AV_PIX_FMT_YUV420P;
  c->gop_size = 6;
  c->max_b_frames = 2;
  c->codec_tag = MKTAG('X', 'V', 'I', 'D');
  c->flags |= AV_CODEC_FLAG_QSCALE;
  c->global_quality = FF_QP2LAMBDA * 2;
  if (avcodec_open2(c, codec, NULL) < 0) return 1;
  AVFrame *f = av_frame_alloc();
  f->format = c->pix_fmt;
  f->width = W;
  f->height = H;
  av_frame_get_buffer(f, 0);
  AVPacket *p = av_packet_alloc();
  for (int t = 0; t < FRAMES; t++) {
    av_frame_make_writable(f);
    for (int y = 0; y < H; y++)
      for (int x = 0; x < W; x++)
        f->data[0][y * f->linesize[0] + x] = (x >= 4 * t && x < 4 * t + 16 && y >= 16 && y < 32) ? 200 : 60;
    for (int y = 0; y < H / 2; y++) {
      memset(f->data[1] + y * f->linesize[1], 128 + 4 * t, W / 2);
      memset(f->data[2] + y * f->linesize[2], 128 - 4 * t, W / 2);
    }
    f->pts = t;
    avcodec_send_frame(c, f);
    drain(c, p);
  }
  avcodec_send_frame(c, NULL);
  drain(c, p);
  return 0;
}

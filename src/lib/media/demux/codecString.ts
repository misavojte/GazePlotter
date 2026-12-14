// WebCodecs codec strings from the codec configuration records that MP4
// sample entries and Matroska CodecPrivate carry. Formats: the WebCodecs codec
// registry (AVC, HEVC, VP9 and AV1 bindings), ISO/IEC 14496-15 Annex E for
// HEVC, the VP9 and AV1 ISO-BMFF bindings.

const hex2 = (v: number): string =>
  v.toString(16).toUpperCase().padStart(2, '0')
const dec2 = (v: number): string => v.toString().padStart(2, '0')

/** avc1.PPCCLL from an AVCDecoderConfigurationRecord (avcC); `entry` is avc1 or avc3. */
export function avcCodecString(entry: string, avcC: Uint8Array): string | null {
  if (avcC.length < 4 || avcC[0] !== 1) return null
  return `${entry}.${hex2(avcC[1])}${hex2(avcC[2])}${hex2(avcC[3])}`
}

/** hvc1.P.C.TL.B... from an HEVCDecoderConfigurationRecord (hvcC); `entry` is hvc1 or hev1. */
export function hevcCodecString(
  entry: string,
  hvcC: Uint8Array
): string | null {
  if (hvcC.length < 13 || hvcC[0] !== 1) return null
  const space = ['', 'A', 'B', 'C'][hvcC[1] >> 6]
  const tier = hvcC[1] & 0x20 ? 'H' : 'L'
  const profile = hvcC[1] & 0x1f
  const flags =
    ((hvcC[2] << 24) | (hvcC[3] << 16) | (hvcC[4] << 8) | hvcC[5]) >>> 0
  // The compatibility flags are written with their bits in reverse order.
  let reversed = 0
  for (let i = 0; i < 32; i++) reversed = (reversed << 1) | ((flags >>> i) & 1)
  let constraints = 6
  while (constraints > 0 && hvcC[5 + constraints] === 0) constraints--
  let out = `${entry}.${space}${profile}.${(reversed >>> 0).toString(16).toUpperCase()}.${tier}${hvcC[12]}`
  for (let i = 0; i < constraints; i++) out += `.${hex2(hvcC[6 + i])}`
  return out
}

/** vp09.PP.LL.DD from a VPCodecConfigurationRecord, the vpcC box body after its version and flags. */
export function vp9CodecString(vpcC: Uint8Array): string | null {
  if (vpcC.length < 3) return null
  return `vp09.${dec2(vpcC[0])}.${dec2(vpcC[1])}.${dec2(vpcC[2] >> 4)}`
}

/** av01.P.LLT.DD from an AV1CodecConfigurationRecord (av1C). */
export function av1CodecString(av1C: Uint8Array): string | null {
  if (av1C.length < 4 || av1C[0] !== 0x81) return null
  const profile = av1C[1] >> 5
  const level = av1C[1] & 0x1f
  const tier = av1C[2] & 0x80 ? 'H' : 'M'
  const depth = av1C[2] & 0x40 ? (av1C[2] & 0x20 ? 12 : 10) : 8
  return `av01.${profile}.${dec2(level)}${tier}.${dec2(depth)}`
}

/** The WebCodecs codec string of a Matroska track, from its CodecID and CodecPrivate; null when they do not give one. */
export function matroskaCodecString(
  codecId: string,
  codecPrivate: Uint8Array
): string | null {
  switch (codecId) {
    case 'V_MPEG4/ISO/AVC':
      return avcCodecString('avc1', codecPrivate)
    case 'V_MPEGH/ISO/HEVC':
      return hevcCodecString('hvc1', codecPrivate)
    case 'V_AV1':
      return av1CodecString(codecPrivate)
    case 'V_VP8':
      return 'vp8'
    default:
      // V_VP9 CodecPrivate holds optional feature records, often absent, so the profile and bit depth are not known here.
      return null
  }
}

/** The media type of a picture or video by its first bytes (PNG, JPEG, Matroska, AVI, MP4); null for any other file. */
export async function mediaTypeOf(blob: Blob): Promise<{ kind: 'image' | 'video'; mime: string } | null> {
  const b = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  const is = (at: number, ...bytes: number[]) => bytes.every((v, i) => b[at + i] === v)
  if (is(0, 0x89, 0x50, 0x4e, 0x47)) return { kind: 'image', mime: 'image/png' }
  if (is(0, 0xff, 0xd8, 0xff)) return { kind: 'image', mime: 'image/jpeg' }
  if (is(0, 0x1a, 0x45, 0xdf, 0xa3)) return { kind: 'video', mime: 'video/x-matroska' }
  if (is(0, 0x52, 0x49, 0x46, 0x46) && is(8, 0x41, 0x56, 0x49, 0x20)) return { kind: 'video', mime: 'video/x-msvideo' }
  if (is(4, 0x66, 0x74, 0x79, 0x70)) return { kind: 'video', mime: 'video/mp4' }
  return null
}

import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { readBlobZip, readZipEntry, verifyZipEntry, writeBlobZip } from '../src/lib/data/zip/blobZip'

const text = async (blob: Blob) => await blob.text()

describe('blobZip', () => {
  it('round-trips stored and deflated entries', async () => {
    const media = new Blob([new Uint8Array([0, 1, 2, 255])], { type: 'video/mp4' })
    const { blob, skipped } = await writeBlobZip([
      { name: 'workspace.json', content: '{"a":"čř"}'.repeat(50), compress: true },
      { name: 'media/0.mp4', content: media },
    ])
    expect(skipped).toEqual([])

    const entries = await readBlobZip(blob)
    expect([...entries.keys()]).toEqual(['workspace.json', 'media/0.mp4'])
    expect(await text(await readZipEntry(blob, entries.get('workspace.json')!))).toBe(
      '{"a":"čř"}'.repeat(50)
    )
    const back = await readZipEntry(blob, entries.get('media/0.mp4')!, 'video/mp4')
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(new Uint8Array([0, 1, 2, 255]))
    expect(back.type).toBe('video/mp4')
  })

  it('writes archives other ZIP readers open, with valid CRCs', async () => {
    const { blob } = await writeBlobZip([
      { name: 'workspace.json', content: '{"x":1}', compress: true },
      { name: 'media/3.png', content: new Blob([new Uint8Array([9, 8, 7])]) },
    ])
    const zip = await JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true })
    expect(await zip.file('workspace.json')!.async('string')).toBe('{"x":1}')
    expect(await zip.file('media/3.png')!.async('uint8array')).toEqual(new Uint8Array([9, 8, 7]))
  })

  it('reads archives written by other ZIP writers, deflated or stored', async () => {
    const zip = new JSZip()
    zip.file('workspace.json', '{"y":2}', { compression: 'DEFLATE' })
    zip.file('media/1.jpg', new Uint8Array([4, 5, 6]))
    const blob = new Blob([await zip.generateAsync({ type: 'arraybuffer' })])

    const entries = await readBlobZip(blob)
    expect(await text(await readZipEntry(blob, entries.get('workspace.json')!))).toBe('{"y":2}')
    const media = await readZipEntry(blob, entries.get('media/1.jpg')!)
    expect(new Uint8Array(await media.arrayBuffer())).toEqual(new Uint8Array([4, 5, 6]))
  })

  it('writes valid CRCs for data of any length, in chunks of any size', async () => {
    const bytes = new Uint8Array((1 << 20) + 13)
    let s = 7
    for (let i = 0; i < bytes.length; i++) bytes[i] = (s = (s * 1103515245 + 12345) >>> 0) >>> 24
    const parts = [bytes.subarray(0, 3), bytes.subarray(3, 70_001), bytes.subarray(70_001)]
    const sizes = [0, 1, 7, 8, 9, 100]
    const { blob } = await writeBlobZip([
      { name: 'media/0.bin', content: new Blob(parts) },
      ...sizes.map(n => ({ name: `media/size-${n}.bin`, content: new Blob([bytes.subarray(0, n)]) })),
    ])
    const zip = await JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true })
    expect(await zip.file('media/0.bin')?.async('uint8array')).toEqual(bytes)
    for (const n of sizes) expect((await zip.file(`media/size-${n}.bin`)?.async('uint8array'))?.length).toBe(n)
  })

  it('saves a medium read from an archive again without reading it for its CRC', async () => {
    const media = new Uint8Array([3, 1, 4, 1, 5, 9, 2, 6, 5])
    const first = (await writeBlobZip([{ name: 'media/0.mp4', content: new Blob([media]) }])).blob
    const entry = (await readBlobZip(first)).get('media/0.mp4')
    if (!entry) throw new Error('no entry')
    const kept = await readZipEntry(first, entry, 'video/mp4')
    let reads = 0
    const stream = kept.stream.bind(kept)
    kept.stream = () => (reads++, stream())
    const second = (await writeBlobZip([{ name: 'media/0.mp4', content: kept }])).blob
    expect(reads).toBe(0)
    const zip = await JSZip.loadAsync(await second.arrayBuffer(), { checkCRC32: true })
    expect(await zip.file('media/0.mp4')?.async('uint8array')).toEqual(media)
  })

  it('checks a stored entry against its CRC-32 once, and keeps the directory CRC for saving', async () => {
    const bytes = new Uint8Array(1000).map((_, i) => i * 7)
    const archive = (await writeBlobZip([{ name: 'evidence/samples/0.bin', content: new Blob([bytes]) }])).blob
    const entry = (await readBlobZip(archive)).get('evidence/samples/0.bin')
    if (!entry) throw new Error('no entry')
    const intact = await readZipEntry(archive, entry)
    let reads = 0
    const stream = intact.stream.bind(intact)
    intact.stream = () => (reads++, stream())
    expect(await verifyZipEntry(intact)).toBe(true)
    expect(await verifyZipEntry(intact)).toBe(true)
    expect(reads).toBe(1)

    const flipped = new Uint8Array(await archive.arrayBuffer())
    flipped[30 + entry.name.length + 500] ^= 0x10
    const damagedArchive = new Blob([flipped])
    const damaged = await readZipEntry(damagedArchive, entry)
    expect(await verifyZipEntry(damaged)).toBe(false)
    // Saved again, the entry keeps the directory CRC: the damage stays detectable.
    const resaved = (await writeBlobZip([{ name: 'evidence/samples/0.bin', content: damaged }])).blob
    const back = (await readBlobZip(resaved)).get('evidence/samples/0.bin')
    expect(back?.crc).toBe(entry.crc)
    // A Blob made in memory has no CRC to check against.
    expect(await verifyZipEntry(new Blob([bytes]))).toBe(true)
  })

  it('rejects a file that is not a ZIP archive', async () => {
    await expect(readBlobZip(new Blob(['not a zip']))).rejects.toThrow('Not a ZIP archive')
  })
})

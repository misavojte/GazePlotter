import { afterAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtemp as makeTempDir, open, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DiskFile } from '../src/cli/diskFile'

// Every temporary folder a test makes is removed when the file finishes.
const madeDirs: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const dir = await makeTempDir(prefix)
  madeDirs.push(dir)
  return dir
}
afterAll(async () => {
  await Promise.all(madeDirs.map(dir => rm(dir, { recursive: true, force: true })))
})

describe('DiskFile', () => {
  it('slices and reads like a File', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'gp-')), 'a.txt')
    await writeFile(path, 'hello world')
    const f = await DiskFile.open(path, 'a.txt')
    expect(f.size).toBe(11)
    expect(await f.slice(6).text()).toBe('world')
    expect(await f.slice(0, 5).slice(1, 3).text()).toBe('el')
    expect(await f.slice(-5).text()).toBe('world')
    const chunks: number[] = []
    for await (const c of f.stream() as unknown as AsyncIterable<Uint8Array>) chunks.push(c.length)
    expect(chunks).toEqual([11])
  })

  // Node's openAsBlob reports a 5 GiB file as 1 GiB; a sparse file keeps this cheap.
  it('keeps the whole size of a file past 4 GiB', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'gp-')), 'big.bin')
    await writeFile(path, '')
    // NTFS zero-fills a non-sparse file up to the write offset (5 GiB of disk writes, ~1 min); POSIX is sparse already.
    if (process.platform === 'win32') execFileSync('fsutil', ['sparse', 'setflag', path])
    const handle = await open(path, 'r+')
    await handle.write('tail', 5 * 2 ** 30)
    await handle.close()
    const f = await DiskFile.open(path, 'big.bin')
    expect(f.size).toBe(5 * 2 ** 30 + 4)
    expect(await f.slice(5 * 2 ** 30).text()).toBe('tail')
  })
})

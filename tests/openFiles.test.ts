import { describe, expect, it } from 'vitest'
import { folderOfHandle, type DirectoryHandle } from '../src/lib/session/openFiles'

const file = (name: string) => ({ kind: 'file' as const, name, getFile: async () => new File([name], name) })
const dir = (name: string, entries: (DirectoryHandle | ReturnType<typeof file>)[]): DirectoryHandle => ({
  kind: 'directory',
  name,
  async *values() {
    yield* entries
  },
})

describe('a folder picked through showDirectoryPicker', () => {
  it('lists every file by its path inside the folder, as the folder input does', async () => {
    const root = dir('Study', [file('a.tsv'), dir('Data', [file('b.db'), dir('Media', [file('c.mp4')])])])
    const folder = await folderOfHandle(root)
    expect(folder.name).toBe('Study')
    expect(folder.files.map(f => f.path)).toEqual(['a.tsv', 'Data/b.db', 'Data/Media/c.mp4'])
    expect(folder.files[2].file.name).toBe('c.mp4')
  })
})

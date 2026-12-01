import { open, stat } from 'node:fs/promises'

/**
 * A file on disk with the parts of `File` the ingest reads: `size`, `name`,
 * `slice`, `arrayBuffer`, `text`, `bytes`, `stream`. Nothing is read until asked.
 *
 * It replaces `openAsBlob`, which in Node 22 keeps only the low 32 bits of
 * the size: an 8 GB recording was read as its first ~4 GB, silently.
 */
export class DiskFile {
  readonly type = ''
  readonly lastModified: number

  private constructor(
    private readonly path: string,
    readonly name: string,
    private readonly start: number,
    readonly size: number,
    lastModified: number
  ) {
    this.lastModified = lastModified
  }

  static async open(path: string, name: string): Promise<DiskFile> {
    const s = await stat(path)
    if (!s.isFile()) throw new Error('not a file')
    return new DiskFile(path, name, 0, s.size, s.mtimeMs)
  }

  slice(from = 0, to = this.size): DiskFile {
    const clamp = (n: number) => (n < 0 ? Math.max(this.size + n, 0) : Math.min(n, this.size))
    const a = clamp(from)
    return new DiskFile(this.path, this.name, this.start + a, Math.max(clamp(to) - a, 0), this.lastModified)
  }

  async bytes(): Promise<Uint8Array<ArrayBuffer>> {
    const out = new Uint8Array(this.size)
    const handle = await open(this.path, 'r')
    try {
      let done = 0
      while (done < this.size) {
        const { bytesRead } = await handle.read(out, done, this.size - done, this.start + done)
        if (bytesRead === 0) break
        done += bytesRead
      }
      return done < this.size ? out.slice(0, done) : out
    } finally {
      await handle.close()
    }
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    return (await this.bytes()).buffer
  }

  async text(): Promise<string> {
    return new TextDecoder().decode(await this.bytes())
  }

  stream(): ReadableStream<Uint8Array> {
    const chunk = 8 * 1024 * 1024
    let at = 0
    return new ReadableStream<Uint8Array>({
      pull: async controller => {
        if (at >= this.size) return controller.close()
        controller.enqueue(await this.slice(at, (at += chunk)).bytes())
      },
    })
  }
}

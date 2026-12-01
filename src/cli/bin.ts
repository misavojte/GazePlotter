#!/usr/bin/env node
import { expand, main } from './gazeplotter'
import { runWithLargerHeap } from './memory'

// Node's default heap (~4 GB) is too small for the largest recordings: restart with more.
const args = process.argv.slice(2)
const restarted = runWithLargerHeap(expand(args), process.argv[1], args)
if (restarted !== null) process.exit(restarted)

// `| head` closes the pipe: the end of the run, not an error.
process.stdout.on('error', error => {
  if ((error as NodeJS.ErrnoException).code === 'EPIPE') process.exit(0)
  throw error
})

// exitCode, not exit(): exit() would truncate piped stdout.
main(args, {
  stdout: text => process.stdout.write(text),
  stderr: text => process.stderr.write(text),
  // A terminal pipes nothing in: waiting on it would hang.
  stdin: async () => {
    if (process.stdin.isTTY) return null
    const chunks: Buffer[] = []
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
    return Buffer.concat(chunks)
  },
}).then(code => {
  process.exitCode = code
})

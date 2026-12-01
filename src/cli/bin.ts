#!/usr/bin/env node
import { expand, main } from './gazeplotter'
import { runWithLargerHeap } from './memory'

// Node's default heap (about 4 GB) is too small for the largest recordings:
// start again with a larger one when the input is big.
const args = process.argv.slice(2)
const restarted = runWithLargerHeap(expand(args), process.argv[1], args)
if (restarted !== null) process.exit(restarted)

// A reader that has seen enough (`| head`) closes the pipe: that is the end
// of the run, not an error.
process.stdout.on('error', error => {
  if ((error as NodeJS.ErrnoException).code === 'EPIPE') process.exit(0)
  throw error
})

// exitCode, not exit(): a piped stdout flushes asynchronously, and exit()
// would truncate a large table.
main(args, {
  stdout: text => process.stdout.write(text),
  stderr: text => process.stderr.write(text),
}).then(code => {
  process.exitCode = code
})

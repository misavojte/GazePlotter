#!/usr/bin/env node
import { main } from './gazeplotter'

// A reader that has seen enough (`| head`) closes the pipe: that is the end
// of the run, not an error.
process.stdout.on('error', error => {
  if ((error as NodeJS.ErrnoException).code === 'EPIPE') process.exit(0)
  throw error
})

// exitCode, not exit(): a piped stdout flushes asynchronously, and exit()
// would truncate a large table.
main(process.argv.slice(2), {
  stdout: text => process.stdout.write(text),
  stderr: text => process.stderr.write(text),
}).then(code => {
  process.exitCode = code
})

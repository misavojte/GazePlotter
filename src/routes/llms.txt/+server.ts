import { OPERATIONS } from '$lib/data/analysis/operations'
import { SIDEBAR } from '../docs/sidebarConfig'

export const prerender = true

// For agents with a shell: the same engine as the web app, numbers match its plots.
// The operations are written from the table the parser reads, so this never teaches a line it refuses.
const operations = OPERATIONS.map(o => `- \`${o.grammar}\`: ${o.does.split('. ')[0].replace(/\.$/, '')}. E.g. \`${o.examples[0]}\``).join('\n')

const CLI_SECTION = `## Command line (for agents with a shell)

Analyse a user's eye-tracking export locally, no install: \`npx gazeplotter\` (Node.js 20+; pin the version you cite, \`npx gazeplotter@<version>\`; from Python or R on Windows the program is \`npx.cmd\`). Files are exports of the formats above or CSV, with CSV event files; a \`.gazeplotter\` study is the app's workspace file. Data never leaves the machine. Prefer these numbers to recomputing metrics from raw rows: they are the values GazePlotter's plots show.

- \`npx gazeplotter set study.gazeplotter <files...>\`: makes the study; the only command that reads recordings, and the only one that writes. Given an existing study, recordings are added to it and \`--do\` changes it.
- \`npx gazeplotter inspect study.gazeplotter\`: JSON with the names to use (participants, stimuli, AOIs, events, metric ids, design, history). Take names from here; never guess them.
- \`npx gazeplotter run study.gazeplotter --metrics <ids>|all|scalar --out table.csv\`: the metrics table as CSV; notes on stderr say which trials were left out and why.
- Learn the rest from the tool, not from a copy: \`gazeplotter --help\`, \`gazeplotter <command> --help\`, \`help operations [verb]\`, \`help metrics <word>\`.

Operations (\`set --do\`), one change a line. \`<noun> <key> = <definition>\` defines or replaces; \`remove <noun> <key>\` removes; \`rename\` gives a name:

${operations}

Pass several in a UTF-8 file (\`--do ops.txt\`: the analysis to keep and cite) or piped in (\`--do -\`); a study's whole analysis with \`--do other.gazeplotter\`. One on the command line: double quotes outside, single inside, which passes in every shell, Windows PowerShell 5.1 too: \`--do "selection aois Faces = 'Women faces' 'Children faces'"\`.

Rules: exit 0 done, 1 error, 2 something not applied (each listed on stderr) or an empty table. Never add \`--lenient\` to get past a name error: it skips, it does not correct. Times are milliseconds (\`--end 5\` is 5 ms). Drop the \`No_AOI\` and \`Any_Fixation\` rows before summing over AOIs; an empty value is undefined. A Tobii Pro Lab export with an Event column asks where its stimuli come from: \`--prompt tobii-parsing-input=media\` (or \`intervals\`, \`web\`, \`"tobii-parsing-input=markers <start> <end>"\`). To report, keep \`<table>.run.json\` with the study: they hold the version, the hashes of the inputs, and every metric's line.

`

export async function GET() {
  const baseUrl = 'https://gazeplotter.com'

  let md = `# GazePlotter Documentation\n\n`
  md += `> Free, open-source, serverless web app for client-side eye-tracking analysis. Data is processed locally in the browser with absolute privacy (no server uploads). No registration or subscriptions required.\n\n`
  md += `Peer-reviewed. Cite as: Vojtechovska, M., Popelka, S. GazePlotter: An open-source solution for the automatic generation of scarf plots from eye-tracking data. Behav Res 58, 85 (2026). https://doi.org/10.3758/s13428-026-02959-5\n\n`
  md += `Reads Tobii Pro Lab, SMI BeGaze, GazePoint, Pupil Cloud, Varjo and OGAMA exports, generic CSV, and saved .gazeplotter workspaces. Computes AOI dwell time, visits, fixation counts and durations, time to first fixation, transitions, event metrics, recurrence (RQA) and scanpath similarity; plots scarf plots, scanpaths, fixation heatmaps, AOI comparisons, transition matrices and more.\n\n`
  md += CLI_SECTION
  md += `## Documentation\n\n`

  for (const item of SIDEBAR) {
    if ('links' in item) {
      md += `## ${item.title}\n\n`
      for (const link of item.links) {
        const fullUrl = `${baseUrl}${link.href.endsWith('/') ? link.href : `${link.href}/`}`
        md += `- [${link.name}](${fullUrl}): ${link.description || ''}\n`
      }
      md += `\n`
    } else {
      const fullUrl = `${baseUrl}${item.href.endsWith('/') ? item.href : `${item.href}/`}`
      md += `- [${item.name}](${fullUrl}): ${item.description || ''}\n\n`
    }
  }

  return new Response(md.trim(), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  })
}

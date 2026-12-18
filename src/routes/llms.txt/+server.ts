import { agentGuide } from '$lib/cliText'
import { SITE, pageUrl } from '../docs/docsMarkdown'
import { SIDEBAR } from '../docs/sidebarConfig'

export const prerender = true

export function GET() {
  let md = `# GazePlotter\n\n`
  md += `> Free, open-source web app that draws plots and computes metrics from eye-tracking data. Files are read and computed in the browser and are not uploaded; no account or installation.\n\n`
  md += `Reads Tobii Pro Lab, SMI BeGaze, Gazepoint, Pupil Cloud, Varjo and OGAMA exports, any eye tracker as CSV, CSV event files, and saved .gazeplotter studies. Classifies fixations from gaze samples with I-VT or I2MC, or keeps the file's own. AOIs are drawn on pictures and videos, also moving ones; participants form groups by their variables.\n\n`
  md += `Computes AOI dwell time, visits, fixation counts and durations, time to first fixation, saccade and blink metrics, transitions, event metrics, recurrence (RQA) and scanpath similarity. Draws scarf plots, scanpaths, fixation heatmaps, AOI timelines, transition matrices, comparison plots and more; exports figures as SVG, PNG or JPG and metrics as CSV.\n\n`
  md += `It does not record eye movements and computes no statistical tests: the metric tables go to R, jamovi, SPSS or Python.\n\n`
  md += `Cite as: Vojtechovska, M., Popelka, S. GazePlotter: An open-source solution for the automatic generation of scarf plots from eye-tracking data. Behav Res 58, 85 (2026). https://doi.org/10.3758/s13428-026-02959-5\n\n`
  md += `The whole documentation as one markdown text: ${SITE}/llms-full.txt\n\n`
  md += `## Documentation\n\n`
  for (const item of SIDEBAR) {
    const links = 'links' in item ? item.links : [item]
    if ('title' in item) md += `### ${item.title}\n\n`
    for (const link of links) md += `- [${link.name}](${pageUrl(link)}): ${link.description}\n`
    md += `\n`
  }
  // For agents with a shell: written from the command and verb tables, as the command line reads them.
  md += agentGuide()
  return new Response(md.trim(), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}

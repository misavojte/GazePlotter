import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { didYouMean } from '$lib/data/analysis'
import { deriveItemView, itemHighlights } from '$lib/modals/export/export-figures/view'
import { getWorkspaceCanvasExportDimensions } from '$lib/modals/export/shared/helpers'
import { figurePage, figurePng, figureSvg } from '$lib/plots/shared/host/figure'
import { DEFAULT_GRID_CONFIG } from '$lib/workspace/grid/const'
import { type Io, Unmatched, settle } from '../io'
import { cliText } from '../font'
import { load } from '../load'
import type { Values } from '../options'
import { compilePlot, parsePlotLines } from '../plotLine'

/** The white page around a plot, as the export dialog's default. */
const MARGIN = 20

export async function plotCommand(paths: string[], values: Values, io: Io): Promise<void> {
  // `-` prints the SVG; any other name is a file, and one without an extension is an SVG.
  const printed = values.out === '-'
  const out = values.out && !printed && !/\.(svg|png)$/i.test(values.out) ? `${values.out}.svg` : values.out
  const png = !printed && out !== undefined && /\.png$/i.test(out)

  const { engine, unmatched, plotLines } = await load(paths, values, io)
  settle(unmatched, false, io, 'drawn')
  if (plotLines.length === 0)
    throw new Error(`Define a plot: --do "plot scarf stimuli='Map A'" (a line, or a file of lines; help plots lists the types).`)
  const parsed = parsePlotLines(plotLines)
  const results = parsed.plots.map(def => ({ def, result: compilePlot(engine, def) }))
  const problems = [...parsed.problems, ...results.flatMap(c => ('problems' in c.result ? c.result.problems : []))]
  if (problems.length > 0) throw new Unmatched(`could not make the plots, so nothing was drawn:\n${problems.map(p => `  ${p}`).join('\n')}`)

  const compiled = results.flatMap(({ def, result }) => ('item' in result ? [{ name: def.name, item: result.item }] : []))
  const names = compiled.map(c => c.name)
  const chosen = values.plot === undefined ? compiled : compiled.filter(c => c.name === values.plot)
  if (values.plot !== undefined && chosen.length === 0)
    throw new Error(`no plot ${values.plot} in the lines.${didYouMean(values.plot, names)} They define: ${names.join(', ')}.`)
  if (chosen.length !== 1)
    throw new Error(`a figure is one plot: name it with --plot. The lines define: ${names.join(', ')}.`)
  const { item } = chosen[0]

  const view = deriveItemView(engine, item)
  if (!view) throw new Error(`${chosen[0].name} has nothing to draw here.`)
  const { font, text } = cliText()
  const size = getWorkspaceCanvasExportDimensions(item, DEFAULT_GRID_CONFIG, MARGIN)
  // The command line decodes no pictures: a plot on a stimulus draws its data on the stimulus's extent without it.
  if (view.stimulus?.medium) io.stderr(`note: the stimulus has a picture or video, which the command line does not draw; the data are placed as on it\n`)
  const page = figurePage(
    view,
    { ...size, margin: MARGIN, scale: png ? Number(values.dpi) / 96 : 1, highlights: itemHighlights(item) },
    text,
    { pixels: null, footNote: null }
  )
  if (printed) {
    const svg = await figureSvg(page, font)
    return io.stdout(svg.endsWith('\n') ? svg : `${svg}\n`)
  }
  const bytes = png ? await figurePng(page, font) : await figureSvg(page, font)
  const target = resolve(out!)
  await mkdir(dirname(target), { recursive: true }).catch(error => {
    throw new Error(`--out ${values.out}: cannot make its folder (${(error as NodeJS.ErrnoException).code})`)
  })
  await writeFile(target, bytes).catch(error => {
    throw new Error(`${out}: cannot write there (${(error as NodeJS.ErrnoException).code})`)
  })
  io.stderr(`Wrote ${out}\n`)
}

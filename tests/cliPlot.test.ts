import { afterAll, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { main } from '../src/cli/gazeplotter'
import { load } from '../src/cli/load'
import { OPTIONS, type Values } from '../src/cli/options'
import { exportFigure } from '$lib/plots/shared/host/exportFigure'
import { deriveItemView, itemHighlights } from '$lib/modals/export/export-figures/view'
import { DEFAULT_CANVAS_EXPORT_MARGIN, getWorkspaceCanvasExportDimensions } from '$lib/modals/export/shared/helpers'
import { createGridItem } from '$lib/workspace/grid/itemFactory'
import { DEFAULT_GRID_CONFIG } from '$lib/workspace/grid/const'

// The browser fetches the font tables; here the command line's own reader stands in for it.
vi.mock('$lib/render/text/load', async () => ({ loadText: async () => (await import('../src/cli/font')).cliText() }))

const dirs: string[] = []
afterAll(async () => {
  await Promise.all(dirs.map(dir => rm(dir, { recursive: true, force: true })))
})

const GAZE = `Time,Participant,Stimulus,AOI
0,P1,Map_A,Region_1
100,P1,Map_A,Region_1
200,P1,Map_A,Region_2
300,P1,Map_A,
400,P2,Map_A,Region_1
500,P2,Map_A,Region_1
600,P1,Map_B,Region_1
700,P1,Map_B,Region_2
`

const call = async (argv: string[]) => {
  const out: string[] = []
  const err: string[] = []
  const code = await main(argv, { stdout: s => out.push(s), stderr: s => err.push(s) })
  return { code, out: out.join(''), err: err.join('') }
}

/** A study of two stimuli, and a folder to write figures in. */
const made = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-plot-'))
  dirs.push(dir)
  const csv = join(dir, 'gaze.csv')
  await writeFile(csv, GAZE)
  const study = join(dir, 'study.gazeplotter')
  expect((await call(['set', study, csv])).code).toBe(0)
  return { dir, study }
}

const page = () => {
  const { width, height } = getWorkspaceCanvasExportDimensions(createGridItem('scarf'), DEFAULT_GRID_CONFIG, DEFAULT_CANVAS_EXPORT_MARGIN)
  return { width, height }
}
const pngSize = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}
/** The plot command, printing the SVG unless the test names a file. */
const plot = (study: string, ...args: string[]) => call(['plot', study, ...args, ...(args.includes('--out') ? [] : ['--out', '-'])])
const scarf = (study: string, line = "plot scarf stimuli=Map_A", ...more: string[]) => plot(study, '--do', line, ...more)
const names = (svg: string) => [...svg.matchAll(/aria-label="([^"]+)"/g)].map(m => m[1])

describe('plot', () => {
  it('writes an SVG page of the plot size, its kind from the extension', async () => {
    const { dir, study } = await made()
    const file = join(dir, 'scarf.svg')
    expect(await scarf(study, undefined, '--out', file)).toMatchObject({ code: 0 })
    const svg = await readFile(file, 'utf8')
    const { width, height } = page()
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
    expect(svg).toContain(`width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"`)
    expect(svg).toContain('data-role=')
  })

  it('prints the SVG for --out -, and adds .svg to a name without an extension', async () => {
    const { dir, study } = await made()
    const printed = await scarf(study)
    expect(printed.code).toBe(0)
    expect(printed.out.startsWith('<svg ')).toBe(true)
    expect(printed.out.endsWith('</svg>\n')).toBe(true)
    expect((await scarf(study, undefined, '--out', join(dir, 'fig'))).code).toBe(0)
    expect(existsSync(join(dir, 'fig.svg'))).toBe(true)
  })

  it('writes a PNG whose size is the page at the resolution, and an SVG that ignores it', async () => {
    const { dir, study } = await made()
    const { width, height } = page()
    const one = join(dir, 'one.png')
    const two = join(dir, 'two.png')
    expect((await scarf(study, undefined, '--out', one)).code).toBe(0)
    expect((await scarf(study, undefined, '--out', two, '--dpi', '192')).code).toBe(0)
    const bytes = await readFile(one)
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(pngSize(bytes)).toEqual({ width, height })
    expect(pngSize(await readFile(two))).toEqual({ width: width * 2, height: height * 2 })
    expect((await scarf(study, undefined, '--dpi', '600')).out).toBe((await scarf(study, undefined, '--dpi', '96')).out)
  })

  it('draws the same figure as the export dialog', async () => {
    const { study } = await made()
    const cli = await scarf(study)
    const values = Object.fromEntries(Object.entries(OPTIONS).map(([name, option]) => [name, 'default' in option ? option.default : undefined])) as Values
    const { engine } = await load([study], values, { stdout: () => {}, stderr: () => {} })
    const item = createGridItem('scarf', { type: 'scarf', settings: { stimulusId: 0 } })
    const view = deriveItemView(engine, item)
    expect(view).not.toBeNull()
    const blob = await exportFigure(view!, {
      ...getWorkspaceCanvasExportDimensions(item, DEFAULT_GRID_CONFIG, DEFAULT_CANVAS_EXPORT_MARGIN),
      margin: DEFAULT_CANVAS_EXPORT_MARGIN,
      dpi: 300,
      highlights: itemHighlights(item),
      mime: 'image/svg+xml',
      files: engine.files,
    })
    expect(blob.type).toBe('image/svg+xml')
    expect((await blob.text()) + '\n').toBe(cli.out)
  })
})

describe('plot lines', () => {
  it('read keys without case, hyphens or underscores, and a value that is a choice', async () => {
    const { study } = await made()
    const camel = (await scarf(study, 'plot scarf stimuli=Map_A hideNoAoi=true')).out
    expect(camel.length).toBeGreaterThan(0)
    expect((await scarf(study, 'plot scarf stimuli=Map_A hide-no-aoi=true')).out).toBe(camel)
    expect((await scarf(study, 'plot Scarf STIMULUS=Map_A Hide_No_AOI=yes')).out).toBe(camel)
    expect((await scarf(study, 'plot scarf stimuli=Map_A timeline=relative')).out).not.toBe((await scarf(study)).out)
  })

  it('take a participant selection by its name, from lines of the same recipe, and name their plots', async () => {
    const { dir, study } = await made()
    const recipe = join(dir, 'recipe.txt')
    await writeFile(
      recipe,
      ['# the dashboard', 'selection participants Only1 = P1', "plot A = scarf stimuli=Map_A participants=Only1", 'plot B = scarf stimuli=Map_A'].join('\n')
    )
    const both = await plot(study, '--do', recipe)
    expect(both.code).toBe(1)
    expect(both.err).toContain('a figure is one plot: name it with --plot')
    expect(both.err).toContain('A, B')
    const a = await plot(study, '--do', recipe, '--plot', 'A')
    const b = await plot(study, '--do', recipe, '--plot', 'B')
    expect(a.code).toBe(0)
    expect(names(a.out)).toContain('P1')
    expect(names(a.out)).not.toContain('P2')
    expect(names(b.out)).toContain('P2')
    // A variable's group is taken the same way, with nothing saved for it.
    const group = await plot(study, '--do', 'variable Group control = P1', '--do', 'variable Group dyslexia = P2', '--do', "plot scarf stimuli=Map_A participants='Group: control'")
    expect(group.code).toBe(0)
    expect(names(group.out)).toEqual(names(a.out))
    const wrong = await plot(study, '--do', recipe, '--plot', 'C')
    expect(wrong.err).toContain('no plot C in the lines')
    expect(wrong.err).toContain('A, B')
  })

  it('name a plot of the type when it has no name, and the second of a type by a number', async () => {
    const { dir, study } = await made()
    const recipe = join(dir, 'two.txt')
    await writeFile(recipe, ['plot scarf stimuli=Map_A', 'plot scarf stimuli=Map_B'].join('\n'))
    const result = await plot(study, '--do', recipe)
    expect(result.err).toContain('scarf, scarf 2')
    expect((await plot(study, '--do', recipe, '--plot', 'scarf 2')).code).toBe(0)
  })
})

describe('help plots', () => {
  it('lists the types, then a type with its words, values and a line to copy', async () => {
    const list = await call(['help', 'plots'])
    expect(list.out).toContain('scarf')
    expect(list.out).toContain('fixationHeatmap')
    const one = await call(['help', 'plots', 'scarf'])
    expect(one.code).toBe(0)
    expect(one.out).toContain('stimuli')
    expect(one.out).toContain('participants')
    expect(one.out).toContain('absolute | relative | ordinal')
    expect(one.out).toContain("e.g. plot scarf stimuli='<stimulus>' timeline=")
    expect((await call(['help', 'plots', 'scarff'])).err).toContain('Did you mean scarf')
  })
})

describe('plot refuses', () => {
  it('with no plot line, naming the way', async () => {
    const { study } = await made()
    const result = await plot(study)
    expect(result.code).toBe(1)
    expect(result.err).toContain('Define a plot')
  })

  it('a type that is not one, and a key that is not one, with what is near and what is taken', async () => {
    const { study } = await made()
    const type = await scarf(study, 'plot scarff')
    expect(type.code).toBe(2)
    expect(type.err).toContain('no plot scarff')
    expect(type.err).toContain('Did you mean scarf')
    const key = await scarf(study, 'plot scarf stimuli=Map_A timline=relative')
    expect(key.code).toBe(2)
    expect(key.err).toContain('scarf has no key timline')
    expect(key.err).toContain('Did you mean timeline')
    expect(key.err).toContain('It takes:')
  })

  it('a value that is not one of the choices, and one that is not a boolean', async () => {
    const { study } = await made()
    const choice = await scarf(study, 'plot scarf stimuli=Map_A timeline=sideways')
    expect(choice.err).toContain('timeline=sideways: absolute, relative, ordinal')
    expect((await scarf(study, 'plot scarf stimuli=Map_A hideNoAoi=maybe')).err).toContain('true or false')
  })

  it('names that are not in the study, listing the ones that are', async () => {
    const { study } = await made()
    expect((await scarf(study, 'plot scarf')).err).toContain('draws one stimulus')
    expect((await scarf(study, 'plot scarf')).err).toContain('Map_A, Map_B')
    expect((await scarf(study, 'plot scarf stimuli=Map_C')).err).toContain('no stimulus Map_C')
    const none = await scarf(study, 'plot scarf stimuli=Map_A participants=Experts')
    expect(none.err).toContain('no participant selection of that name')
    expect(none.err).toContain('selection participants Experts = P03 P07')
  })

  it('a bad word in a line, all the problems at once, and writes nothing', async () => {
    const { dir, study } = await made()
    const file = join(dir, 'x.svg')
    const result = await scarf(study, "plot scarf stimuli=Map_A timline=relative hideNoAoi=maybe", '--out', file)
    expect(result.code).toBe(2)
    expect(result.err).toContain('timline')
    expect(result.err).toContain('hideNoAoi=maybe')
    expect(existsSync(file)).toBe(false)
  })

  it('plot lines in set, which stores no plots', async () => {
    const { study } = await made()
    const result = await call(['set', study, '--do', 'plot scarf stimuli=Map_A'])
    expect(result.code).toBe(2)
    expect(result.err).toContain('a plot is drawn, not stored in the study')
  })

  it('a figure with no --out, since an SVG on the output would fill a context', async () => {
    const { study } = await made()
    const result = await call(['plot', study, '--do', 'plot scarf stimuli=Map_A'])
    expect(result.code).toBe(1)
    expect(result.err).toContain('--out is needed')
    expect(result.out).toBe('')
  })

  it('an extension that is neither .svg nor .png, and a resolution under 72', async () => {
    const { dir, study } = await made()
    const result = await scarf(study, undefined, '--out', join(dir, 'fig.jpg'), '--dpi', '10')
    expect(result.code).toBe(1)
    expect(result.err).toContain('--out ends in .svg or .png')
    expect(result.err).toContain('--dpi is 72 or more')
    expect(existsSync(join(dir, 'fig.jpg'))).toBe(false)
  })
})

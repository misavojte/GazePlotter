import { test, expect, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { OVERLAPPING, stressFiles, stressTable } from './stress.mjs'
import { samplesFiles } from './samplesStudy.mjs'
import { intervalsFiles } from './intervalsStudy.mjs'
import { framesFiles } from './framesStudy.mjs'
import { REAL_PICTURES, SURFACE_MAPS, sharesStudy, surfacesStudy } from './surfacesStudy.mjs'
import { lintPage } from './layoutRules.mjs'

/**
 * Every Prepare view, and the plots that refuse on overlapping AOIs, on a
 * stress-sized study (e2e/stress.mjs), checked by the layout rules
 * (e2e/layoutRules.mjs) and saved as a screenshot. One page per window
 * size: the study loads once, each view opens from the workspace. A failure
 * lists each finding with the element and its text; the screenshot sits
 * next to the result in node_modules/.playwright.noindex.
 */
test.describe.configure({ mode: 'serial' })

let page: Page

test.beforeAll(async ({ browser }, info) => {
  // Each window size loads its own study: nothing is attached or drawn yet.
  attached.clear()
  drawn = 0
  samplesLoaded = false
  intervalsLoaded = false
  surfacesLoaded = false
  tableAdded = false
  page = await browser.newPage(info.project.use)
  await loadStudy(stressFiles().map(f => ({ ...f, type: 'text/csv' })), /Read stress-gaze\.csv/)
})

/** A fresh app with a study dropped on the workspace, like a user's files; `read` is text the workspace shows once it is in. */
async function loadStudy(files: { name: string; type: string; text: string }[], read: RegExp) {
  await page.goto('/')
  await studyIdle()
  await page.evaluate(files => {
    const transfer = new DataTransfer()
    for (const f of files) transfer.items.add(new File([f.text], f.name, { type: f.type }))
    const target = document.querySelector('.workspace-container')
    if (!target) throw new Error('No workspace to drop on')
    for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }))
  }, files)
  await expect(page.getByText(read).first()).toBeVisible({ timeout: 120_000 })
  await studyIdle()
  await dismissAll()
}

/** Prepare, a full page over the workspace: its list side and its data side (on the grey surface, outside the list's element). */
const libraryPage = () => page.locator('[data-library-page]:visible')

/** The study's identity (the panel's top; a phone's menu button): busy while a load runs. */
const study = () => page.locator('[data-study]')

/** No load running: the study is no longer busy. */
async function studyIdle() {
  await expect(study()).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 })
}

/** Import, Export or a library, from the panel's study view (a phone: from the study menu). */
async function fromStudyMenu(item: string) {
  const inPanel = page.locator('aside.pane').getByRole('button', { name: new RegExp(`^${item}`) }).first()
  if (await inPanel.isVisible()) return inPanel.click()
  await study().click()
  await page.getByRole('menuitem', { name: new RegExp(`^${item}`) }).first().click()
}

/** The plot's settings left by deselecting: the panel returns to the study (a phone's sheet closes). */
async function leaveSettings() {
  // A focused field keeps the first Escape to itself.
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await page.keyboard.press('Escape')
}

/** The Classification page of Eye movements on the synthetic study with samples (loaded once per window size, after the stress study's views). */
let samplesLoaded = false
async function openClassification() {
  if (!samplesLoaded) {
    await loadStudy(samplesFiles(), /^fixations-samples$/)
    samplesLoaded = true
  }
  await openLibrary('Eye movements')
  await libraryPage().getByText('Classification', { exact: true }).first().click()
  await expect(libraryPage().getByText('Eye movements come from').first()).toBeVisible()
  await settled()
}

/** The Classification page with its right side comparing I2MC, authors' values, once the compared side is classified. */
async function compareWithI2mc() {
  await openClassification()
  await showData()
  const dialog = libraryPage()
  const item = page.locator(`[role="menuitem"][data-label="I2MC, authors' values"]`)
  // A press while the right side still fades in lands on the leaving copy: press until the menu shows.
  await expect(async () => {
    await dialog.getByRole('button', { name: 'Compare with', exact: true }).first().click()
    await expect(item).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 20_000 })
  await item.click()
  await expect(dialog.getByRole('columnheader', { name: 'Difference', exact: true })).toBeVisible()
  await expect(dialog.getByRole('cell', { name: 'Classifying', exact: true })).toHaveCount(0, { timeout: 60_000 })
}

/** The synthetic study with intervals (loaded once per window size, after the stress study's views). */
let intervalsLoaded = false
async function intervalsStudy() {
  if (intervalsLoaded) return
  await loadStudy(intervalsFiles(), /Read intervals-gaze\.csv/)
  intervalsLoaded = true
}

/** A plot's settings on a stimulus of the interval study, its Time range section in view. */
async function rangePane(plot: string, stimulus: string, choices: [string, string][] = []) {
  await intervalsStudy()
  await plotSettings(plot, stimulus, choices)
  await rangeInView()
}

/** The Time range section's rows in view. */
async function rangeInView() {
  const start = page.getByRole('button', { name: 'Start source', exact: true }).or(page.getByRole('spinbutton', { name: 'Start time', exact: true })).first()
  await start.scrollIntoViewIfNeeded()
  await settled()
}

/** In the Time range section, `value` picked at the Start or End source: two clicks, End following a lasting event. */
async function pickSource(bound: 'Start' | 'End', value: string) {
  const select = page.getByRole('button', { name: `${bound} source`, exact: true })
  await select.scrollIntoViewIfNeeded()
  await settled()
  await select.click()
  // A long menu has its search box: typed to, as a person would.
  const search = page.getByPlaceholder('Search events')
  if (await search.isVisible()) await search.fill(value)
  // By its label alone: a lasting event's row ends with its typical duration.
  const item = page.locator(`[role="menuitem"][data-label="${value}"]`)
  await item.scrollIntoViewIfNeeded()
  await item.click()
  await settled()
}

/** A bound's shift typed into its number field. */
async function typeShift(bound: 'Start' | 'End', ms: number) {
  const field = page.getByRole('spinbutton', { name: `${bound} shift` }).or(page.getByRole('textbox', { name: `${bound} shift` })).first()
  await field.fill(String(ms))
  await field.press('Enter')
}

/**
 * `plot` on the interval study with Columns: Events, the events of Screen
 * Recording 1, every occurrence, as a user picks them in the Stimuli
 * section; the plot enlarged for its columns, the settings left open.
 */
async function eventColumns(plot: string) {
  await intervalsStudy()
  await plotSettings(plot, null)
  await page.getByRole('radio', { name: 'Events', exact: true }).click()
  await settled()
  // The event columns' stimulus: the last Stimulus field, below the plot's own.
  const only = page.getByRole('button', { name: 'Stimulus', exact: true }).last()
  if ((await only.innerText()).trim() !== 'Screen Recording 1') {
    await only.scrollIntoViewIfNeeded()
    await settled()
    await only.click()
    await menuItem('Screen Recording 1').click()
  }
  // The columns are drawn on the canvas and the header says nothing of them: wait on the pick itself.
  await expect(only).toHaveText('Screen Recording 1', { timeout: 60_000 })
  await settled()
  await enlarge()
}

/** The selected plot made larger from its bottom-right corner, for a figure with many columns and rows. */
async function enlarge() {
  const corner = page.locator('.corner-handle.bottom-right').first()
  if (!(await corner.isVisible())) return
  const box = await corner.boundingBox()
  if (!box) return
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 500, y + 400, { steps: 8 })
  await page.mouse.up()
  // A drag that missed the handle selects text instead: cleared.
  await page.evaluate(() => getSelection()?.removeAllRanges())
  await settled()
}

/**
 * The Metric data export during every Task 3, at its Time range step:
 * opened with Download data from the menu of an AOI Comparison during it,
 * where a plot has a menu (a phone has none: there the range is picked in
 * the step).
 */
async function exportRange() {
  await intervalsStudy()
  await plotSettings('AOI Comparison', 'Screen Recording 1')
  await rangeInView()
  await pickSource('Start', 'Task 3')
  await leaveSettings()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await settled()
  await page.locator('.grid-item').first().click({ button: 'right', position: { x: 40, y: 12 } })
  const download = page.getByRole('menuitem', { name: /^Download data/ }).first()
  const fromPlot = await download.isVisible({ timeout: 2000 }).catch(() => false)
  if (fromPlot) await download.click()
  else {
    await closeAll()
    await fromStudyMenu('Export')
    await page.getByRole('dialog').getByRole('button', { name: /^Metrics…/ }).click()
  }
  const dialog = page.getByRole('dialog').last()
  await dialog.getByRole('button', { name: /^(Change|Go to) Time range/ }).click()
  await settled()
  if (!fromPlot) await pickSource('Start', 'Task 3')
  return dialog
}

/** Every notification dismissed; one leaving moves the others, so each is found afresh. */
async function dismissAll() {
  const dismiss = page.getByRole('button', { name: 'Dismiss notification' })
  await settled()
  // One may leave on its own under the press.
  for (let i = 0; i < 5 && (await dismiss.count()) > 0; i++) await dismiss.first().click({ timeout: 2000 }).catch(() => undefined)
  await expect(dismiss).toHaveCount(0)
}

test.afterAll(async () => {
  await page.close()
})

/**
 * Back to the bare workspace. Closing a dialog takes its history entry back
 * off a moment later (a popstate); wait for it, or it lands on the next
 * menu and closes that.
 */
async function closeAll() {
  for (let i = 0; i < 3 && (await page.getByRole('menu').count()) > 0; i++) await page.keyboard.press('Escape')
  // A dialog opened from another (Export, then one of its files) closes one at a time.
  const close = page.getByRole('button', { name: 'Close dialog' })
  for (let i = 0; i < 3 && (await close.count()) > 0; i++) {
    const popped = page.evaluate(() => new Promise(resolve => {
      addEventListener('popstate', () => resolve(true), { once: true })
      setTimeout(() => resolve(false), 2000)
    }))
    // The top one: the last opened.
    await close.last().click()
    await popped
  }
  // A library is a page over the workspace: up to its list first (a page or a task has no way out), then its Back leaves it (a library opened from another, one at a time).
  const back = page.locator('[data-library-page]:visible [data-back="leave"]')
  for (let i = 0; i < 5 && (await libraryPage().count()) > 0 && (await back.count()) === 0; i++) {
    // On a phone the data side may be in front: its switch goes back to the list first.
    const toList = libraryPage().locator('button.switch.back').first()
    if (await toList.isVisible()) {
      await toList.click()
      await page.waitForTimeout(400)
      continue
    }
    // A task holding typed work keeps Escape for its Cancel: press that.
    // On a phone the list side holding it may be hidden behind the data, and the panel may still be sliding: the click goes to the button wherever it is.
    const cancel = page.locator('[data-library-page]').getByRole('button', { name: 'Cancel', exact: true }).first()
    if ((await cancel.count()) > 0) await cancel.dispatchEvent('click')
    else await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
  }
  // On a phone the list's Back is hidden while the list's own data side is in front.
  const listSide = libraryPage().locator('button.switch.back').first()
  if (await listSide.isVisible()) {
    await listSide.click()
    await page.waitForTimeout(400)
  }
  for (let i = 0; i < 3 && (await back.count()) > 0; i++) {
    const popped = page.evaluate(() => new Promise(resolve => {
      addEventListener('popstate', () => resolve(true), { once: true })
      setTimeout(() => resolve(false), 2000)
    }))
    await back.last().click()
    await popped
  }
  await expect(libraryPage()).toHaveCount(0)
  // A view may leave a plot's settings open (in the panel; on a phone, a sheet over the workspace).
  const settings = page.locator('aside.pane .verbs')
  if ((await settings.count()) || (await page.locator('.sheet-backdrop').count())) {
    await leaveSettings()
    await expect(settings).toHaveCount(0)
  }
  await expect(page.locator('.sheet-backdrop')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

/**
 * Back to the library's list, its find field empty. A library reopens where
 * it was left: a task (Cancel), a page (the place bar's step back), or on
 * a phone its picture side (Back to the list).
 */
async function toList() {
  const dialog = libraryPage()
  const steps = [
    dialog.locator('button.switch.back').first(),
    dialog.getByRole('button', { name: 'Cancel', exact: true }).first(),
    dialog.locator('[data-back="up"]').first(),
  ]
  for (let i = 0; i < 6; i++) {
    let stepped = false
    for (const step of steps) {
      if (!(await step.isVisible())) continue
      await step.click()
      // A step back animates the old controls out; look again only once
      // the motion has settled, or the next click lands on a leaving control.
      await settled()
      stepped = true
      break
    }
    if (!stepped) break
  }
  const find = dialog.getByPlaceholder('Find by name')
  if ((await find.isVisible()) && (await find.inputValue()) !== '') await find.fill('')
}

/** Opens a library at its list; for AOIs and Events on `stimulus` (a name, or 'All stimuli') when given. */
async function openLibrary(label: string, stimulus: string | null = null) {
  await closeAll()
  await fromStudyMenu(label)
  await expect(libraryPage().first()).toBeVisible()
  await toList()
  if (stimulus) {
    await page.getByRole('button', { name: 'Stimulus', exact: true }).click()
    await page.locator('[role="menu"], [role="listbox"]').getByText(stimulus, { exact: true }).click()
  }
}

/** Add a table, from Actions of Participants, before a table is read. */
async function openTableTask() {
  await openLibrary('Participants')
  await page.getByRole('button', { name: 'Actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Add a table…' }).click()
  await expect(libraryPage().getByRole('button', { name: 'Choose a .csv file', exact: true })).toBeVisible()
  await settled()
}

/** Add a table with the stress study's table read, its questions still open. */
async function readStressTable() {
  await openTableTask()
  const { name, text } = stressTable()
  await page.locator('[data-library-page] input[type=file][accept=".csv,.txt,.tsv"]').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) })
  await expect(libraryPage().getByText(`45 rows read from ${name}.`)).toBeVisible()
  await settled()
}

/** The close name of the read table matched: P07 is the seventh participant. */
const matchClose = () => libraryPage().getByText('Match 1 name by its number only', { exact: true }).click()

/** The Participants library at its list, the stress study's table added (once, until `participant values` takes it out). */
let tableAdded = false
async function openVariables() {
  if (tableAdded) return openLibrary('Participants')
  await readStressTable()
  await matchClose()
  await libraryPage().getByRole('button', { name: 'Add to 43 participants', exact: true }).click()
  await expect(libraryPage().getByRole('button', { name: 'Actions', exact: true })).toBeVisible()
  tableAdded = true
  await dismissAll()
}

/** The participants' figure, the pointer off it and off the list: a person or a row under it would be marked. */
async function showFigure() {
  await showData()
  await page.mouse.move(0, 0)
  await settled()
}

/** From the Participants list, a variable's page, opened by its name in the overview. */
async function showVariable(name: string) {
  await showFigure()
  await libraryPage().getByRole('heading', { name, exact: true }).getByRole('button').click()
  await expect(page.locator('section.side').getByRole('button', { name: `Delete ${name}`, exact: true })).toBeAttached()
  await settled()
}

async function openPairing() {
  await openLibrary('Events')
  await page.getByRole('button', { name: 'Actions' }).click()
  await page.getByRole('menuitem', { name: 'Pair start and end events…' }).click()
}

/** Pair start and end events on scenevideo.mp4, the walk start and end picked, its figure showing. */
async function pairOnOneStimulus() {
  await openLibrary('Events', 'scenevideo.mp4')
  await page.getByRole('button', { name: 'Actions' }).click()
  await page.getByRole('menuitem', { name: 'Pair start and end events…' }).click()
  await page.getByText('Pick a start and an end event', { exact: true }).click()
  for (const [field, event] of [['Start event', '01-walk IntervalStart'], ['End event', '01-walk IntervalEnd']]) {
    await page.getByRole('button', { name: field, exact: true }).click()
    await page.locator('[role="menu"], [role="listbox"]').getByText(event, { exact: true }).click()
  }
  await showData()
  await expect(page.getByText('person by person', { exact: false }).first()).toBeVisible()
}

/** A plain light PNG of `w` by `h` (grey, no dependency), the picture outlines are drawn on. */
function plainPng(w: number, h: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (b: Buffer) => {
    let c = 0xffffffff
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(4)
    head.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const tail = Buffer.alloc(4)
    tail.writeUInt32BE(crc(body))
    return Buffer.concat([head, body, tail])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.alloc(1 + w * 3, 0xd8)
  row[0] = 0
  const raw = Buffer.concat(Array.from({ length: h }, () => row))
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

/**
 * A WebM of `seconds` (a grey square sliding over light grey), recorded by
 * the page's own MediaRecorder: no fixture, no encoder. MediaRecorder
 * writes no length, so it is put into the file ({@link withDuration}).
 */
async function recordedVideo(seconds: number): Promise<Buffer> {
  const { base64, ms } = await page.evaluate(async length => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 360
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('No 2D context to record')
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm;codecs=vp8' })
    const chunks: Blob[] = []
    recorder.addEventListener('dataavailable', e => chunks.push(e.data))
    const stopped = new Promise<void>(resolve => recorder.addEventListener('stop', () => resolve()))
    const t0 = performance.now()
    recorder.start()
    await new Promise<void>(resolve => {
      const frame = () => {
        const t = (performance.now() - t0) / 1000
        ctx.fillStyle = '#d8d8d8'
        ctx.fillRect(0, 0, 640, 360)
        ctx.fillStyle = '#8a8a8a'
        ctx.fillRect(40 + (t / length) * 480, 140, 80, 80)
        if (t < length) requestAnimationFrame(frame)
        else resolve()
      }
      frame()
    })
    recorder.stop()
    await stopped
    const elapsed = performance.now() - t0
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
    let text = ''
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return { base64: btoa(text), ms: elapsed }
  }, seconds)
  return withDuration(Buffer.from(base64, 'base64'), ms)
}

/** An EBML variable-size number at `at`: its byte width and value (`marker`: an element ID keeps its length bits). */
function ebmlNumber(buf: Buffer, at: number, marker: boolean): { width: number; value: number } {
  const first = buf[at]
  let width = 1
  while (width < 8 && (first & (0x80 >> (width - 1))) === 0) width++
  let value = marker ? first : first & (0xff >> width)
  for (let i = 1; i < width; i++) value = value * 256 + buf[at + i]
  return { width, value }
}

/** An 8-byte EBML size. */
function ebmlSize(value: number): Buffer {
  const out = Buffer.alloc(8)
  out.writeBigUInt64BE(BigInt(value))
  out[0] = 0x01
  return out
}

/**
 * The WebM with its length (`ms`, in the default 1 ms timecode scale) as a
 * Duration element in its Segment Info. Inserting it moves what follows,
 * so the SeekHead (byte offsets) becomes a Void element of the same size;
 * MediaRecorder writes no Cues. Clusters, of unknown size, are kept as they are.
 */
function withDuration(webm: Buffer, ms: number): Buffer {
  const segment = webm.indexOf(Buffer.from([0x18, 0x53, 0x80, 0x67]))
  if (segment < 0) throw new Error('No Segment in the recording')
  let at = segment + 4
  at += ebmlNumber(webm, at, false).width
  const out: Buffer[] = [webm.subarray(0, at)]
  while (at < webm.length) {
    const id = ebmlNumber(webm, at, true)
    const size = ebmlNumber(webm, at + id.width, false)
    const body = at + id.width + size.width
    const end = body + size.value
    if (id.value === 0x1f43b675) {
      out.push(webm.subarray(at))
      break
    }
    if (id.value === 0x114d9b74) {
      out.push(Buffer.concat([Buffer.from([0xec]), ebmlSize(end - at - 9), Buffer.alloc(end - at - 9)]))
    } else if (id.value === 0x1549a966) {
      const duration = Buffer.alloc(11)
      duration.set([0x44, 0x89, 0x88])
      duration.writeDoubleBE(ms, 3)
      out.push(webm.subarray(at, at + id.width), ebmlSize(size.value + duration.length), webm.subarray(body, end), duration)
    } else {
      out.push(webm.subarray(at, end))
    }
    at = end
  }
  return Buffer.concat(out)
}

/** The stimulus outlines are drawn on, and two of the same picture size it copies to. */
const DRAWN_ON = 'Remote sensing.jpg'
const COPIED_TO = ['S3', 'Cartography visible map with a long stimulus name final version.png']
/** An AOI of the file whose counting rule is opened, once it has an outline. */
const RULED = 'AOI 1'
/** The stimulus a video is attached to, for the video bar. */
const VIDEO_ON = 'scenevideo.mp4'
/** The stimulus whose participants get their own screen recordings, last (it stops being one picture for everyone), and two of them. */
const SCREENS_ON = 'S3'
const SCREEN_OWNERS = ['Recording 1 Participant 1', 'Recording 2 Participant 2']
/** The event channel a saved selection keeps after it is deleted. */
const DELETED_CHANNEL = '20-c-1'
/** Stimuli given media, once per window size (the stress study has none). */
const attached = new Set<string>()
let drawn = 0

/** Attaches a plain picture (or, with `video`, a recorded video) to `stimulus` on its Stimuli page, once. */
async function attach(stimulus: string, video = false) {
  if (attached.has(stimulus)) return
  const file = video
    ? { name: 'scene.webm', mimeType: 'video/webm', buffer: await recordedVideo(3) }
    : { name: 'picture.png', mimeType: 'image/png', buffer: plainPng(1920, 1080) }
  await openLibrary('Stimuli')
  const dialog = libraryPage()
  const side = page.locator('section.side')
  await side.getByText(stimulus, { exact: true }).first().click()
  await expect(side.getByRole('heading', { name: stimulus, exact: true })).toBeVisible()
  // The stimulus page's own Attach link opens the library's one picker.
  const chooser = page.waitForEvent('filechooser')
  await side.getByRole('button', { name: 'Attach picture or video…', exact: true }).click()
  await (await chooser).setFiles(file)
  // The stage comes with the attached file (on a phone it sits on the hidden picture side).
  await expect(dialog.locator('.stage canvas').first()).toBeAttached({ timeout: 30_000 })
  attached.add(stimulus)
}

/** Pictures attached at once by their names, as files added in the Stimuli library. */
async function attachNamed(names: string[]) {
  await openLibrary('Stimuli')
  await page.locator('input[type=file][multiple]').last().setInputFiles(names.map(name => ({ name: `${name}.png`, mimeType: 'image/png', buffer: plainPng(1200, 800) })))
  await page.getByRole('button', { name: `Attach ${names.length}` }).click()
  // The files are read first: leaving before would attach nothing.
  await expect(page.getByRole('button', { name: /^Undo attach/ }).first()).toBeVisible({ timeout: 30_000 })
  await dismissAll()
}

/** The Stimuli library on the study measured on several surfaces, its pictures attached (loaded once per window size). */
let surfacesLoaded = false
async function openSurfaces() {
  if (!surfacesLoaded) {
    await closeAll()
    await page.goto('/')
    await studyIdle()
    await page.evaluate(files => {
      const transfer = new DataTransfer()
      for (const f of files) transfer.items.add(new File([f.text], f.name, { type: f.type }))
      const target = document.querySelector('.workspace-container')
      if (!target) throw new Error('No workspace to drop on')
      for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }))
    }, surfacesStudy())
    await page.getByRole('button', { name: 'Load data', exact: true }).click()
    await studyIdle()
    await dismissAll()
    await attachNamed([...SURFACE_MAPS, ...REAL_PICTURES])
    surfacesLoaded = true
  }
  await openLibrary('Stimuli')
}

/** Opens what a check of the first surface is answered on. */
async function openCheck(label: string) {
  await libraryPage().locator('.check', { hasText: label }).first().click()
  await settled()
}

const screenField = (name: string) => libraryPage().getByRole('spinbutton', { name })

/** A screen typed into the fields: its pixels, its size in cm, and the distance. */
async function typeScreen([widthPx, heightPx]: [string, string], [width, height]: [string, string], distance: string) {
  for (const [name, value] of [['Screen width in pixels', widthPx], ['Screen height in pixels', heightPx], ['Screen width in cm', width], ['Screen height in cm', height], ['Eye distance in cm', distance]]) {
    await screenField(name).fill(value)
    await screenField(name).press('Enter')
  }
}

/** The task for the tablet maps, which were on another screen, at its first step. */
async function openAnotherScreen() {
  await openSurfaces()
  await showData()
  await openCheck('Screen')
  await libraryPage().getByRole('button', { name: 'Some were on another screen…' }).click()
  for (const name of SURFACE_MAPS.slice(-2)) await libraryPage().getByRole('checkbox', { name, exact: true }).check()
}

/** A drawn choice of how pictures were shown; its radio is visually hidden, the label takes the click. */
const placementChoice = (name: string) => libraryPage().locator('label.choice', { hasText: name }).first()

/** On a phone, the picture side of a library (Show stimulus); elsewhere it shows already. */
async function showData() {
  const show = libraryPage().locator('button.switch:not(.back)').first()
  if (!(await show.isVisible())) return
  await show.click()
  // The swap starts a frame after the press; a press during it would land on the moving view.
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  await settled()
}

/**
 * A New AOI ("Drawn box 1", 2, ...: a taken name is refused) on `stimulus`:
 * its picture attached first, the name typed, a box drawn on the stage (on
 * a phone, through Show stimulus and back). Leaves the task open at its
 * Check; returns the AOI's name.
 */
async function drawBox(stimulus = DRAWN_ON): Promise<string> {
  await attach(stimulus, stimulus === VIDEO_ON)
  await openLibrary('Areas of Interest', stimulus)
  const dialog = libraryPage()
  const name = `Drawn box ${++drawn}`
  await dialog.getByRole('button', { name: 'New AOI…' }).click()
  await dialog.getByLabel('Name', { exact: true }).fill(name)
  await page.keyboard.press('Enter')
  await drawOnStage()
  return name
}

/** In a drawing task: Box, then a box dragged across the middle of the stage. Ends at the Check. */
async function drawOnStage() {
  const dialog = libraryPage()
  await dialog.getByText('Box', { exact: true }).click()
  await showData()
  const stage = page.locator('.stage canvas').first()
  await expect(stage).toBeVisible()
  const b = await stage.boundingBox()
  if (!b) throw new Error('No stage to draw on')
  const cx = b.x + b.width / 2
  const cy = b.y + b.height / 2
  const r = Math.min(b.width, b.height) / 6
  await page.mouse.move(cx - r, cy - r * 0.7)
  await page.mouse.down()
  await page.mouse.move(cx + r, cy + r * 0.7, { steps: 6 })
  await page.mouse.up()
  const back = dialog.getByRole('button', { name: /^Back to / }).and(page.locator(':not([data-back="leave"])'))
  if (await back.isVisible()) await back.click()
  // The outline page's angle field, in the list side.
  await expect(page.locator('section.side').getByLabel('Angle / °', { exact: true }).first()).toBeVisible()
}

/** From an AOI's page, its first outline's page. */
async function toOutline() {
  const dialog = libraryPage()
  await expect(dialog.getByText('Outlines on', { exact: false })).toBeVisible()
  await dialog.getByText('Outline 1', { exact: true }).first().click()
  // The outline page's angle field, in the list side.
  await expect(page.locator('section.side').getByLabel('Angle / °', { exact: true }).first()).toBeVisible()
}

/** An AOI's page on {@link DRAWN_ON}, found by name. */
async function openAoi(name: string) {
  await openLibrary('Areas of Interest', DRAWN_ON)
  const dialog = libraryPage()
  const find = dialog.getByPlaceholder('Find by name')
  if (await find.isVisible()) await find.fill(name)
  await dialog.getByText(name, { exact: true }).first().click()
}

/** A drawn box finished (Done lands on its AOI's page), then its outline's page. Returns the AOI's name. */
async function drawnOutline(stimulus = DRAWN_ON): Promise<string> {
  const name = await drawBox(stimulus)
  await libraryPage().getByRole('button', { name: 'Done', exact: true }).click()
  await toOutline()
  return name
}

/** Opens a library's list head and, from it, the item `name` matches (a saved selection, or New selection…). */
async function fromHead(many: string, name: string | RegExp) {
  await libraryPage().getByRole('button', { name: new RegExp(`^All \\d+ ${many}`) }).click()
  await page.getByRole('menuitem', { name }).first().click()
}

/** An event channel's page, found by name on all stimuli. */
async function openChannel(name: string) {
  await openLibrary('Events', 'All stimuli')
  const dialog = libraryPage()
  await dialog.getByPlaceholder('Find by name').fill(name)
  await dialog.getByText(name, { exact: true }).first().click()
  await expect(dialog.getByRole('button', { name: new RegExp(`^Delete ${name}`) })).toBeVisible()
}

/** Once no animation runs. */
async function settled() {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
}

/** In a plot's settings, the select labelled `field` set to `value`. */
async function choose(field: string, value: string) {
  const select = page.locator('aside.pane, [role="dialog"]').getByRole('button', { name: field, exact: true }).first()
  if ((await select.innerText()).trim() === value) return
  // A menu closes when the settings scroll: bring the select into view first.
  await select.scrollIntoViewIfNeeded()
  await settled()
  await select.click()
  await menuItem(value).click()
}

/** The menu item titled `title` (its detail line aside), or `title` with a count at its end. */
function menuItem(title: string) {
  const items = page.getByRole('menuitem')
  return items.filter({ has: page.getByText(title, { exact: true }) }).or(items.filter({ hasText: new RegExp(`^\\s*${title}\\s*\\d+\\s*$`) }))
}

/** A stimulus whose AOIs share no fixation: no outline is drawn or copied on it. */
const CLEAN = COPIED_TO[1]

/**
 * The workspace with one plot (its name in Add plot) on
 * `stimulus` (null for a plot of several stimuli), `choices` made in its
 * settings (a section's title, the value picked in its first select), the
 * settings left open.
 */
async function plotSettings(plot: string, stimulus: string | null, choices: [string, string][] = []) {
  await closeAll()
  await settled()
  // Select all and remove, from the workspace's own keys (a focused header button would take them).
  await page.locator('.workspace-container').click({ position: { x: 5, y: 5 } })
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await expect(page.locator('.grid-item')).toHaveCount(0)
  await page.getByRole('button', { name: /^Add plot/ }).click()
  await menuItem(plot).click()
  // A phone opens the settings on request; a desktop with the plot.
  const edit = page.getByRole('button', { name: 'Edit plot settings' })
  if (await edit.isVisible()) await edit.click()
  // The settings slide in; a menu opened meanwhile closes again.
  await settled()
  const picks: [string, string][] = stimulus === null ? choices : [['Stimulus', stimulus], ...choices]
  for (const [section, value] of picks) await choose(section, value)
}

/** {@link plotSettings} and any further `edit`, then the settings closed and the plot zoomed to fit. */
async function plotOn(plot: string, stimulus: string | null, choices: [string, string][] = [], edit?: () => Promise<void>) {
  await plotSettings(plot, stimulus, choices)
  if (edit) await edit()
  await leaveSettings()
  // Fit measures the frame as it is: wait until the settings have slid away.
  await settled()
  await page.keyboard.press('Shift+Digit1')
  await dismissAll()
  // The stimulus name is drawn on the plot's canvas, so the drawn plot itself is what to wait for.
  await expect(page.locator('.grid-item').getByRole('img').first()).toBeVisible()
}

/** The TTFF switch's name in the metric settings. */
const FROM_VISIBLE = 'From when the AOI is visible'

/** The metric settings dialog (on a phone it opens over the plot settings sheet, a dialog too). */
const metricSettings = () => page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Save changes', exact: true }) })

/**
 * A plot on `stimulus`, the settings of `metric` open from the Metric
 * select's Edit; the plot draws it when `pick`, else keeps its own metric
 * (a metric too slow to compute on the stress study is only edited).
 */
async function editMetric(plot: string, stimulus: string | null, metric: string, pick = true) {
  await plotSettings(plot, stimulus, pick ? [['Metric', metric]] : [])
  const select = page.locator('aside.pane, [role="dialog"]').getByRole('button', { name: 'Metric', exact: true }).first()
  // A menu closes when the settings scroll: bring the select into view first.
  await select.scrollIntoViewIfNeeded()
  await settled()
  await select.click()
  // The row's Edit shows on hover (always on touch).
  await settled()
  await menuItem(metric).first().hover()
  await page.getByRole('button', { name: `Edit ${metric}`, exact: true }).first().click()
  await expect(metricSettings()).toBeVisible()
  await settled()
}

/** An AOI Comparison of Time to first fixation, its metric's settings open. */
async function configureTtff() {
  await editMetric('AOI Comparison', CLEAN, 'Time to first fixation')
  await expect(metricSettings().getByText(FROM_VISIBLE, { exact: true })).toBeVisible()
}

/** The setting both sequence metrics and the ScanGraph export share. */
const NO_AOI_SETTING = 'Fixations in no AOI'

/** In a metric's settings, the Fixations in no AOI select opened: its options listed. */
async function noAoiOptions(metric: string, plot: string, stimulus: string | null, pick = true) {
  await editMetric(plot, stimulus, metric, pick)
  const field = metricSettings().locator('.param').filter({ hasText: NO_AOI_SETTING })
  const select = field.locator('button[aria-haspopup="listbox"]').first()
  await select.scrollIntoViewIfNeeded()
  await settled()
  await select.click()
  await expect(menuItem('Skip')).toBeVisible()
}

/** The ScanGraph export on {@link DRAWN_ON} (a picture attached), the step titled `step` open. */
async function scangraphStep(step: RegExp) {
  await attach(DRAWN_ON)
  await closeAll()
  await fromStudyMenu('Export')
  await page.getByRole('dialog').getByRole('button', { name: /^Scanpaths for ScanGraph…/ }).click()
  const dialog = page.getByRole('dialog').last()
  await dialog.getByRole('button', { name: /^(Change|Go to) Stimulus/ }).click()
  await dialog.locator('.step-work button[aria-haspopup="listbox"]').first().click()
  await menuItem(DRAWN_ON).click()
  await dialog.getByRole('button', { name: step }).click()
  await settled()
  return dialog
}

/** The Fixations in no AOI select of the plot settings, its menu opened; the options it lists, in order. */
async function paneNoAoiOptions(): Promise<string[]> {
  const select = page.getByLabel(NO_AOI_SETTING, { exact: true }).first()
  await select.scrollIntoViewIfNeeded()
  await settled()
  await select.click()
  await expect(menuItem('Skip')).toBeVisible()
  return (await page.getByRole('menuitem').allInnerTexts()).map(t => t.trim())
}

/**
 * Two Recurrence Plots by AOI, one on {@link DRAWN_ON} (a picture) and one
 * on {@link CLEAN} (no picture yet), the one on the picture made last, its
 * settings open (a desktop: a phone hides Add plot under a plot).
 */
async function twoRecurrencePlots() {
  if (attached.has(CLEAN)) throw new Error(`${CLEAN} has a picture already`)
  await attach(DRAWN_ON)
  await plotOn('Recurrence Plot', CLEAN, [['Recurrence', 'AOI']])
  await page.getByRole('button', { name: /^Add plot/ }).click()
  await menuItem('Recurrence Plot').click()
  await settled()
  await choose('Stimulus', DRAWN_ON)
  await choose('Recurrence', 'AOI')
}

/** Transition matrix, scanpath similarity, recurrence by AOI and the stacked AOI stream: they refuse on overlap and draw on a clean stimulus. */
const sequencePlots: { name: string; plot: string; choices?: [string, string][] }[] = [
  { name: 'transition matrix', plot: 'Transition Matrix' },
  { name: 'scanpath similarity', plot: 'Scanpath Similarity' },
  { name: 'recurrence aoi', plot: 'Recurrence Plot', choices: [['Recurrence', 'AOI']] },
  { name: 'aoi stream', plot: 'AOI Timeline' },
]

/** `after`: puts back what the view changed, once its screenshot is taken. */
const views: { name: string; go: () => Promise<void>; after?: () => Promise<void> }[] = [
  { name: 'workspace', go: closeAll },
  {
    name: 'add plot menu',
    go: async () => {
      await closeAll()
      await page.getByRole('button', { name: /^Add plot/ }).click()
      await expect(menuItem('Scarf Plot')).toBeVisible()
    },
  },
  {
    name: 'metric library add',
    go: async () => {
      await plotSettings('AOI Comparison', CLEAN)
      await page.getByRole('button', { name: 'Edit metric library' }).first().click()
      await page.getByRole('button', { name: 'Add metric', exact: true }).click()
      await settled()
    },
  },
  {
    name: 'import',
    go: async () => {
      await closeAll()
      await fromStudyMenu('Import')
      await expect(page.getByRole('dialog')).toBeVisible()
    },
  },
  {
    name: 'import details',
    go: async () => {
      await closeAll()
      await fromStudyMenu('Import')
      await page.getByText(/^Current data:/).click()
      await page.getByRole('button', { name: 'Open', exact: true }).click()
    },
  },
  { name: 'stimuli', go: () => openLibrary('Stimuli') },
  { name: 'aois', go: () => openLibrary('Areas of Interest') },
  { name: 'participants', go: () => openLibrary('Participants') },
  {
    name: 'participant',
    go: async () => {
      await openLibrary('Participants')
      await page.getByText('Recording 3 Participant 3', { exact: true }).first().click()
      // The list slides out under the page: check the page once it has.
      await settled()
    },
  },
  {
    // Nothing is known about anybody yet: the way to add a table, and who was recorded on what.
    name: 'participants no variables',
    go: async () => {
      await openLibrary('Participants')
      await showFigure()
      await expect(libraryPage().getByRole('button', { name: 'Add a table…', exact: true })).toBeVisible()
    },
  },
  { name: 'table choose', go: openTableTask },
  {
    // A close name, a name for nobody, a code for no value, a text among numbers, a column that differs.
    name: 'table questions',
    go: async () => {
      await readStressTable()
      await expect(libraryPage().getByText('Read -99 as no value (3 times)', { exact: true })).toBeVisible()
    },
  },
  {
    // Which row goes to whom, the close name matched.
    name: 'table figure',
    go: async () => {
      await readStressTable()
      await matchClose()
      await showFigure()
      await expect(libraryPage().getByText('43 of 45 participants get values. Nothing has changed yet.')).toBeVisible()
    },
  },
  {
    name: 'participants variables',
    go: async () => {
      await openVariables()
      await showFigure()
      await expect(libraryPage().getByRole('heading', { name: 'Who took part' })).toBeVisible()
    },
  },
  {
    // The list and the overview narrowed to one value, from the list's menu.
    name: 'participants narrowed',
    go: async () => {
      await openVariables()
      await libraryPage().getByRole('button', { name: /^All 45 participants/ }).click()
      await page.getByRole('menuitemradio', { name: /^Control/ }).or(page.getByRole('menuitem', { name: /^Control/ })).first().click()
      await expect(libraryPage().getByRole('button', { name: 'Group: Control, 14' })).toBeVisible()
      await settled()
    },
    // Back to everyone: the next view opens on the whole list.
    after: async () => {
      await libraryPage().getByRole('button', { name: 'Group: Control, 14' }).click()
      await page.locator('[role^="menuitem"]', { hasText: 'All 45 participants' }).first().click()
      await settled()
    },
  },
  {
    // A value's row pressed: its people marked in every row, and named.
    name: 'value pressed',
    go: async () => {
      await openVariables()
      await showFigure()
      await libraryPage().getByRole('button', { name: 'Control, 14 participants', exact: true }).click()
      await expect(libraryPage().getByRole('button', { name: /^\d+ more$/ })).toBeVisible()
    },
  },
  {
    // Its groups, in colour, in every other variable.
    name: 'variable groups',
    go: async () => {
      await openVariables()
      await showVariable('Group')
      await showFigure()
      await expect(libraryPage().getByRole('heading', { name: 'Group and the other variables' })).toBeVisible()
    },
  },
  {
    // Numbers on one scale, and everyone in order.
    name: 'variable number',
    go: async () => {
      await openVariables()
      await showVariable('Score')
      await showFigure()
      await expect(libraryPage().getByText(/^Each dot is one participant, placed/)).toBeVisible()
    },
  },
  {
    // The groups in a plot's Participants field, with how many are in each.
    name: 'plot participants menu',
    go: async () => {
      await openVariables()
      await plotSettings('AOI Comparison', CLEAN)
      const field = page.locator('aside.pane, [role="dialog"]').getByRole('button', { name: 'Participants', exact: true }).first()
      await field.scrollIntoViewIfNeeded()
      await settled()
      await field.click()
      await expect(menuItem('Group: Control')).toBeVisible()
      await settled()
    },
  },
  {
    // One group in each of two plots, on one value axis.
    name: 'plot groups side by side',
    go: async () => {
      await openVariables()
      await plotOn('Stimulus Comparison', null, [['Participants', 'Group: Control']], async () => {
        await page.keyboard.press('ControlOrMeta+d')
        await settled()
        await choose('Participants', 'Group: Dyslexia')
      })
      await expect(page.locator('.grid-item')).toHaveCount(2)
    },
  },
  {
    // The groups as chips of the participants step.
    name: 'export participants groups',
    go: async () => {
      await openVariables()
      await closeAll()
      await fromStudyMenu('Export')
      await page.getByRole('dialog').getByRole('button', { name: /^Metrics…/ }).click()
      const dialog = page.getByRole('dialog').last()
      await dialog.getByRole('button', { name: /^(Change|Go to) Participants/ }).click()
      await expect(dialog.getByRole('button', { name: 'Group: Control', exact: true })).toBeVisible()
      await settled()
    },
  },
  {
    // A field for each variable; the one value that is not a number says so.
    name: 'participant values',
    go: async () => {
      await openVariables()
      await page.locator('section.side').getByText('Recording 5 Participant 5', { exact: true }).first().click()
      await expect(libraryPage().getByText('not a number', { exact: true })).toBeVisible()
      await settled()
    },
    // The variables (every column but the names and the one not added) deleted one by one: the views after these see the study as it was.
    after: async () => {
      await openVariables()
      for (const name of stressTable().text.split('\n')[0].split(',').slice(1, -1)) {
        await showVariable(name)
        // On a phone the page may lie behind the figure: the click goes to the button wherever it is.
        await page.locator('section.side').getByRole('button', { name: `Delete ${name}`, exact: true }).dispatchEvent('click')
        await expect(libraryPage().getByRole('heading', { name, exact: true })).toHaveCount(0)
        await page.getByRole('button', { name: 'Dismiss notification' }).first().click()
      }
      await dismissAll()
      tableAdded = false
    },
  },
  { name: 'eye movements', go: () => openLibrary('Eye movements') },
  {
    // The stress study has no gaze samples: each method one disabled row, and what GazePlotter could do.
    name: 'eye movements classification no samples',
    go: async () => {
      await openLibrary('Eye movements')
      await libraryPage().getByText('Classification', { exact: true }).first().click()
      await expect(libraryPage().getByText('What GazePlotter can do').first()).toBeVisible()
      await settled()
    },
  },
  {
    // A plot that reads fixations names who classified them in its Eye movements section.
    name: 'plot pane classified by',
    go: async () => {
      await plotSettings('Scarf Plot', CLEAN)
      const fact = page.locator('aside.pane, [role="dialog"]').getByText('Classification', { exact: true }).first()
      await fact.scrollIntoViewIfNeeded()
      await expect(fact).toBeVisible()
      await settled()
    },
  },
  {
    name: 'eye movement type',
    go: async () => {
      await openLibrary('Eye movements')
      // The row in the list: the figure's table names the type too.
      await page.locator('section.side').getByText('Fixation', { exact: true }).first().click()
    },
  },
  {
    // Rename several on the stimuli: the pattern's gaps, each name split into what they caught, and what it becomes.
    name: 'stimuli rename',
    go: async () => {
      await openLibrary('Stimuli')
      await page.getByRole('button', { name: 'Actions' }).click()
      await page.getByRole('menuitem', { name: 'Rename several…' }).click()
      await page.getByRole('textbox', { name: 'Names like' }).fill('*.*')
      await page.getByRole('textbox', { name: 'Change to' }).fill('$1')
      await showData()
      await expect(page.getByText('How the pattern reads each name')).toBeVisible()
    },
  },
  { name: 'events all stimuli', go: () => openLibrary('Events', 'All stimuli') },
  {
    name: 'events all stimuli scrolled',
    go: async () => {
      await openLibrary('Events', 'All stimuli')
      await page.getByText('01-a-0', { exact: true }).first().hover()
      await page.mouse.wheel(0, 300)
    },
  },
  { name: 'events one stimulus', go: () => openLibrary('Events', 'scenevideo.mp4') },
  {
    name: 'events one stimulus scrolled',
    go: async () => {
      await openLibrary('Events', 'scenevideo.mp4')
      await page.getByText('01-a-0', { exact: true }).first().hover()
      await page.mouse.wheel(0, 300)
    },
  },
  {
    name: 'events channel',
    go: async () => {
      await openLibrary('Events')
      await page.getByPlaceholder('Find by name').fill('walk IntervalEnd')
      // The row in the list: the right side's lanes name the same event.
      await page.locator('section.side').getByText('01-walk IntervalEnd', { exact: true }).first().click()
    },
  },
  { name: 'events pair task', go: openPairing },
  {
    // One stimulus, on the first step: the worked example, at rest.
    name: 'events pair example',
    go: async () => {
      await openLibrary('Events', 'scenevideo.mp4')
      await page.getByRole('button', { name: 'Actions' }).click()
      await page.getByRole('menuitem', { name: 'Pair start and end events…' }).click()
      await showData()
      await expect(page.getByText('A start and its end become one', { exact: false })).toBeVisible()
      // The example builds itself once in 2.8 s; the check reads its resting frame.
      await page.waitForTimeout(3000)
    },
  },
  {
    // A start and an end picked: the new event person by person.
    name: 'events pair one stimulus',
    go: pairOnOneStimulus,
  },
  {
    // Paired by how the names end, on the stimulus some of whose marks pair with nothing: the errors step.
    name: 'events pair why',
    go: async () => {
      await openLibrary('Events', 'All stimuli')
      await page.getByRole('button', { name: 'Actions' }).click()
      await page.getByRole('menuitem', { name: 'Pair start and end events…' }).click()
      await page.getByText('By how their names end', { exact: true }).click()
      await showData()
      await libraryPage().locator('button').filter({ hasText: /[0-9]+ left out/ }).first().click()
      await settled()
      if (await page.locator('button.switch.back').isVisible()) await page.locator('button.switch.back').click()
      await page.getByText('Pairs with errors', { exact: true }).click()
      await settled()
      await showData()
      await expect(page.getByText(/need.? a look/).first()).toBeVisible()
    },
  },
  {
    name: 'events pair pick',
    go: async () => {
      await openPairing()
      await page.getByText('Pick a start and an end event', { exact: true }).click()
    },
  },
  {
    // No stimulus has a picture yet: the choice is Keep or Skip, never one about Outside the stimulus.
    name: 'metric settings transitions',
    go: async () => {
      if (attached.size > 0) throw new Error('A stimulus has media already')
      await noAoiOptions('Transitions', 'Transition Matrix', CLEAN)
      await expect(menuItem('Keep')).toBeVisible()
      await expect(menuItem('Skip Outside the stimulus')).toHaveCount(0)
    },
  },
  {
    name: 'attach empty',
    go: async () => {
      // A stimulus with nothing attached yet: S3 gets its picture only later, in 'aoi copy pick'.
      if (attached.has(COPIED_TO[0])) throw new Error(`${COPIED_TO[0]} has a picture already`)
      await openLibrary('Stimuli')
      await libraryPage().getByText(COPIED_TO[0], { exact: true }).first().click()
      await showData()
      await expect(libraryPage().getByRole('button', { name: "Each participant's own video" })).toBeVisible()
    },
  },
  {
    // The first picture: fixations off it now count as Outside the stimulus, said with Undo.
    name: 'stimulus attach',
    go: async () => {
      await attach(DRAWN_ON)
      await expect(page.getByRole('status').getByText(/^Fixations off the picture or video now count as Outside the stimulus, not /)).toBeVisible()
    },
  },
  {
    name: 'stimulus page',
    go: async () => {
      await attach(DRAWN_ON)
      await openLibrary('Stimuli')
      await libraryPage().getByText(DRAWN_ON, { exact: true }).first().click()
      await showData()
      await expect(page.locator('.stage canvas').first()).toBeVisible()
    },
  },
  {
    // How the picture was shown: the choices with their drawings, on the stimulus's page.
    name: 'stimulus placement',
    go: async () => {
      await attach(DRAWN_ON)
      await openLibrary('Stimuli')
      await libraryPage().getByText(DRAWN_ON, { exact: true }).first().click()
      const choice = placementChoice('It moved, or not known')
      await choice.scrollIntoViewIfNeeded()
      await expect(choice).toBeVisible()
    },
  },
  {
    // A check's page, from the data side: on a phone it must land on the fields, not stay on the data side.
    name: 'stimuli check to fields',
    go: async () => {
      await attach(DRAWN_ON)
      await openLibrary('Stimuli')
      await showData()
      await openCheck('Screen')
      await expect(screenField('Screen width in pixels')).toBeVisible()
    },
  },
  {
    // A tile's page, from the data side: on a phone its own side comes forward.
    name: 'stimuli tile to page',
    go: async () => {
      await attach(DRAWN_ON)
      await openLibrary('Stimuli')
      await showData()
      await page.locator(`[data-stimulus] button`).nth(1).click()
      await settled()
      await expect(page.locator('section.side').getByRole('textbox', { name: 'Name' }).first()).toBeVisible()
    },
  },
  {
    // Join several on the stimuli: the picked ones as tiles joined into the one they become, and who saw more than one.
    name: 'stimuli join',
    go: async () => {
      await attach(DRAWN_ON)
      await openLibrary('Stimuli')
      await page.getByRole('button', { name: 'Actions' }).click()
      await page.getByRole('menuitem', { name: 'Join several…' }).click()
      const dialog = libraryPage()
      for (const name of [DRAWN_ON, SCREENS_ON]) await dialog.getByRole('checkbox', { name, exact: true }).check()
      await dialog.getByRole('button', { name: 'Next', exact: true }).click()
      // The radio is visually hidden: its label takes the click.
      const radio = dialog.getByRole('radio', { name: SCREENS_ON, exact: true })
      await page.locator(`label[for="${await radio.getAttribute('id')}"]`).click()
      await showData()
      await expect(page.getByText('Two stimuli become one', { exact: true })).toBeVisible()
    },
  },
  {
    // Before any AOI is drawn there: both plots selected, one recording with a picture. The
    // third choice shows, and for the recording without one a line says it works as Keep
    // there. A phone edits one plot at a time: the one on the picture, its three choices.
    name: 'plot recurrence aoi media',
    go: async () => {
      if (test.info().project.name === 'phone') {
        await attach(DRAWN_ON)
        await plotSettings('Recurrence Plot', DRAWN_ON, [['Recurrence', 'AOI']])
        expect(await paneNoAoiOptions()).toEqual(['Keep', 'Skip Outside the stimulus', 'Skip'])
        return
      }
      await twoRecurrencePlots()
      await page.keyboard.press('Escape')
      await settled()
      await page.locator('.workspace-container').click({ position: { x: 5, y: 5 } })
      await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
      await page.keyboard.press('ControlOrMeta+a')
      await expect(page.getByText('2 plots selected', { exact: true })).toBeVisible()
      await settled()
      expect(await paneNoAoiOptions()).toEqual(['Keep', 'Skip Outside the stimulus', 'Skip'])
      await menuItem('Skip Outside the stimulus').click()
      const line = page.getByText(/^On some of these recordings there is no picture or video of known size; there Skip Outside the stimulus works as Keep\.$/)
      await line.scrollIntoViewIfNeeded()
      await settled()
      await expect(line).toBeInViewport()
    },
  },
  {
    // After 'plot recurrence aoi media': the plot on the recording without a picture alone,
    // its saved Skip Outside the stimulus still listed, with the line that it works as Keep.
    // On a phone that plot never held it: Keep and Skip.
    name: 'plot recurrence aoi held',
    go: async () => {
      if (test.info().project.name === 'phone') {
        await plotSettings('Recurrence Plot', CLEAN, [['Recurrence', 'AOI']])
        expect(await paneNoAoiOptions()).toEqual(['Keep', 'Skip'])
        return
      }
      await page.keyboard.press('Escape')
      await settled()
      // From the study's list of plots: the figure names its stimulus in its drawing alone.
      await page.getByRole('button', { name: `Recurrence Plot ${CLEAN}` }).click()
      await settled()
      expect(await paneNoAoiOptions()).toEqual(['Keep', 'Skip Outside the stimulus', 'Skip'])
      await page.keyboard.press('Escape')
      const line = page.getByText('This recording has no picture or video of known size, so Skip Outside the stimulus works as Keep here.', { exact: true })
      await line.scrollIntoViewIfNeeded()
      await settled()
      await expect(line).toBeInViewport()
    },
  },
  {
    name: 'aoi drawing check',
    go: async () => {
      await drawBox()
      // The Check unfolds (its work fades in): look once it has.
      await settled()
    },
  },
  { name: 'aoi outline page', go: () => drawnOutline().then(() => {}) },
  {
    // A stimulus now has a picture: the third choice shows.
    name: 'metric settings rqa',
    go: async () => {
      await noAoiOptions('Recurrence rate', 'Stimulus Comparison', null, false)
      await expect(menuItem('Skip Outside the stimulus')).toBeVisible()
    },
  },
  {
    name: 'aoi counted by',
    go: async () => {
      // The rule is a choice only for an AOI with marks in the file and an outline: AOI 1 gets one on its page.
      await attach(DRAWN_ON)
      await openAoi(RULED)
      const dialog = libraryPage()
      await dialog.getByRole('button', { name: new RegExp(`^(Add outline|Draw ${RULED} on )`) }).click()
      await drawOnStage()
      await dialog.getByRole('button', { name: 'Done', exact: true }).click()
      await toOutline()
      await dialog.getByRole('button', { name: 'Counted by', exact: true }).click()
      await expect(dialog.getByRole('radiogroup', { name: /^Counted by, for / })).toBeVisible()
    },
  },
  {
    name: 'aoi copy pick',
    go: async () => {
      // A first copy to S3, so the second shows it greyed as Already there.
      for (const stimulus of COPIED_TO) await attach(stimulus)
      const name = await drawnOutline()
      const dialog = libraryPage()
      await dialog.getByRole('button', { name: /^Copy to other stimuli/ }).click()
      await dialog.locator('.step-work').getByText(COPIED_TO[0], { exact: true }).click()
      await dialog.getByRole('button', { name: 'Next', exact: true }).click()
      await dialog.getByRole('button', { name: /^Copy to 1 / }).click()
      await openAoi(name)
      await toOutline()
      await dialog.getByRole('button', { name: /^Copy to other stimuli/ }).click()
      await expect(dialog.locator('.step-work').getByText('Already there', { exact: true })).toBeVisible()
    },
  },
  {
    name: 'aoi move check',
    go: async () => {
      await drawnOutline()
      const dialog = libraryPage()
      await dialog.getByRole('button', { name: /^Move…/ }).click()
      // The first choice is a new AOI of its own; the second, the first other AOI. Picking moves on to the Check.
      await dialog.locator('.step-work label.list-label').nth(1).click()
      await expect(dialog.getByRole('group', { name: /^From: / })).toBeVisible()
    },
  },
  {
    name: 'aoi video bar',
    go: async () => {
      // On a video: a keyframe at 1 s and 2 s (the outline moves between them), hidden from 2.5 s (a trimmed bar).
      await drawnOutline(VIDEO_ON)
      await showData()
      const bar = libraryPage().locator('.video').first()
      const seek = async (time: string) => {
        const field = bar.getByRole('textbox', { name: 'Time' })
        await field.fill(time)
        await field.press('Enter')
      }
      await seek('1')
      await bar.locator('button', { hasText: 'Add keyframe' }).click()
      await seek('2')
      await bar.locator('button', { hasText: 'Add keyframe' }).click()
      await seek('2.5')
      await bar.locator('button', { hasText: 'Hide from here' }).click()
      await seek('1.5')
      await expect(bar.locator('.key').first()).toBeVisible()
    },
  },
  {
    name: 'events delete check',
    go: async () => {
      await openChannel('19-b-0')
      await libraryPage().getByRole('button', { name: /^Delete 19-b-0/ }).click()
      await expect(libraryPage().getByText('Check and delete', { exact: true })).toBeVisible()
    },
  },
  {
    name: 'selection change members',
    go: async () => {
      // A saved selection of one channel, then the channel deleted: the selection keeps its name, greyed.
      const dialog = libraryPage()
      await openLibrary('Events', 'All stimuli')
      await fromHead('events', 'New selection…')
      await dialog.locator('.step-work').getByText(DELETED_CHANNEL, { exact: true }).click()
      await dialog.getByRole('button', { name: 'Next', exact: true }).click()
      await dialog.getByRole('button', { name: 'Create', exact: true }).click()
      await expect(dialog.getByRole('button', { name: 'Change members…' })).toBeVisible()
      await openChannel(DELETED_CHANNEL)
      await dialog.getByRole('button', { name: new RegExp(`^Delete ${DELETED_CHANNEL}`) }).click()
      await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
      await openLibrary('Events', 'All stimuli')
      await fromHead('events', /^Selection \d/)
      await dialog.getByRole('button', { name: 'Change members…' }).click()
      const absent = dialog.locator('.step-work').getByText('Not in this study', { exact: true })
      await absent.scrollIntoViewIfNeeded()
      await expect(absent).toBeVisible()
    },
  },
  ...sequencePlots.flatMap(({ name, plot, choices }) => [
    { name: `plot ${name} overlap`, go: () => plotOn(plot, OVERLAPPING, choices) },
    { name: `plot ${name}`, go: () => plotOn(plot, CLEAN, choices) },
  ]),
  // A marginal plot draws on overlap: each AOI counts its own fixations. Without
  // the event lanes, which take more height than a new plot has.
  { name: 'plot scarf overlap', go: () => plotOn('Scarf Plot', OVERLAPPING, [['Events', 'No events']]) },
  // On a stimulus with a picture: Outside the stimulus is an entry beside No AOI.
  { name: 'plot scarf picture', go: () => plotOn('Scarf Plot', DRAWN_ON, [['Events', 'No events']]) },
  // During every occurrence of Task: rows on covered time, joins ticked, said on the axis.
  ...['Scarf Plot', 'AOI Timeline', 'Metric Timeline', 'Recurrence Plot', 'Fixation Heatmap'].map(plot => ({
    name: `plot ${plot.toLowerCase()} during every`,
    go: () =>
      // The scarf without its event lanes, which take more height than a new plot has.
      plotOn(plot, CLEAN, plot === 'Scarf Plot' ? [['Events', 'No events']] : [], async () => {
        // Start, Task: End follows, every occurrence.
        await pickSource('Start', 'Task')
      }),
  })),
  { name: 'metric settings ttff', go: configureTtff },
  {
    name: 'metric ttff from aoi visible',
    go: async () => {
      // The switch turned on and saved: the Metric select's parameters line carries it.
      await configureTtff()
      const dialog = metricSettings()
      await dialog.getByRole('checkbox', { name: FROM_VISIBLE, exact: true }).check()
      await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
      await expect(metricSettings()).toHaveCount(0)
      const chip = page.getByText(/from AOI visible/).first()
      await chip.scrollIntoViewIfNeeded()
      await settled()
      await expect(chip).toBeVisible()
    },
  },
  {
    // After 'stimulus page' attached a picture: the sublabel names Outside the stimulus too.
    name: 'export metrics aois only',
    go: async () => {
      await closeAll()
      await fromStudyMenu('Export')
      await page.getByRole('dialog').getByRole('button', { name: /^Metrics…/ }).click()
      const dialog = page.getByRole('dialog').last()
      await dialog.getByRole('button', { name: /^(Change|Go to) AOIs/ }).click()
      const only = dialog.getByRole('checkbox', { name: 'AOIs only' })
      await only.check()
      const sublabel = dialog.getByText(/^Leaves out the /)
      await sublabel.scrollIntoViewIfNeeded()
      await settled()
      await expect(sublabel).toBeInViewport()
    },
  },
  {
    // On a stimulus with a picture: three choices, the default Skip Outside the stimulus.
    name: 'export scangraph no aoi',
    go: async () => {
      const dialog = await scangraphStep(/^(Change|Go to) Fixations in no AOI/)
      await expect(dialog.getByRole('radio', { name: 'Skip Outside the stimulus' })).toBeChecked()
    },
  },
  {
    name: 'export scangraph check',
    go: async () => {
      const dialog = await scangraphStep(/^(Change|Go to) Check and export/)
      await expect(dialog.getByText(/is written as -; fixations off the picture or video are left out\.$/)).toBeVisible()
    },
  },
  {
    // AOIs only on a count of transitions that keeps fixations in no AOI: the values still count them, said under the metric.
    name: 'plot transition matrix aois only',
    go: async () => {
      await plotSettings('Transition Matrix', CLEAN)
      const only = page.getByRole('checkbox', { name: 'AOIs only' }).first()
      await only.scrollIntoViewIfNeeded()
      await only.check()
      const info = page.getByText(/^Hidden only: the values still count fixations in no AOI\./)
      await info.scrollIntoViewIfNeeded()
      await settled()
      await expect(info).toBeInViewport()
    },
  },
  {
    // Two screen recordings named after S3's participants: each becomes that participant's own, which the Attach task shows first.
    name: 'stimulus attach files',
    go: async () => {
      await attach(SCREENS_ON)
      const video = await recordedVideo(3)
      // The library's own attach takes many files, each placed by its name.
      await openLibrary('Stimuli')
      const chooser = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: 'Actions' }).click()
      await page.getByRole('menuitem', { name: 'Add files…' }).click()
      await (await chooser).setFiles(SCREEN_OWNERS.map(owner => ({ name: `${SCREENS_ON} ${owner}.webm`, mimeType: 'video/webm', buffer: video })))
      // The task on the left on every window size; beside it, where each file goes.
      await expect(page.getByRole('button', { name: 'Attach 2', exact: true })).toBeVisible({ timeout: 30_000 })
    },
  },
  {
    name: 'stimulus own videos',
    go: async () => {
      await page.getByRole('button', { name: 'Attach 2', exact: true }).click()
      const dialog = libraryPage()
      // The list row says it on every window size (a phone shows the list alone).
      const row = dialog.getByRole('button', { name: new RegExp(`^${SCREENS_ON} Each participant's own video`) }).first()
      await expect(row).toBeVisible({ timeout: 30_000 })
      await row.click()
      await settled()
      await showData()
      await expect(dialog.getByText('All participants', { exact: true }).first()).toBeVisible()
      await settled()
    },
  },
  {
    name: 'stimulus one participant',
    go: async () => {
      await openLibrary('Stimuli')
      const dialog = libraryPage()
      await dialog.getByText(SCREENS_ON, { exact: true }).first().click()
      // The page slides in first; opening it shows All participants.
      await settled()
      await showData()
      // A press while a view still swaps in lands on the moved view: press until the switch shows one participant.
      await expect(async () => {
        await settled()
        await dialog.getByRole('button', { name: 'Next participant' }).first().click()
        await expect(dialog.getByRole('button', { name: 'All participants' }).first()).toHaveAttribute('aria-pressed', 'false', { timeout: 1000 })
      }).toPass({ timeout: 20_000 })
      await expect(dialog.locator('[aria-label="Video start"]')).toBeAttached({ timeout: 30_000 })
      await settled()
    },
  },
  {
    // The list with its tiles: S3's tile says each participant has their own video.
    name: 'stimuli own videos overview',
    go: async () => {
      await openLibrary('Stimuli')
      await settled()
    },
  },
  {
    // An outline drawn on one participant's video: its page offers Copy to other participants.
    name: 'aoi own video',
    go: async () => {
      await drawnOutline(SCREENS_ON)
      await expect(libraryPage().getByRole('button', { name: /^Copy to other participants/ })).toBeVisible()
    },
  },
  {
    name: 'aoi copy to participants',
    go: async () => {
      const dialog = libraryPage()
      await dialog.getByRole('button', { name: /^Copy to other participants/ }).click()
      await expect(dialog.getByText('Pick the participants').first()).toBeVisible()
    },
  },
  // The Time range section: these load the study with events in place of the stress study.
  {
    // Events on the stimulus, the whole recording: Start and End at Time, Edit events under them.
    name: 'plot time range whole recording',
    go: async () => {
      await rangePane('Fixation Heatmap', 'Screen Recording 1')
      // With events, Start and End list them; no separate events row.
      await expect(page.getByRole('button', { name: 'Start source', exact: true })).toBeVisible()
    },
  },
  {
    // During Task 3 in two clicks; Task 3 repeats for one person, so the follow row offers Every.
    name: 'plot time range during',
    go: async () => {
      await rangePane('Fixation Heatmap', 'Screen Recording 1')
      await pickSource('Start', 'Task 3')
      await expect(page.getByRole('button', { name: 'End source', exact: true })).toHaveText('End of Task 3')
      await expect(page.getByRole('button', { name: 'Start occurrence', exact: true })).toHaveText('Every')
      await expect(page.getByRole('button', { name: 'Start point', exact: true })).toHaveCount(0)
      await rangeInView()
    },
  },
  {
    // Around an instant: Response −200 ms to Response +800 ms, every Response.
    name: 'plot time range around an instant',
    go: async () => {
      await rangePane('AOI Timeline', 'Screen Recording 1')
      await pickSource('Start', 'Response')
      await typeShift('Start', -200)
      await page.getByRole('button', { name: 'Start occurrence', exact: true }).click()
      await menuItem('Every').click()
      await pickSource('End', 'Response')
      await typeShift('End', 800)
      await rangeInView()
    },
  },
  {
    // From the end of the 1st Task 3: End back to Time, the point select beside the occurrence.
    name: 'plot time range from an end',
    go: async () => {
      await rangePane('Metric Timeline', 'Screen Recording 1')
      await pickSource('Start', 'Task 3')
      await pickSource('End', 'Time')
      await page.getByRole('button', { name: 'Start occurrence', exact: true }).click()
      await menuItem('1st').click()
      await page.getByRole('button', { name: 'Start point', exact: true }).click()
      await menuItem('End').click()
      await settled()
      await rangeInView()
    },
  },
  {
    // Two plots on different stimuli selected together: Mixed from the real selection.
    // A phone edits one plot at a time.
    name: 'plot time range bulk mixed',
    go: async () => {
      await rangePane('Fixation Heatmap', 'Screen Recording 1')
      await pickSource('Start', 'Task 3')
      if (test.info().project.name === 'phone') return
      await page.getByRole('button', { name: /^Add plot/ }).click()
      await menuItem('Fixation Heatmap').click()
      await settled()
      await choose('Stimulus', 'Trials')
      await page.keyboard.press('Escape')
      await settled()
      await page.locator('.workspace-container').click({ position: { x: 5, y: 5 } })
      await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
      await page.keyboard.press('ControlOrMeta+a')
      await expect(page.getByText('2 plots selected', { exact: true })).toBeVisible()
      await rangeInView()
    },
  },
  {
    // A stimulus without events: two times, the No events row and Import events.
    name: 'plot time range no events',
    go: async () => {
      await rangePane('Fixation Heatmap', 'Calibration')
      await expect(page.getByRole('button', { name: 'Import…', exact: true })).toBeVisible()
    },
  },
  {
    // 60 trials: the Start menu open with its search box.
    name: 'plot time range start menu search',
    go: async () => {
      await rangePane('Scarf Plot', 'Trials')
      const select = page.getByRole('button', { name: 'Start source', exact: true })
      await select.scrollIntoViewIfNeeded()
      await settled()
      await select.click()
      await expect(page.getByPlaceholder('Search events')).toBeVisible()
      await settled()
    },
  },
  {
    // Scanpath of the person with Task 3 twice, during every Task 3: the play rail over both, one join tick.
    name: 'plot scanpath play rail joins',
    go: async () => {
      await intervalsStudy()
      await plotOn('Scanpath', 'Screen Recording 1', [['Participant', 'P02']], async () => {
        await pickSource('Start', 'Task 3')
      })
      await expect(page.getByRole('slider', { name: 'Playback time' })).toBeVisible()
    },
  },
  // Columns: Events, the 12 lasting events of Screen Recording 1 side by side.
  { name: 'plot metric matrix event columns', go: () => eventColumns('Metric Matrix') },
  { name: 'plot stimulus comparison event columns', go: () => eventColumns('Stimulus Comparison') },
  {
    // Columns: Stimuli, every stimulus during every Task 3: the Time range section under Stimuli.
    name: 'plot stimulus comparison stimulus columns time range',
    go: async () => {
      await intervalsStudy()
      await plotSettings('Stimulus Comparison', null)
      await rangeInView()
      await pickSource('Start', 'Task 3')
      // The header says nothing of the range: wait on the pick itself.
      await expect(page.getByRole('button', { name: 'Start source', exact: true })).toContainText('Task 3')
      await rangeInView()
    },
  },
  {
    // From a plot during every Task 3: the Time range step holds its range.
    name: 'export time range from plot',
    go: async () => {
      const dialog = await exportRange()
      await expect(dialog.getByRole('button', { name: 'Start source', exact: true })).toHaveText(/Task 3/)
    },
  },
  {
    name: 'export time range rows open',
    go: async () => {
      const dialog = await exportRange()
      await dialog.getByRole('button', { name: 'Rows', exact: true }).click()
      await expect(menuItem('One per event occurrence')).toBeVisible()
      await settled()
    },
  },
  {
    // One per event occurrence picked, the next step open: the Time range answer collapsed.
    name: 'export time range answer',
    go: async () => {
      const dialog = await exportRange()
      await dialog.getByRole('button', { name: 'Rows', exact: true }).click()
      await menuItem('One per event occurrence').click()
      await dialog.getByRole('button', { name: /^(Change|Go to) File/ }).click()
      await expect(dialog.getByText('During every Task 3, one row per occurrence')).toBeVisible()
      await settled()
    },
  },
  {
    // Import on a Tobii glasses export whose snapshot frames did not all pair: the frames sit under their scene.
    name: 'import frames under scene',
    go: async () => {
      await closeAll()
      await page.goto('/')
      await studyIdle()
      await page.evaluate(files => {
        const transfer = new DataTransfer()
        for (const f of files) transfer.items.add(new File([f.text], f.name, { type: f.type }))
        const target = document.querySelector('.workspace-container')
        if (!target) throw new Error('No workspace to drop on')
        for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }))
      }, framesFiles())
      await page.getByRole('button', { name: 'Load data', exact: true }).click()
      await studyIdle()
      await dismissAll()
      // The stress and interval studies are gone: views after this one load their own.
      intervalsLoaded = false
      await fromStudyMenu('Import')
      await page.getByText(/^Current data:/).click()
      const scene = page.getByRole('dialog').getByText('Scene.mp4', { exact: true })
      await scene.scrollIntoViewIfNeeded()
      await expect(scene).toBeVisible()
      await settled()
    },
  },
  // A study measured on several surfaces: each view goes on from the one before it.
  {
    // A band of checks per surface above its stimuli: maps on one screen, real pictures with mapped gaze.
    name: 'surfaces overview',
    go: async () => {
      await openSurfaces()
      await showData()
      await expect(libraryPage().getByText('3 stimuli in the real world, gaze mapped onto the picture', { exact: true })).toBeVisible()
    },
  },
  {
    name: 'surfaces screen',
    go: async () => {
      await openSurfaces()
      await showData()
      await openCheck('Screen')
      await typeScreen(['1920', '1080'], ['53.1', '29.9'], '64')
      await showData()
      await expect(page.getByText('One degree of view is 40 px here', { exact: true })).toBeVisible()
    },
  },
  {
    // Some stimuli were on another screen: which ones.
    name: 'surfaces another screen',
    go: async () => {
      await openAnotherScreen()
      await settled()
    },
  },
  {
    name: 'surfaces two screens',
    go: async () => {
      await openAnotherScreen()
      await libraryPage().getByRole('button', { name: 'Next', exact: true }).click()
      await typeScreen(['1280', '800'], ['21.7', '13.6'], '45')
      await libraryPage().getByRole('button', { name: /^Move 2/ }).click()
      await settled()
      await expect(libraryPage().getByText('1280 × 800 px', { exact: true }).first()).toBeVisible()
      await showData()
    },
  },
  {
    // One stimulus whose placement is not said: every choice drawn with its fixations.
    name: 'surfaces placement candidates',
    go: async () => {
      await openSurfaces()
      await page.locator('section.side').getByText(SURFACE_MAPS[2], { exact: true }).first().click()
      await showData()
      await expect(page.getByText('How was it shown?', { exact: true })).toBeVisible()
    },
  },
  {
    // The same question for every stimulus still open.
    name: 'surfaces placement',
    go: async () => {
      await openSurfaces()
      await showData()
      await openCheck('Placement')
      await expect(placementChoice('Fitted')).toBeVisible()
    },
  },
  {
    // Nobody knows where the picture lay: the gaze alone.
    name: 'surfaces placement unknown',
    go: async () => {
      await openSurfaces()
      await page.locator('section.side').getByText(SURFACE_MAPS[2], { exact: true }).first().click()
      await placementChoice('It moved, or not known').click()
      await showData()
      await expect(page.getByText('The picture had no one place', { exact: true })).toBeVisible()
    },
  },
  {
    // Real pictures: their widths and the distance from the eyes, drawn to one scale.
    name: 'surfaces pictures',
    go: async () => {
      await openSurfaces()
      await showData()
      await libraryPage().locator('.check', { hasText: 'Real size' }).last().click()
      await settled()
      for (const [name, width, distance] of [[REAL_PICTURES[0], '42', '40'], [REAL_PICTURES[1], '118', '180']]) {
        const row = libraryPage().getByRole('group', { name, exact: true }).getByRole('spinbutton')
        await row.nth(0).fill(width)
        await row.nth(1).fill(distance)
        await row.nth(1).press('Enter')
      }
      await showData()
      await expect(page.getByText('36° wide', { exact: true })).toBeVisible()
    },
  },
  {
    // A file that does not say where its gaze counts from: the same gaze read both ways.
    name: 'surfaces coordinates',
    go: async () => {
      await closeAll()
      await loadStudy(sharesStudy(), /Read shares-gaze\.csv/)
      await attachNamed(SURFACE_MAPS.slice(0, 2))
      await showData()
      await openCheck('Gaze starts')
      await expect(libraryPage().getByText('Where does your gaze data start?', { exact: true })).toBeVisible()
      await showData()
      await expect(page.getByText('The same gaze, read two ways', { exact: true })).toBeVisible()
    },
  },
  // Last: these load a study with gaze samples in place of the stress study.
  {
    // The files lit; the I-VT and I2MC presets offered.
    name: 'eye movements classification',
    go: openClassification,
  },
  {
    // The Fixation preset: the 300 Hz recordings classified, the 60 Hz ones and the CSV keep their files' fixations.
    name: 'eye movements classification ivt',
    go: async () => {
      await openClassification()
      const dialog = libraryPage()
      await dialog.getByText('GazePlotter I-VT, Fixation preset', { exact: true }).first().click()
      await expect(dialog.getByText(/^Eye movements come from \d sources/).first()).toBeVisible({ timeout: 60_000 })
      await expect(dialog.getByText(/^Classifying/)).toHaveCount(0, { timeout: 60_000 })
      await settled()
    },
  },
  {
    // Compare with I2MC: the pane in its compare form, once the compared side is classified.
    name: 'eye movements comparing',
    go: async () => {
      await compareWithI2mc()
      await settled()
    },
  },
  {
    // While comparing: the recording's I2MC weight, and a lane of fixations per side.
    name: 'eye movements trace comparing',
    go: async () => {
      await compareWithI2mc()
      const dialog = libraryPage()
      await expect(async () => {
        await dialog.getByRole('button', { name: 'P03', exact: true }).click()
        await expect(dialog.getByRole('button', { name: 'All recordings', exact: true })).toBeVisible({ timeout: 1000 })
      }).toPass({ timeout: 20_000 })
      await expect(dialog.getByText('I2MC fixations', { exact: true })).toBeVisible({ timeout: 60_000 })
      await settled()
    },
  },
  {
    name: 'eye movements trace',
    go: async () => {
      await openClassification()
      await showData()
      const dialog = libraryPage()
      // A press while the right side still fades in lands on the leaving copy: press until the trace shows.
      await expect(async () => {
        await dialog.getByRole('button', { name: 'P03', exact: true }).click()
        await expect(dialog.getByRole('button', { name: 'All recordings', exact: true })).toBeVisible({ timeout: 1000 })
      }).toPass({ timeout: 20_000 })
      await expect(dialog.getByText('threshold 30', { exact: true })).toBeVisible()
      await settled()
    },
  },
  {
    name: 'eye movements ivt values',
    go: async () => {
      await openClassification()
      await libraryPage().getByText('GazePlotter I-VT, custom values', { exact: true }).first().click()
      await expect(libraryPage().getByText('I-VT values').first()).toBeVisible()
      await settled()
    },
  },
  {
    name: 'eye movements i2mc values',
    go: async () => {
      await openClassification()
      await libraryPage().getByText('GazePlotter I2MC, custom values', { exact: true }).first().click()
      await expect(libraryPage().getByText('I2MC values').first()).toBeVisible()
      // The right side compares the task's values (on a phone, behind Show recordings).
      await expect(libraryPage().getByText('Compared with the fixations the plots use.').first()).toBeAttached()
      await settled()
    },
  },
]

for (const view of views) {
  test(view.name, async ({}, info) => {
    await view.go()
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 250)))))
    const shot = await page.screenshot()
    writeFileSync(info.outputPath('view.png'), shot)
    await info.attach('view', { body: shot, contentType: 'image/png' })
    const findings = await page.evaluate(lintPage)
    await view.after?.()
    const lines = findings.map(f => `${f.rule}: ${f.path} "${f.text}" ${f.extra}`)
    expect(lines, `Layout findings, screenshot at ${info.outputPath('view.png')}`).toEqual([])
  })
}

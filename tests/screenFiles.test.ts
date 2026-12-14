import { describe, expect, it } from 'vitest'
import { matchScreenFiles, tokensOf, type ScreenFile, type StudyNames } from '$lib/data/ingest/screenFiles'

/** Two stimuli; P1, P05 and P14; P14 not recorded on Shop. */
const study: StudyNames = {
  stimuli: [
    { id: 0, names: ['App'] },
    { id: 1, names: ['Shop'] },
  ],
  participants: [
    { id: 0, names: ['P1'] },
    { id: 1, names: ['P05'] },
    { id: 2, names: ['P14'] },
  ],
  recorded: (s, p) => !(s === 1 && p === 2),
}
const video = (name: string, own: boolean | null = null): ScreenFile => ({ name, kind: 'video', own })
const aoi = (name: string, own: boolean | null): ScreenFile => ({ name, kind: 'aoi', own })
const targets = (files: ScreenFile[], only: number | null = null) => matchScreenFiles(files, study, only).map(m => m.target ?? m.look)

describe('matching screen files by name', () => {
  it('reads tokens without extension or (AOIs), case folded', () => {
    expect(tokensOf('App_P14 (AOIs).xml')).toEqual(['app', 'p14'])
    expect(tokensOf('Shop-Recording.MP4')).toEqual(['shop', 'recording'])
  })

  it('a file naming a stimulus only is everyone; one naming a participant too is their own', () => {
    expect(targets([video('App.mp4'), video('Shop P1.mp4')])).toEqual([
      { stimulus: 0, participant: null },
      { stimulus: 1, participant: 0 },
    ])
  })

  it('the longest name wins, so P1 never takes P14', () => {
    expect(targets([video('App_P14.mp4')])).toEqual([{ stimulus: 0, participant: 2 }])
  })

  it('a participant is read only after the stimulus name: a number in the stimulus name names no one', () => {
    const numbered: StudyNames = {
      stimuli: [{ id: 0, names: ['Ad 2'] }, { id: 1, names: ['Ad 3'] }],
      participants: [{ id: 0, names: ['1'] }, { id: 1, names: ['2'] }],
      recorded: () => true,
    }
    const picture = (name: string): ScreenFile => ({ name, kind: 'picture', own: null })
    expect(matchScreenFiles([picture('Ad 2.jpg')], numbered).map(m => m.target)).toEqual([{ stimulus: 0, participant: null }])
    expect(matchScreenFiles([video('Ad 3 2.mp4')], numbered).map(m => m.target)).toEqual([{ stimulus: 1, participant: 1 }])
  })

  it('a near name is offered, never applied', () => {
    const [m] = matchScreenFiles([video('App P5.mp4')], study)
    expect(m.target).toBeNull()
    expect(m.look).toEqual({ why: 'near', name: 'p5', near: { stimulus: 0, participant: 1 } })
    expect(m.options[0]).toEqual({ stimulus: 0, participant: 1 })
  })

  it('a participant not recorded on the stimulus needs a look', () => {
    expect(targets([video('Shop P14.mp4')])).toEqual([{ why: 'not-recorded', target: { stimulus: 1, participant: 2 } }])
  })

  it('two files claiming one screen are both held; an AOI file and a video on one screen are not a clash', () => {
    expect(targets([video('App P1.mp4'), video('App P1 take2.mp4'), aoi('App P05.xml', null), video('App P05.mp4')])).toEqual([
      { why: 'two-claims', others: ['App P1 take2.mp4'] },
      { why: 'two-claims', others: ['App P1.mp4'] },
      { stimulus: 0, participant: 1 },
      { stimulus: 0, participant: 1 },
    ])
  })

  it('an AOI file that says it is one recording s own needs the participant named', () => {
    expect(targets([aoi('App AOIs.xml', true)])).toEqual([{ why: 'no-name' }])
    expect(targets([aoi('App AOIs.xml', false)])).toEqual([{ stimulus: 0, participant: null }])
  })

  it('added on a stimulus, every file is for it', () => {
    expect(targets([video('recording P05.mp4'), video('screen.mp4')], 1)).toEqual([
      { stimulus: 1, participant: 1 },
      { stimulus: 1, participant: null },
    ])
  })

  it('a file naming no stimulus of several needs one', () => {
    const [m] = matchScreenFiles([video('intro.mp4')], study)
    expect(m.look).toEqual({ why: 'no-stimulus' })
    expect(m.options).toHaveLength(2)
  })

  it('a container the frame source has no reader for is refused; AVI and 3GP are read', () => {
    expect(targets([video('App P1.wmv')])).toEqual([{ why: 'not-played' }])
    expect(targets([video('App P1.mpg')])).toEqual([{ why: 'not-played' }])
    expect(targets([video('App P1.avi')])).not.toEqual([{ why: 'not-played' }])
    expect(targets([video('App P1.3gp')])).not.toEqual([{ why: 'not-played' }])
  })

  describe('pictures for everyone, by the stimulus name', () => {
    const stim = (id: number, inFile: string, shown = inFile) => ({ id, names: [shown, inFile] })
    const match = (names: string[], stimuli: StudyNames['stimuli']) =>
      matchScreenFiles(names.map(name => ({ name, kind: 'picture' as const, own: null })), { stimuli, participants: [], recorded: () => true }).map(m => m.target?.stimulus ?? null)

    it('matches a name in the file or the shown name, case folded, the longest name winning', () => {
      expect(match(['map_a.png', 'City Map 2.mp4', 'unrelated.png'], [stim(0, 'Map_A', 'City map'), stim(1, 'Map_B', 'City Map 2')])).toEqual([0, 1, null])
    })

    it('matches stimuli named after their file, extension included or swapped', () => {
      expect(match(['scene.jpg', 'poster.png', 'Trial 1.5.png'], [stim(0, 'scene.jpg'), stim(1, 'poster.jpg'), stim(2, 'Trial 1.5')])).toEqual([0, 1, 2])
    })

    it('prefers an exact name over an extension-stripped one', () => {
      expect(match(['intro.png'], [stim(0, 'intro.jpg'), stim(1, 'intro.png')])).toEqual([1])
    })
  })
})

import { FRAME_INSET } from '$lib/shared/camera/camera.svelte'
import { describe, expect, it, vi } from 'vitest'
import { FileDropTarget, unclaimedDrop } from '$lib/workspace/fileDrop.svelte'
import { createGazePlotterSession } from '$lib/session'
import { createWorkspaceActions } from '$lib/workspace/actions.svelte'
import { createWorkspaceCamera } from '$lib/workspace/camera'
import { importModal, exportWorkspaceModal } from '$lib/modals/definitions'

type FakeTransfer = {
  types: string[]
  files?: ArrayLike<File>
  items?: { kind: string; webkitGetAsEntry: () => unknown; getAsFile: () => File | null }[]
  dropEffect?: string
}

function drag(transfer: FakeTransfer | null, defaultPrevented = false): DragEvent & {
  preventDefault: ReturnType<typeof vi.fn>
} {
  return {
    dataTransfer: transfer,
    defaultPrevented,
    preventDefault: vi.fn(),
  } as unknown as DragEvent & { preventDefault: ReturnType<typeof vi.fn> }
}

const fileDrag = () => drag({ types: ['Files'] })
const textDrag = () => drag({ types: ['text/plain'] })

describe('FileDropTarget', () => {
  it('stays active while the pointer crosses nested children', () => {
    const target = new FileDropTarget()
    expect(target.isActive).toBe(false)

    // Entering a child fires enter before the old element's leave, so the
    // depth rises to 2 and never dips to 0 mid-drag.
    target.enter(fileDrag())
    expect(target.isActive).toBe(true)
    target.enter(fileDrag())
    target.leave(fileDrag())
    expect(target.isActive).toBe(true)

    target.leave(fileDrag())
    expect(target.isActive).toBe(false)
  })

  it('ignores a non-file drag on BOTH enter and leave, so the depth cannot go negative', () => {
    const target = new FileDropTarget()

    // A text/URL drag crossing the workspace must not decrement: a negative
    // depth used to swallow the overlay on the next real file drag.
    target.leave(textDrag())
    target.leave(textDrag())
    target.enter(textDrag())
    expect(target.isActive).toBe(false)

    target.enter(fileDrag())
    expect(target.isActive).toBe(true)
  })

  it('accepts the drop as a copy rather than reporting none', () => {
    const target = new FileDropTarget()
    const transfer: FakeTransfer = { types: ['Files'] }
    const event = drag(transfer)

    target.over(event)

    // 'none' would make the browser suppress the drop event itself, so a
    // refusal (one upload at a time) could never explain itself with a toast.
    expect(transfer.dropEffect).toBe('copy')
    expect(event.preventDefault).toHaveBeenCalled()
  })

  it('leaves a non-file dragover alone', () => {
    const target = new FileDropTarget()
    const transfer: FakeTransfer = { types: ['text/plain'] }
    const event = drag(transfer)

    target.over(event)

    expect(transfer.dropEffect).toBeUndefined()
    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  it('a drop ends the drag however deep it went, and leaves the files to the root', () => {
    const target = new FileDropTarget()
    target.enter(fileDrag())
    target.enter(fileDrag())
    target.drop()
    expect(target.isActive).toBe(false)
  })
})

describe('unclaimedDrop', () => {
  it('takes the files of a drop nothing claimed, so the browser does not open them', async () => {
    const files = [new File(['a'], 'a.tsv'), new File(['b'], 'b.tsv')]
    const event = drag({ types: ['Files'], files })
    expect(await unclaimedDrop(event)).toEqual(files)
    expect(event.preventDefault).toHaveBeenCalled()
  })

  it('takes a dropped folder with every file in it, by its path inside it', async () => {
    const loose = new File(['x'], 'notes.csv')
    const file = (name: string) => ({ isFile: true, isDirectory: false, name, file: (ok: (f: File) => void) => ok(new File([name], name)) })
    // A folder lists its entries in batches, the last one empty.
    const folder = (name: string, entries: unknown[]) => ({
      isFile: false,
      isDirectory: true,
      name,
      createReader: () => {
        const batches = [entries.slice(0, 1), entries.slice(1), []]
        return { readEntries: (ok: (batch: unknown[]) => void) => ok(batches.shift() ?? []) }
      },
    })
    const study = folder('Study', [file('experiment.sql'), folder('sub', [file('a'), file('b')])])
    const items = [
      { kind: 'file', webkitGetAsEntry: () => study, getAsFile: () => null },
      { kind: 'file', webkitGetAsEntry: () => file('notes.csv'), getAsFile: () => loose },
    ]
    const uploads = await unclaimedDrop(drag({ types: ['Files'], files: [loose], items }))
    expect(uploads).toHaveLength(2)
    const [dropped, alone] = uploads ?? []
    expect(alone).toBe(loose)
    expect('files' in dropped && dropped.name).toBe('Study')
    expect('files' in dropped && dropped.files.map(f => [f.path, f.file.name])).toEqual([
      ['experiment.sql', 'experiment.sql'],
      ['sub/a', 'a'],
      ['sub/b', 'b'],
    ])
  })

  it('leaves a drop a zone already claimed (the Stimuli overview attaching media)', () => {
    const event = drag({ types: ['Files'], files: [new File(['x'], 'x.png')] }, true)
    expect(unclaimedDrop(event)).toBeNull()
    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  it('leaves a drop without files alone', () => {
    const empty = drag({ types: ['Files'], files: [] })
    expect(unclaimedDrop(empty)).toBeNull()
    expect(empty.preventDefault).not.toHaveBeenCalled()
    expect(unclaimedDrop(drag(null))).toBeNull()
  })
})

describe('a file dropped anywhere', () => {
  function setup() {
    const session = createGazePlotterSession({ openFiles: async () => [] })
    const actions = createWorkspaceActions(session, createWorkspaceCamera(() => FRAME_INSET))
    const loadFiles = vi.spyOn(session.ingest, 'loadFiles').mockResolvedValue(true)
    const addInfo = vi.spyOn(session.toastState, 'addInfo')
    return { session, actions, loadFiles, addInfo }
  }
  const files = [new File(['x'], 'study.tsv')]

  it('loads, with no dialog in front, as a drop on the workspace does', () => {
    const { actions, loadFiles } = setup()
    actions.loadFiles(files)
    expect(loadFiles).toHaveBeenCalledWith(files)
  })

  it('on Import, closes it and loads', () => {
    const { session, actions, loadFiles } = setup()
    void session.modalState.open(importModal, {})
    actions.loadFiles(files)
    expect(session.modalState.activeModal).toBeNull()
    expect(loadFiles).toHaveBeenCalledWith(files)
  })

  it('on a dialog that takes no files, is refused with the reason and the dialog stays', () => {
    const { session, actions, loadFiles, addInfo } = setup()
    void session.modalState.open(exportWorkspaceModal, {})
    actions.loadFiles(files)
    expect(loadFiles).not.toHaveBeenCalled()
    expect(addInfo).toHaveBeenCalledWith('Close this dialog to load files.')
    expect(session.modalState.activeModal?.definition.title).toBe(exportWorkspaceModal.title)
  })
})

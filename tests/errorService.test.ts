import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorService, errorDetailsText } from '$lib/errors'

function fakeToasts() {
  return {
    addError: vi.fn(),
    copy: vi.fn(),
    details: vi.fn((text: () => string) => ({ label: 'Copy details', onAction: () => void text() })),
  }
}

describe('ErrorService', () => {
  beforeEach(() => {
    vi.spyOn(console, 'groupCollapsed').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'groupEnd').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('persists only fatal load errors as fatal session state', () => {
    const service = new ErrorService(fakeToasts())

    service.report({
      origin: 'workspace',
      severity: 'recoverable',
      userMessage: 'Workspace failed',
      cause: new Error('recoverable'),
    })

    expect(service.fatalLoad).toBeNull()

    const fatal = service.report({
      origin: 'ingest',
      severity: 'fatal-load',
      userMessage: 'Could not load dataset',
      cause: new Error('broken file'),
      context: { fileName: 'broken.csv' },
    })

    expect(service.fatalLoad).toEqual(fatal)
    expect(fatal).toEqual(expect.objectContaining({ severity: 'fatal-load', debugMessage: 'broken file', context: { fileName: 'broken.csv' } }))

    service.clearFatalLoad()

    expect(service.fatalLoad).toBeNull()
  })

  it('shows the error with Copy details, whose text is the problem report', () => {
    const toasts = fakeToasts()
    const service = new ErrorService(toasts)
    const record = service.report({
      origin: 'export',
      severity: 'recoverable',
      userMessage: 'Could not save',
      cause: new Error('disk full'),
    })

    expect(toasts.addError).toHaveBeenCalledWith('Could not save', expect.objectContaining({ label: 'Copy details' }))
    const text = toasts.details.mock.calls[0]?.[0]()
    expect(text).toContain(`Error ID: ${record.id} (export, recoverable)`)
    expect(text).toContain('Detail: disk full')
  })

  it('writes an error as plain text for a problem report', () => {
    const service = new ErrorService(fakeToasts())
    const record = service.report({
      origin: 'ingest',
      severity: 'fatal-load',
      userMessage: 'Could not process the file: bad header',
      cause: new Error('Missing column Recording timestamp'),
      context: { fileNames: ['study.tsv'] },
    })
    const text = errorDetailsText(record, { version: '1.12.0', userAgent: 'TestBrowser/1', heap: '120 MB of 4 GB' })

    expect(text).toContain('GazePlotter 1.12.0\nBrowser: TestBrowser/1\nMemory in use: 120 MB of 4 GB\n')
    expect(text).toContain(`Error ID: ${record.id} (ingest, fatal-load)`)
    expect(text).toContain('Message: Could not process the file: bad header\nDetail: Missing column Recording timestamp')
    expect(text).toContain('Context:\n{\n  "fileNames": [\n    "study.tsv"\n  ]\n}')
    expect(text).toContain('Stack:\nError: Missing column Recording timestamp')
    // Without a heap reading the line is left out, not printed empty.
    expect(errorDetailsText(record, { version: '1', userAgent: 'x', heap: null })).not.toContain('Memory')
  })
})

import { describe, expect, it } from 'vitest'
import { createGazePlotterSession } from '$lib/session'
import { exportMetricDataModal } from '$lib/modals/definitions'
import { plotDataExport } from '$lib/workspace/pane/dataExport'

// One helper behind the pane's link and the plot's right-click item.
describe('a plot\'s data export', () => {
  it('opens the metric export preset to the plot, the empty-participant filter dropped', () => {
    const { engine, modalState } = createGazePlotterSession()
    const data = plotDataExport(
      { metricInstanceIds: ['m'], stimulusId: 1, participantSelectionId: 2, hideEmptyParticipants: true, aoiSelectionId: 3, hideNoAoi: true },
      engine,
      modalState
    )!
    expect(data.label).toBe('Download data')
    expect(data.title).toBe(
      "Metric CSV, preset to this plot's metrics, stimulus, participants, AOI selection, AOIs only"
    )
    void data.open()
    expect(modalState.activeModal?.definition).toEqual(exportMetricDataModal)
    expect(modalState.activeModal?.props).toMatchObject({
      metricInstanceIds: ['m'],
      stimulusId: 1,
      participantSelectionId: 2,
      aoiSelectionId: 3,
      hideNoAoi: true,
    })
    expect(modalState.activeModal?.props).not.toHaveProperty('hideEmptyParticipants')
  })

  it("hands the plot's time range over as one range", () => {
    const { engine, modalState } = createGazePlotterSession()
    const data = plotDataExport(
      {
        metricInstanceIds: ['m'],
        stimulusId: 1,
        timelineStart: -200,
        timelineStartEvent: 'Task 3',
        timelineStartOccurrence: 0,
        timelineEndEvent: 'Task 3',
        timelineEndPoint: 'end',
      },
      engine,
      modalState
    )
    expect(data?.title).toBe("Metric CSV, preset to this plot's metrics, stimulus, participants, time range")
    void data?.open()
    expect(modalState.activeModal?.props).toMatchObject({
      range: { start: -200, end: 0, startEvent: 'Task 3', startOccurrence: 0, endEvent: 'Task 3', endPoint: 'end' },
    })
    expect(Object.keys(modalState.activeModal?.props ?? {}).filter(k => k.startsWith('time'))).toEqual([])
  })

  it('hands over no range from a plot whose columns are events, each during its own', () => {
    const { engine, modalState } = createGazePlotterSession()
    const data = plotDataExport({ metricInstanceIds: ['m'], columns: 'events', timelineStart: 500 }, engine, modalState)
    expect(data?.title).toBe("Metric CSV, preset to this plot's metrics, participants")
    void data?.open()
    expect(modalState.activeModal?.props).toMatchObject({ range: undefined })
  })

  it('offers nothing for a plot without metrics on a dataset without segments', () => {
    const { engine, modalState } = createGazePlotterSession()
    expect(plotDataExport({ stimulusId: 0 }, engine, modalState)).toBeNull()
  })
})

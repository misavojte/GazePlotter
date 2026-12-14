// Rotated (-90 degree) axis titles read bottom to top: the first line is the leftmost on screen, farthest from the plot.
import { describe, expect, it } from 'vitest'
import { drawParticipantIndexAxis, fillRotatedTitleLines, type AxisTextContext } from '../src/lib/plots/shared/axisUtils'

interface Drawn {
  text: string
  y: number
}

/** Records fillText calls made while the context is rotated (the rotated title), in local coordinates. */
function recordingContext() {
  const rotated: Drawn[] = []
  let rotation = 0
  const stack: number[] = []
  const ctx: AxisTextContext = {
    font: '',
    fillStyle: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => {
      stack.push(rotation)
    },
    restore: () => {
      rotation = stack.pop() ?? 0
    },
    translate: () => {},
    rotate: (angle: number) => {
      rotation += angle
    },
    fillText: (text: string, _x: number, y: number) => {
      if (rotation !== 0) rotated.push({ text, y })
    },
  }
  return { ctx, rotated }
}

/** Screen order left to right: after rotate(-90deg), local y maps to screen x. */
const leftToRight = (drawn: Drawn[]) => [...drawn].sort((a, b) => a.y - b.y).map(d => d.text)

describe('rotated axis title line order', () => {
  it('puts the first line farthest from the plot and the last at the anchor', () => {
    const { ctx, rotated } = recordingContext()
    ctx.rotate(-Math.PI / 2)
    fillRotatedTitleLines(ctx, ['Time on AOI / ms', '(summed)'], 15)
    expect(leftToRight(rotated)).toEqual(['Time on AOI / ms', '(summed)'])
    expect(rotated.find(d => d.text === '(summed)')?.y).toBe(0)
  })

  it('draws a one-line title at the anchor', () => {
    const { ctx, rotated } = recordingContext()
    ctx.rotate(-Math.PI / 2)
    fillRotatedTitleLines(ctx, ['Fixations'], 15)
    expect(rotated).toEqual([{ text: 'Fixations', y: 0 }])
  })

  it('stacks the two-line participant index title in reading order', () => {
    const { ctx, rotated } = recordingContext()
    drawParticipantIndexAxis(ctx, 3, 60, 0, 4)
    expect(leftToRight(rotated)).toEqual(['Participants', '(order indices)'])
  })
})

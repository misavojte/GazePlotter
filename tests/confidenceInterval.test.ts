import { describe, expect, it } from 'vitest'
import { tMultiplier95 } from '$lib/metrics/core/numeric'
import { computeSummaryStatistics } from '$lib/plots/shared/distribution/summaryStatistics'

// Oracle values from R, not from this code: qt(0.975, df) and t.test(x)$conf.int.
describe('95 % confidence interval of a mean', () => {
  it('uses Student t with n − 1 degrees of freedom', () => {
    const qt: [n: number, t: number][] = [
      [2, 12.7062047], [3, 4.3026527], [5, 2.7764451], [6, 2.5705818], [11, 2.2281389],
      [21, 2.0859634], [31, 2.0422725], [32, 2.0395134], [41, 2.0210754], [61, 2.0002978], [121, 1.9799304],
    ]
    for (const [n, t] of qt) expect(tMultiplier95(n)).toBeCloseTo(t, 6)
    // Tends to the normal quantile, never below it.
    expect(tMultiplier95(100000)).toBeCloseTo(1.959964, 4)
    expect(tMultiplier95(1)).toBeNaN()
    expect(tMultiplier95(0)).toBeNaN()
  })

  it('matches R for a small sample, where 1.96 is 30 % too narrow', () => {
    // t.test(c(2, 4, 4, 5, 9))$conf.int: 1.586032 8.013968
    const stats = computeSummaryStatistics([9, 2, 4, 5, 4])
    expect(stats.mean).toBeCloseTo(4.8, 10)
    expect(stats.mean - stats.ci95).toBeCloseTo(1.586032, 5)
    expect(stats.mean + stats.ci95).toBeCloseTo(8.013968, 5)
    expect(stats.ci95 / ((stats.sd / Math.sqrt(5)) * 1.96)).toBeGreaterThan(1.41)
  })

  it('has no interval and no SD for fewer than two values', () => {
    expect(computeSummaryStatistics([3]).ci95).toBeNaN()
    expect(computeSummaryStatistics([]).ci95).toBeNaN()
    expect(computeSummaryStatistics([3]).sd).toBeNaN()
    expect(computeSummaryStatistics([]).sd).toBeNaN()
  })

  it('uses n - 1 in the sample SD', () => {
    // squared deviations from 4.8 sum to 26.8; 26.8 / 4 = 6.7
    expect(computeSummaryStatistics([9, 2, 4, 5, 4]).sd).toBeCloseTo(Math.sqrt(6.7), 12)
  })

  it('treats several values of one participant as one cluster', () => {
    // statsmodels: OLS(y, 1).fit(cov_type='cluster', groups=g), SE 2.8394542 (CR1),
    // times t(0.975, 3 − 1 df): half-width 12.2171852.
    const values = [1, 3, 5, 8, 10, 12]
    const stats = computeSummaryStatistics(values, ['A', 'A', 'B', 'C', 'C', 'C'])
    expect(stats.mean).toBeCloseTo(6.5, 10)
    expect(stats.participants).toBe(3)
    expect(stats.ci95).toBeCloseTo(12.2171852, 5)
    // The same values as if from six participants: far narrower, the error this prevents.
    expect(computeSummaryStatistics(values).ci95).toBeLessThan(stats.ci95 / 2)
  })

  it('is the ordinary interval when each participant gives one value', () => {
    const values = [9, 2, 4, 5, 4]
    const named = computeSummaryStatistics(values, ['P1', 'P2', 'P3', 'P4', 'P5'])
    expect(named.ci95).toBeCloseTo(computeSummaryStatistics(values).ci95, 12)
    expect(named.participants).toBe(5)
  })

  it('has no interval from one participant, however many fixations', () => {
    expect(computeSummaryStatistics([200, 250, 310], ['P1', 'P1', 'P1']).ci95).toBeNaN()
  })
})

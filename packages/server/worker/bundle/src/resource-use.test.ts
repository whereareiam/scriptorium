import { expect, test } from 'bun:test'
import { createPageBreak } from './resource-use'

test('rests after a page only while visitors are served', async () => {
  const timeOfBreakAfterWork = async (serving: boolean) => {
    const pageBreak = createPageBreak({ serving })
    const until = performance.now() + 100
    while (performance.now() < until);
    const startedAt = performance.now()
    await pageBreak()
    return performance.now() - startedAt
  }

  expect(await timeOfBreakAfterWork(true)).toBeGreaterThan(40)
  expect(await timeOfBreakAfterWork(false)).toBeLessThan(40)
})

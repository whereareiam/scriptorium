import { setTimeout as delay } from 'node:timers/promises'

const PAGES_BETWEEN_RELEASES = 20
const REST_PER_WORK = 0.5

/** Called after every page, so that the server in the same container keeps CPU and memory. */
export type PageBreak = () => Promise<void>

/**
 * Rests in proportion to the work since the last page while visitors are served. The CPU limit
 * counts for the whole container: a bundler that uses it up stops the server until the next
 * period. Nobody waits for pages before the first generation, so that one is built without rests.
 */
export function createPageBreak(options: { serving: boolean }): PageBreak {
  let pages = 0
  let resumedAt = performance.now()

  return async () => {
    pages += 1
    if (pages % PAGES_BETWEEN_RELEASES === 0) releaseMemory()
    if (options.serving) await delay((performance.now() - resumedAt) * REST_PER_WORK)
    resumedAt = performance.now()
  }
}

/**
 * Hands garbage back to the system. Bun collects late and keeps what it freed, which adds half
 * again to the memory of a bundle, and the container holds the server too.
 */
export function releaseMemory() {
  if (typeof Bun === 'undefined') return

  Bun.gc(true)
  Bun.shrink()
}

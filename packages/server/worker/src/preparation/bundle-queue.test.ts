import { expect, test } from 'bun:test'
import { setTimeout as delay } from 'node:timers/promises'
import { BundleQueue } from './bundle-queue'

test('runs one preparation at a time, in order, and goes on after one that fails', async () => {
  const queue = new BundleQueue()
  const events: string[] = []
  const prepare = (name: string, fails = false) =>
    queue.run(async () => {
      events.push(`${name} started`)
      await delay(5)
      events.push(`${name} ended`)
      if (fails) throw new Error(name)
    })

  const results = await Promise.allSettled([prepare('one'), prepare('two', true), prepare('three')])

  expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled'])
  expect(events).toEqual([
    'one started',
    'one ended',
    'two started',
    'two ended',
    'three started',
    'three ended',
  ])
})

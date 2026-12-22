import { expect, test } from 'bun:test'
import { Glob } from 'bun'
import path from 'node:path'

const root = path.resolve(import.meta.dir, '../..')
const BUNDLER = '@scriptorium/server-worker-bundle'

test('only the entry of the bundle process imports the bundler', async () => {
  const importers: string[] = []
  for (const pattern of ['app/src/**/*.{ts,tsx}', 'packages/**/*.{ts,tsx}']) {
    for await (const file of new Glob(pattern).scan({ cwd: root })) {
      if (file.includes('node_modules') || file.endsWith('.test.ts')) continue
      if ((await Bun.file(path.join(root, file)).text()).includes(BUNDLER)) importers.push(file)
    }
  }

  expect(importers).toEqual(['app/src/bundle-process.ts'])
})

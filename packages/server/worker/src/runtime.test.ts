import { afterEach, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { BundleQueue, createWorkerService } from './index'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

const bundleProcessEntry = path.resolve(import.meta.dir, '../../../../app/src/bundle-process.ts')

test('webhook refresh skips code-only changes, publishes docs, and preserves content after a failed build', async () => {
  const { projectRoot, generationsDir, commit, refresh, state } = await createRuntime()
  const page = path.join(projectRoot, 'docs/content/index.mdx')
  await writeFile(page, '---\ntitle: Test\n---\nOriginal content.\n')
  commit()
  await refresh()
  const first = await state()
  expect(first.phase).toBe('ready')
  await refresh()
  expect((await state()).activeGenerationId).toBe(first.activeGenerationId)
  expect(await readdir(generationsDir)).toEqual([first.activeGenerationId])

  await writeFile(path.join(projectRoot, 'code.txt'), 'Unrelated source change')
  commit()
  await refresh()
  expect((await state()).activeGenerationId).toBe(first.activeGenerationId)

  await writeFile(page, '---\ntitle: Test\n---\nUpdated content.\n')
  commit()
  await refresh()
  const updated = await state()
  expect(updated.phase).toBe('ready')
  expect(updated.activeGenerationId).not.toBe(first.activeGenerationId)
  const artifact = path.join(
    generationsDir,
    updated.activeGenerationId,
    'page-artifacts/dev/index.json',
  )
  expect(await readFile(artifact, 'utf8')).toContain('Updated content.')

  await writeFile(page, '<Include src="./missing.mdx" />')
  commit()
  await refresh()
  expect((await state()).phase).toBe('error')
  expect((await state()).activeGenerationId).toBe(updated.activeGenerationId)
  expect(await readFile(artifact, 'utf8')).toContain('Updated content.')
  expect((await readdir(generationsDir)).length).toBe(2)

  await writeFile(page, '---\ntitle: Test\n---\nUpdated content.\n')
  commit()
  await refresh()
  expect((await state()).phase).toBe('ready')
  expect((await state()).activeGenerationId).toBe(updated.activeGenerationId)
}, 20_000)

test('a refresh builds only the versions that changed and keeps the others whole', async () => {
  const { projectRoot, generationsDir, commit, git, refresh, state } = await createRuntime()
  const page = path.join(projectRoot, 'docs/content/index.mdx')
  await mkdir(path.join(projectRoot, 'docs/i18n/ru'), { recursive: true })
  await mkdir(path.join(projectRoot, 'docs/components'), { recursive: true })
  await writeFile(page, '---\ntitle: Test\n---\nReleased content.\n')
  await writeFile(
    path.join(projectRoot, 'docs/i18n/ru/index.mdx'),
    '---\ntitle: Test\n---\nTranslated content.\n',
  )
  await writeFile(
    path.join(projectRoot, 'docs/components/Greeting.tsx'),
    'export default function Greeting() { return <p>Hello</p> }\n',
  )
  commit()
  git('tag', '1.0.0')
  await refresh()
  const first = await state()
  expect(first.phase).toBe('ready')

  await writeFile(page, '---\ntitle: Test\n---\nUnreleased content.\n')
  commit()
  await refresh()
  const second = await state()
  expect(second.phase).toBe('ready')
  expect(second.activeGenerationId).not.toBe(first.activeGenerationId)

  const generationDir = path.join(generationsDir, second.activeGenerationId)
  const record = JSON.parse(await readFile(path.join(generationDir, 'record.json'), 'utf8'))
  const before = JSON.parse(
    await readFile(path.join(generationsDir, first.activeGenerationId, 'record.json'), 'utf8'),
  )
  expect(record.versions['1.0.0'].fingerprint).toBe(before.versions['1.0.0'].fingerprint)
  expect(record.versions.dev.fingerprint).not.toBe(before.versions.dev.fingerprint)

  // The reused version is served from the new generation alone, once the first is removed.
  await rm(path.join(generationsDir, first.activeGenerationId), { recursive: true })
  const manifest = JSON.parse(
    await readFile(path.join(generationDir, 'bundle/manifest.json'), 'utf8'),
  )
  const [dev, released] = manifest.versions
  expect(await readFile(path.join(dev.pageArtifactsDir, 'index.json'), 'utf8')).toContain(
    'Unreleased content.',
  )
  expect(await readFile(path.join(released.pageArtifactsDir, 'index.json'), 'utf8')).toContain(
    'Released content.',
  )
  const [translation] = released.translations
  expect(await readFile(path.join(translation.pageArtifactsDir, 'index.json'), 'utf8')).toContain(
    'Translated content.',
  )
  for (const file of [
    released.componentsPath,
    ...[released, translation].flatMap((edition) => [
      edition.pageIndexPath,
      edition.pageTreePath,
      edition.searchIndexPath,
    ]),
  ]) {
    expect(file.startsWith(generationDir)).toBe(true)
    expect((await stat(file)).size).toBeGreaterThan(0)
  }
}, 20_000)

test('a bundle process that stops early fails the preparation and leaves the next one working', async () => {
  const root = await createRoot()
  const stopping = path.join(root, 'stopping.ts')
  await writeFile(stopping, "process.once('message', () => process.exit(3))\n")
  const { projectRoot, commit, refresh, state } = await createRuntime(root, stopping)
  await writeFile(path.join(projectRoot, 'docs/content/index.mdx'), '---\ntitle: Test\n---\n')
  commit()
  await refresh()
  expect(await state()).toMatchObject({
    phase: 'error',
    error: 'The bundle process stopped with exit code 3.',
  })

  await writeFile(stopping, `import ${JSON.stringify(bundleProcessEntry)}\n`)
  await refresh()
  expect((await state()).phase).toBe('ready')
}, 20_000)

test('the serving process stays responsive while a version is compiled', async () => {
  const { projectRoot, commit, refresh, state } = await createRuntime()
  const code = Array.from({ length: 40 }, (_, line) => `const value${line} = [${line}, 'text']`)
  for (let page = 0; page < 40; page++) {
    await writeFile(
      path.join(projectRoot, `docs/content/page-${page}.mdx`),
      `---\ntitle: Page ${page}\n---\n\`\`\`ts\n${code.join('\n')}\n\`\`\`\n`,
    )
  }
  commit()

  let longestPause = 0
  let lastTick = performance.now()
  const ticker = setInterval(() => {
    longestPause = Math.max(longestPause, performance.now() - lastTick)
    lastTick = performance.now()
  }, 10)
  await refresh()
  clearInterval(ticker)

  expect((await state()).phase).toBe('ready')
  expect(longestPause).toBeLessThan(250)
}, 20_000)

test('a restart serves the active generation at once and removes what was left unfinished', async () => {
  const { projectRoot, generationsDir, commit, refresh, restart, state } = await createRuntime()
  const page = path.join(projectRoot, 'docs/content/index.mdx')
  await writeFile(page, '---\ntitle: Test\n---\nOriginal content.\n')
  commit()
  await refresh()
  const { activeGenerationId } = await state()
  await mkdir(path.join(generationsDir, '2026-01-01T00-00-00.000Z-abcdef01'))

  const restarted = restart()
  await restarted.start()
  expect((await state()).activeGenerationId).toBe(activeGenerationId)
  expect(await readdir(generationsDir)).toContain(activeGenerationId)
  expect(await readdir(generationsDir)).not.toContain('2026-01-01T00-00-00.000Z-abcdef01')

  // Nothing changed, so the refresh at the start keeps the generation too.
  await restarted.requestPrepare()
  expect(await state()).toMatchObject({ phase: 'ready', activeGenerationId })

  // A source that fails after a restart leaves the content online.
  await writeFile(page, '<Include src="./missing.mdx" />')
  commit()
  await restart().requestPrepare()
  expect(await state()).toMatchObject({ phase: 'error', activeGenerationId })
}, 20_000)

test('a restart with another bundler prepares the content again', async () => {
  const root = await createRoot()
  const { projectRoot, commit, refresh, restart, state } = await createRuntime(root)
  await writeFile(path.join(projectRoot, 'docs/content/index.mdx'), '---\ntitle: Test\n---\n')
  commit()
  await refresh()
  const before = await state()

  const nextBundler = path.join(root, 'next-bundler.ts')
  await writeFile(nextBundler, `import ${JSON.stringify(bundleProcessEntry)}\n`)
  const restarted = restart(nextBundler)
  await restarted.start()
  expect((await state()).activeGenerationId).toBeUndefined()

  await restarted.requestPrepare()
  const after = await state()
  expect(after.phase).toBe('ready')
  expect(after.activeGenerationId).not.toBe(before.activeGenerationId)
}, 20_000)

async function createRoot() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scriptorium-runtime-'))
  roots.push(root)
  return root
}

/** A worker over a git project, bundling in the process the app uses. */
async function createRuntime(root?: string, entryPath = bundleProcessEntry) {
  root ??= await createRoot()
  const projectRoot = path.join(root, 'source')
  const dataDir = path.join(root, 'runtime')
  const generationsDir = path.join(dataDir, 'test', 'generations')
  const stateFile = path.join(dataDir, 'test', 'state.json')
  await mkdir(path.join(projectRoot, 'docs/content'), { recursive: true })
  await writeFile(
    path.join(projectRoot, 'scriptorium.project.json'),
    JSON.stringify({
      name: 'Test',
      logo: 'docs/assets/logo.svg',
      i18n: { default: 'en', languages: { en: { label: 'English' }, ru: { label: 'Русский' } } },
      versions: { home: 'dev', include: [{ type: 'tag', pattern: '*' }] },
    }),
  )
  await writeFile(
    path.join(root, 'scriptorium.json'),
    JSON.stringify({
      sites: { test: { source: { type: 'git', target: projectRoot, defaultBranch: 'dev' } } },
      runtime: { dataDir },
    }),
  )
  const git = (...args: string[]) => execFileSync('git', args, { cwd: projectRoot, stdio: 'pipe' })
  git('init', '--initial-branch', 'dev')
  git('config', 'user.name', 'Scriptorium Test')
  git('config', 'user.email', 'scriptorium@example.invalid')
  git('config', 'commit.gpgSign', 'false')
  git('config', 'tag.gpgSign', 'false')

  const createWorker = (entryPath: string) =>
    createWorkerService({
      name: 'test',
      runtimePaths: { generationsDir, stateFile },
      sourceAdapter: { type: 'git' },
      bundleQueue: new BundleQueue(),
      bundleProcess: { entryPath, args: ['test'], cwd: root },
    })
  const worker = createWorker(entryPath)

  return {
    projectRoot,
    generationsDir,
    git,
    commit() {
      git('add', '.')
      git('commit', '-m', 'Update fixture')
    },
    /** A worker over the same data, as after a restart. */
    restart: (withEntry = entryPath) => createWorker(withEntry),
    refresh: () => worker.requestPrepare({ reason: 'webhook', event: 'push' }),
    state: async () => JSON.parse(await readFile(stateFile, 'utf8')),
  }
}

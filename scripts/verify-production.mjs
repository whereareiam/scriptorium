import assert from 'node:assert/strict'
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const temporary = await mkdtemp(path.join(os.tmpdir(), 'scriptorium-production-'))
const source = path.join(temporary, 'source')
const runtime = path.join(temporary, 'runtime')
const app = path.resolve('app/.next/standalone/app')
const configPath = path.join(app, 'scriptorium.json')
let previousConfig
try {
  previousConfig = await readFile(configPath)
} catch {}
let child
let logs = ''
const HOST = 'fixture.example.org'
const OTHER_HOST = 'other.example.org'
const checkedFetch = (url, { headers, ...options } = {}) =>
  fetch(url, {
    ...options,
    headers: { Host: HOST, ...headers },
    signal: AbortSignal.timeout(5000),
  })
const waitFor = async (check, description) => {
  const until = Date.now() + 30_000
  while (Date.now() < until) {
    try {
      if (await check()) return
    } catch {}
    if (child?.exitCode !== null && child?.exitCode !== undefined)
      throw new Error('Production server exited')
    await delay(100)
  }
  throw new Error(`Timed out: ${description}`)
}
try {
  await mkdir(path.join(source, 'docs/content'), { recursive: true })
  await writeFile(
    path.join(source, 'scriptorium.project.json'),
    JSON.stringify({
      name: 'Cache fixture',
      logo: 'docs/assets/logo.svg',
      versions: { home: 'dev' },
    }),
  )
  await mkdir(path.join(source, 'docs/components'), { recursive: true })
  await writeFile(
    path.join(source, 'docs/components/Greeting.tsx'),
    "import { Callout } from 'fumadocs-ui/components/callout'\n" +
      'export default function Greeting() { return <Callout>Rendered by a project component.</Callout> }\n',
  )
  const page = path.join(source, 'docs/content/index.mdx')
  await writeFile(page, '---\ntitle: Cache fixture\n---\nInitial documentation.\n\n<Greeting />\n')
  const git = (...args) => execFileSync('git', args, { cwd: source, stdio: 'pipe' })
  git('init', '--initial-branch', 'dev')
  git('config', 'user.name', 'Scriptorium Test')
  git('config', 'user.email', 'scriptorium@example.invalid')
  git('config', 'commit.gpgSign', 'false')
  const commit = () => {
    git('add', '.')
    git('commit', '-m', 'Update fixture')
  }
  commit()
  const other = path.join(temporary, 'other')
  await mkdir(path.join(other, 'docs/content'), { recursive: true })
  await mkdir(path.join(other, 'docs/assets'), { recursive: true })
  await writeFile(path.join(other, 'docs/assets/logo.svg'), '<svg id="other"/>')
  await writeFile(
    path.join(other, 'scriptorium.project.json'),
    JSON.stringify({
      name: 'Other fixture',
      logo: 'docs/assets/logo.svg',
      versions: { home: 'dev' },
    }),
  )
  await writeFile(
    path.join(other, 'docs/content/index.mdx'),
    '---\ntitle: Other fixture\n---\nDocumentation of the other project.\n',
  )
  execFileSync('git', ['init', '--initial-branch', 'dev'], { cwd: other, stdio: 'pipe' })
  const broken = path.join(temporary, 'missing')
  await writeFile(
    configPath,
    JSON.stringify({
      runtime: { dataDir: runtime },
      sites: {
        broken: { hosts: ['broken.example.org'], source: { type: 'git', target: broken } },
        fixture: {
          hosts: [HOST],
          source: { type: 'git', target: source, defaultBranch: 'dev' },
          triggers: { webhook: { secretVariable: 'FIXTURE_WEBHOOK_SECRET' } },
        },
        other: { hosts: [OTHER_HOST], source: { type: 'local', target: other } },
      },
    }),
  )
  console.log('Checking that a start without a named secret ends')
  const refused = spawnSync(process.execPath, ['server.js'], {
    cwd: app,
    env: { ...process.env, NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: '0' },
    encoding: 'utf8',
    timeout: 20_000,
  })
  assert.equal(refused.status, 1, refused.stderr)
  assert.match(refused.stderr, /FIXTURE_WEBHOOK_SECRET, named in scriptorium\.json, is not set/)
  const listener = net.createServer()
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve))
  const port = listener.address().port
  await new Promise((resolve) => listener.close(resolve))
  child = spawn(process.execPath, ['server.js'], {
    cwd: app,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOSTNAME: '127.0.0.1',
      PORT: String(port),
      FIXTURE_WEBHOOK_SECRET: 'test-secret',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout.on('data', (chunk) => {
    logs += chunk
  })
  child.stderr.on('data', (chunk) => {
    logs += chunk
  })
  const base = `http://127.0.0.1:${port}`
  const state = async (site = 'fixture') =>
    JSON.parse(await readFile(path.join(runtime, site, 'state.json'), 'utf8'))
  await waitFor(async () => {
    await checkedFetch(base + '/api/health/ready')
    return (await state()).phase === 'ready'
  }, 'initial bundle')
  await waitFor(async () => (await state('other')).phase === 'ready', 'bundle of the other site')
  const initial = await state()
  console.log('Checking production HTML and request variants')
  const html = await checkedFetch(base + '/docs/dev')
  assert.equal(html.headers.get('cdn-cache-control'), 'public, max-age=30')
  assert.equal(
    html.headers.get('cloudflare-cdn-cache-control'),
    null,
    'Provider-specific headers belong to the deployment',
  )
  assert.match(html.headers.get('content-type'), /text\/html/)
  assert.match(await html.text(), /Rendered by a project component\./, 'Project components render')
  for (const headers of [
    { RSC: '1' },
    { RSC: '1', 'Next-Router-Prefetch': '1' },
    { Authorization: 'Bearer fixture' },
    { Cookie: 'fixture=1' },
  ]) {
    console.log('Checking headers', JSON.stringify(headers))
    const response = await checkedFetch(base + '/docs/dev', { headers })
    assert.equal(response.headers.get('cdn-cache-control'), 'no-store', JSON.stringify(headers))
    if (headers.RSC) assert.match(response.headers.get('content-type'), /text\/x-component/)
    await response.arrayBuffer()
  }
  for (const route of [
    '/docs/dev?_rsc=invalid',
    '/docs/dev?tracking=fixture',
    '/api/health',
    '/api/health/ready',
  ]) {
    console.log('Checking route', route)
    const response = await checkedFetch(base + route)
    assert.equal(response.headers.get('cdn-cache-control'), 'no-store', route)
    await response.arrayBuffer()
  }
  const search = await checkedFetch(base + '/api/search?ref=dev')
  assert.equal(search.headers.get('cdn-cache-control'), 'public, max-age=30')
  await search.arrayBuffer()
  console.log('Checking that every host name gets its own project')
  const get = async (route, host) => {
    const response = await checkedFetch(base + route, { headers: { Host: host } })
    return { status: response.status, headers: response.headers, body: await response.text() }
  }
  const otherPage = await get('/docs/dev', OTHER_HOST)
  assert.match(otherPage.body, /Documentation of the other project\./)
  assert.doesNotMatch(otherPage.body, /Cache fixture/)
  assert.doesNotMatch((await get('/docs/dev', HOST)).body, /Other fixture/)
  assert.match((await get('/api/search?ref=dev', OTHER_HOST)).body, /Other fixture/)
  assert.doesNotMatch((await get('/api/search?ref=dev', HOST)).body, /Other fixture/)
  assert.match((await get('/assets/logo.svg', OTHER_HOST)).body, /id="other"/)
  assert.equal(JSON.parse((await get('/api/health/ready', OTHER_HOST)).body).state.kind, 'ready')
  assert.equal((await get('/api/health/ready', 'broken.example.org')).status, 503)
  assert.equal(
    (await get('/docs/dev', 'broken.example.org')).headers.get('cdn-cache-control'),
    'no-store',
  )
  for (const route of [
    '/',
    '/docs/dev',
    '/ru/docs/dev',
    '/api/search',
    '/favicon.ico',
    '/nothing',
  ]) {
    const unknown = await get(route, 'unknown.example.org')
    assert.equal(unknown.status, 404, `${route} on an unknown host`)
    assert.doesNotMatch(unknown.body, /[Ff]ixture/)
  }
  const instance = await get('/api/health/ready', `127.0.0.1:${port}`)
  assert.equal(instance.status, 200, 'A project that cannot be built keeps no other offline')
  assert.deepEqual(JSON.parse(instance.body), {
    sites: { broken: 'failed', fixture: 'ready', other: 'ready' },
  })
  const misdirected = await checkedFetch(base + '/api/source/github/webhook', {
    method: 'POST',
    body: '{}',
    headers: { Host: 'unknown.example.org' },
  })
  assert.equal(misdirected.status, 404)
  await misdirected.arrayBuffer()
  const otherInitial = await state('other')
  await writeFile(page, '---\ntitle: Cache fixture\n---\nUpdated through webhook.\n')
  commit()
  const body = '{"ref":"refs/heads/dev"}'
  const signature = 'sha256=' + createHmac('sha256', 'test-secret').update(body).digest('hex')
  const accepted = await checkedFetch(base + '/api/source/github/webhook', {
    method: 'POST',
    body,
    headers: { 'x-github-event': 'push', 'x-hub-signature-256': signature },
  })
  assert.equal(accepted.status, 202)
  await accepted.arrayBuffer()
  await waitFor(async () => {
    const s = await state()
    return s.phase === 'ready' && s.activeGenerationId !== initial.activeGenerationId
  }, 'webhook publication')
  const fresh = await checkedFetch(base + '/docs/dev', { headers: { RSC: '1' } })
  assert.equal(fresh.headers.get('cdn-cache-control'), 'no-store')
  assert.ok((await fresh.text()).includes('Updated through webhook.'))
  assert.equal((await state('other')).activeGenerationId, otherInitial.activeGenerationId)
  console.log(
    'Production verification passed: one project for each host name, HTML/search cache headers, RSC/auth/cookie/query bypass, health bypass, and webhook publication.',
  )
} catch (error) {
  console.error(logs)
  throw error
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    await new Promise((resolve) => {
      const timeout = setTimeout(() => child.kill('SIGKILL'), 2000)
      child.once('exit', () => {
        clearTimeout(timeout)
        resolve()
      })
      child.kill('SIGTERM')
    })
  }
  if (previousConfig) await writeFile(configPath, previousConfig)
  else await rm(configPath, { force: true })
  await rm(temporary, { recursive: true, force: true })
}

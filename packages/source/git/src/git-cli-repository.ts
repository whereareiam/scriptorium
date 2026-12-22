import { execFile, execFileSync } from 'node:child_process'
import { mkdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import {
  filterBundledContractPaths,
  normalizeRepoRelativePath,
  type StageRepository,
} from '@scriptorium/source-api'
import { getRepositoryRoot, listGitRefs } from './git-source'
import { retryNetworkFetch } from './retry-network-fetch'

const execFileAsync = promisify(execFile)

function runGit(repoRoot: string, args: string[]) {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
  }).trim()
}

function runGitIn(cwd: string, args: string[], options: { env?: NodeJS.ProcessEnv } = {}) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: options.env,
  }).trim()
}

function readGitFile(repoRoot: string, refName: string, filePath: string) {
  return execFileSync('git', ['show', `${refName}:${filePath}`], {
    cwd: repoRoot,
    encoding: 'buffer',
  })
}

export function createGitCliStageRepository(projectRoot: string): StageRepository {
  const repoRoot = getRepositoryRoot(projectRoot)

  return {
    repoRoot,
    async listRefs() {
      return listGitRefs(projectRoot)
    },
    async listFiles(refName, localProjectRoot) {
      const { projectPath, realProjectRoot, realRepoRoot } = await resolveRepositoryPaths(
        repoRoot,
        localProjectRoot,
      )
      const args = ['ls-tree', '-r', '--name-only', refName]
      if (projectPath !== '') args.push(projectPath)

      const output = runGit(repoRoot, args).trim()
      if (output === '') return []

      return filterBundledContractPaths(output.split('\n'), realProjectRoot, realRepoRoot)
    },
    async readFile(refName, filePath) {
      return readGitFile(repoRoot, refName, filePath)
    },
    async readFiles(refName, filePaths) {
      if (filePaths.length === 0) return new Map()

      const output = execFileSync('git', ['cat-file', '--batch', '-z'], {
        cwd: repoRoot,
        input: filePaths.map((filePath) => `${refName}:${filePath}\0`).join(''),
        maxBuffer: 64 * 1024 * 1024,
      })
      const files = new Map<string, Buffer>()
      let offset = 0
      for (const filePath of filePaths) {
        const end = output.indexOf(10, offset)
        const header = output.subarray(offset, end).toString('utf8')
        const match = /^[a-f0-9]+ blob (\d+)$/.exec(header)
        if (end < 0 || !match)
          throw new Error(`Unable to read Git blob ${refName}:${filePath}: ${header}`)

        const size = Number(match[1])
        offset = end + 1
        if (offset + size >= output.length || output[offset + size] !== 10)
          throw new Error(`Truncated Git blob ${refName}:${filePath}.`)
        files.set(filePath, output.subarray(offset, offset + size))
        offset += size + 1
      }
      return files
    },
    async getCurrentBranch() {
      try {
        return runGit(repoRoot, ['branch', '--show-current'])
      } catch {
        return ''
      }
    },
    async isWorktreeDirty() {
      try {
        return runGit(repoRoot, ['status', '--porcelain']) !== ''
      } catch {
        return false
      }
    },
  }
}

async function resolveRepositoryPaths(repoRoot: string, projectRoot: string) {
  const [realRepoRoot, realProjectRoot] = await Promise.all([
    realpath(repoRoot),
    realpath(projectRoot),
  ])

  return {
    projectPath: normalizeRepoRelativePath(path.relative(realRepoRoot, realProjectRoot)),
    realProjectRoot,
    realRepoRoot,
  }
}

export async function syncGitCliRepository(options: {
  repoDir: string
  repoUrl: string
  defaultBranch: string
  authToken?: string
  authUsername?: string
}) {
  const { repoDir, repoUrl, defaultBranch } = options
  const environment = await createGitEnvironment(repoDir, options)

  // A process killed while git writes leaves locks behind that fail every later sync.
  const syncMarker = `${repoDir}.syncing`
  if (await exists(syncMarker)) await rm(repoDir, { recursive: true, force: true })
  await mkdir(path.dirname(repoDir), { recursive: true })
  await writeFile(syncMarker, '')
  try {
    await syncRepository({ repoDir, repoUrl, defaultBranch, environment })
  } finally {
    await rm(syncMarker, { force: true })
  }
}

async function exists(file: string) {
  try {
    await stat(file)
    return true
  } catch {
    return false
  }
}

async function syncRepository(options: {
  repoDir: string
  repoUrl: string
  defaultBranch: string
  environment: NodeJS.ProcessEnv
}) {
  const { repoDir, repoUrl, defaultBranch, environment } = options
  try {
    const repoStats = await stat(path.join(repoDir, '.git'))
    if (!repoStats.isDirectory()) throw new Error('Not a git repository.')

    runGitIn(repoDir, ['remote', 'set-url', 'origin', repoUrl], { env: environment })
  } catch {
    await rm(repoDir, { recursive: true, force: true })
    await mkdir(repoDir, { recursive: true })
    runGitIn(repoDir, ['init', '--initial-branch', defaultBranch], { env: environment })
    runGitIn(repoDir, ['remote', 'add', 'origin', repoUrl], { env: environment })
  }

  // This disposable cache mirrors the source, including tags that have moved.
  await retryNetworkFetch(async () => {
    const { stderr } = await execFileAsync(
      'git',
      ['fetch', '--force', '--prune', '--prune-tags', '--tags', 'origin'],
      {
        cwd: repoDir,
        env: environment,
        encoding: 'utf8',
      },
    )
    if (stderr) process.stderr.write(stderr)
  })
  runGitIn(repoDir, ['checkout', '-B', defaultBranch, `origin/${defaultBranch}`], {
    env: environment,
  })
  runGitIn(repoDir, ['reset', '--hard', `origin/${defaultBranch}`], { env: environment })
}

async function createGitEnvironment(
  repoDir: string,
  options: {
    authToken?: string
    authUsername?: string
  },
) {
  if (!options.authToken) return process.env

  const askPassPath = path.join(path.dirname(repoDir), '.scriptorium-git-askpass.sh')
  await mkdir(path.dirname(askPassPath), { recursive: true })
  await writeFile(
    askPassPath,
    [
      '#!/bin/sh',
      'case "$1" in',
      '  *Username*) printf \'%s\\n\' "$SCRIPTORIUM_GIT_AUTH_USERNAME" ;;',
      '  *Password*) printf \'%s\\n\' "$SCRIPTORIUM_GIT_AUTH_TOKEN" ;;',
      "  *) printf '\\n' ;;",
      'esac',
      '',
    ].join('\n'),
    { mode: 0o700 },
  )

  return {
    ...process.env,
    GIT_ASKPASS: askPassPath,
    GIT_TERMINAL_PROMPT: '0',
    SCRIPTORIUM_GIT_AUTH_TOKEN: options.authToken,
    SCRIPTORIUM_GIT_AUTH_USERNAME: options.authUsername ?? 'x-access-token',
  }
}

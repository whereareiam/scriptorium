import type { SourceAdapter } from '@scriptorium/source-api'
import { createGitSourceAdapter } from '@scriptorium/source-git'
import { createLocalSourceAdapter } from '@scriptorium/source-local'
import {
  resolveLocalProjectRoot,
  resolveRuntimePaths,
  type RuntimeConfig,
} from './load-runtime-config'

export function createSourceAdapter(config: RuntimeConfig): SourceAdapter {
  if (config.source.type === 'git') {
    if (!config.source.target) {
      throw new Error('Runtime source.target is not configured for git source mode.')
    }

    return createGitSourceAdapter({
      projectRoot: resolveRuntimePaths(config).repoDir,
      repoUrl: config.source.target,
      defaultBranch: config.source.defaultBranch,
      authToken: config.source.auth?.token,
      authUsername: config.source.auth?.username,
    })
  }

  return createLocalSourceAdapter({
    projectRoot: resolveLocalProjectRoot(config),
  })
}

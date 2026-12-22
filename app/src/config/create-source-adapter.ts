import path from 'node:path'
import type { SourceAdapter } from '@scriptorium/source-api'
import { createGitSourceAdapter } from '@scriptorium/source-git'
import { createLocalSourceAdapter } from '@scriptorium/source-local'
import type { SiteConfig, SitePaths } from './load-runtime-config'
import { readSecret } from './read-secret'

export function createSourceAdapter({ source }: SiteConfig, paths: SitePaths): SourceAdapter {
  if (source.type === 'local') {
    return createLocalSourceAdapter({ projectRoot: path.resolve(source.target) })
  }

  return createGitSourceAdapter({
    projectRoot: paths.repoDir,
    repoUrl: source.target,
    defaultBranch: source.defaultBranch,
    authToken: source.auth && readSecret(source.auth.tokenVariable),
    authUsername: source.auth?.username,
  })
}

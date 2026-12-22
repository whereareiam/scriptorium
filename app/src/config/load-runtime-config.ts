import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { runtimeConfigSchema, type RuntimeConfig } from './schema/runtime-config-schema'

export type { RuntimeConfig, SiteConfig } from './schema/runtime-config-schema'

export interface SitePaths {
  repoDir: string
  generationsDir: string
  stateFile: string
}

export function loadRuntimeConfig(): RuntimeConfig {
  const runtimeConfigPath = path.resolve(process.cwd(), 'scriptorium.json')
  if (!existsSync(runtimeConfigPath)) {
    return runtimeConfigSchema.parse({
      sites: {
        example: {
          source: { type: 'local', target: path.resolve(process.cwd(), '..', 'example') },
        },
      },
    })
  }

  const raw = readFileSync(runtimeConfigPath, 'utf8')
  const parsed = runtimeConfigSchema.safeParse(JSON.parse(raw) as unknown)
  if (!parsed.success) {
    throw new Error(`scriptorium.json is not valid.\n${z.prettifyError(parsed.error)}`)
  }

  return parsed.data
}

/** Where a site keeps its content; no two sites share a folder. */
export function resolveSitePaths(config: RuntimeConfig, siteName: string): SitePaths {
  const siteDir = path.join(config.runtime.dataDir, siteName)
  return {
    repoDir: path.join(siteDir, 'repo'),
    generationsDir: path.join(siteDir, 'generations'),
    stateFile: path.join(siteDir, 'state.json'),
  }
}

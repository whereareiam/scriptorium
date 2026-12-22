import path from 'node:path'
import { createScriptoriumServer, type ScriptoriumServer } from '@scriptorium/server'
import { createWorkerService, type BundleQueue } from '@scriptorium/server-worker'
import type { WorkerService } from '@scriptorium/server-worker-api'
import type { TriggerHandler } from '@scriptorium/trigger-api'
import { createGitHubTriggerHandler } from '@scriptorium/trigger-github'
import { getMDXComponents, projectComponentModules } from '@scriptorium/ui'
import { createSourceAdapter } from '@/config/create-source-adapter'
import { resolveSitePaths, type RuntimeConfig } from '@/config/load-runtime-config'
import { readSecret } from '@/config/read-secret'

/** One project on this instance. Everything behind it only knows its own project. */
export interface Site {
  server: ScriptoriumServer
  worker: WorkerService
  triggerHandler: TriggerHandler
}

export function createSite(config: RuntimeConfig, name: string, bundleQueue: BundleQueue): Site {
  const siteConfig = config.sites[name]
  const paths = resolveSitePaths(config, name)
  const webhook = siteConfig.triggers.webhook
  const worker = createWorkerService({
    name,
    sourceAdapter: createSourceAdapter(siteConfig, paths),
    runtimePaths: paths,
    bundleQueue,
    bundleProcess: {
      entryPath: path.join(process.cwd(), 'dist', 'bundle-process', 'bundle-process.mjs'),
      args: [name],
      cwd: process.cwd(),
    },
    builtInComponentNames: Object.keys(getMDXComponents()),
  })

  return {
    worker,
    server: createScriptoriumServer({
      generationsDir: paths.generationsDir,
      stateFile: paths.stateFile,
      componentModules: projectComponentModules,
    }),
    triggerHandler: createGitHubTriggerHandler({
      secret: webhook && readSecret(webhook.secretVariable),
      workerService: worker,
    }),
  }
}

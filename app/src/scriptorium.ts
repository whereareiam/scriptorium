import path from 'node:path'
import { createSourceAdapter } from '@/config/create-source-adapter'
import {
  loadRuntimeConfig,
  resolveRuntimePaths,
  type RuntimePaths,
} from '@/config/load-runtime-config'
import { toRefSlug } from '@scriptorium/server-api'
import {
  createScriptoriumServer,
  renderPreparedPageArtifact,
  type ScriptoriumServer,
} from '@scriptorium/server'
import { createWorkerService } from '@scriptorium/server-worker'
import type { WorkerService } from '@scriptorium/server-worker-api'
import type { SourceAdapter } from '@scriptorium/source-api'
import { createGitHubTriggerHandler } from '@scriptorium/trigger-github'
import type { TriggerHandler } from '@scriptorium/trigger-api'
import {
  buildWorkspaceThemeStylesheet,
  getMDXComponents,
  projectComponentModules,
} from '@scriptorium/ui'

interface RuntimeServices {
  server: ScriptoriumServer
  worker: WorkerService
  triggerHandler: TriggerHandler
}

const globalRuntime = globalThis as typeof globalThis & {
  __scriptoriumRuntime?: RuntimeServices
}

function getRuntimeServices() {
  const runtime = (globalRuntime.__scriptoriumRuntime ??= createRuntimeServices())
  runtime.worker.start()
  return runtime
}

export function ensureRuntimeServices() {
  getRuntimeServices()
}

export async function getRuntimeReadiness() {
  return getRuntimeServices().server.getReadiness()
}

export async function getProjectConfig() {
  return getRuntimeServices().server.getProjectConfig()
}

export async function getBundlingCaptions() {
  return getRuntimeServices().server.getBundlingCaptions()
}

export async function getPublishedVersions() {
  return getRuntimeServices().server.getPublishedVersions()
}

export async function getPreparedPage(slugSegments: string[], language?: string) {
  return getRuntimeServices().server.getPreparedPage(slugSegments, language)
}

export async function getProjectComponents(refNameOrSlug: string) {
  return getRuntimeServices().server.getProjectComponents(refNameOrSlug)
}

export async function hasPreparedPage(
  refNameOrSlug: string,
  pageSegments: string[],
  language?: string,
) {
  return getRuntimeServices().server.hasPreparedPage(refNameOrSlug, pageSegments, language)
}

export async function getSidebarTree(refName: string, language?: string) {
  return getRuntimeServices().server.getSidebarTree(refName, language)
}

export async function resolvePreparedPageHref(
  refNameOrSlug: string,
  sourcePath: string,
  href: string,
  language?: string,
) {
  return getRuntimeServices().server.resolvePreparedPageHref(
    refNameOrSlug,
    sourcePath,
    href,
    language,
  )
}

export async function getPreparedSearchIndex(refSlug: string) {
  return getRuntimeServices().server.getPreparedSearchIndex(refSlug)
}

export async function requestRuntimePreparation() {
  await getRuntimeServices().worker.requestPrepare({
    reason: 'manual',
  })
}

export function handleHealthRequest() {
  return getRuntimeServices().server.handleHealthRequest()
}

export function handleReadinessRequest() {
  return getRuntimeServices().server.handleReadinessRequest()
}

export function handleSearchRequest(request: Request) {
  return getRuntimeServices().server.handleSearchRequest(request)
}

export async function handleSourceWebhook(request: Request) {
  const result = await getRuntimeServices().triggerHandler.handle(request)
  return Response.json(result, {
    status: result.status,
  })
}

export function readCurrentAsset(assetSegments: string[]) {
  return getRuntimeServices().server.readCurrentAsset(assetSegments)
}

export { renderPreparedPageArtifact, buildWorkspaceThemeStylesheet, toRefSlug }

function createRuntimeServices(): RuntimeServices {
  const config = loadRuntimeConfig()
  const runtimePaths = resolveRuntimePaths(config)
  const sourceAdapter = createSourceAdapter(config)
  const worker = createWorker(runtimePaths, sourceAdapter)
  const server = createScriptoriumServer({
    generationsDir: runtimePaths.generationsDir,
    stateFile: runtimePaths.stateFile,
    componentModules: projectComponentModules,
  })
  const triggerHandler = createGitHubTriggerHandler({
    secret: config.triggers?.webhook?.secret,
    workerService: worker,
  })

  return {
    server,
    worker,
    triggerHandler,
  }
}

function createWorker(runtimePaths: RuntimePaths, sourceAdapter: SourceAdapter): WorkerService {
  return createWorkerService({
    sourceAdapter,
    runtimePaths,
    bundleProcess: {
      entryPath: path.join(process.cwd(), 'dist', 'bundle-process', 'bundle-process.mjs'),
      cwd: process.cwd(),
    },
    builtInComponentNames: Object.keys(getMDXComponents()),
  })
}

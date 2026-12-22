import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { hasUsableContent, toRefSlug } from '@scriptorium/server-api'
import { renderPreparedPageArtifact } from '@scriptorium/server'
import { BundleQueue } from '@scriptorium/server-worker'
import { buildWorkspaceThemeStylesheet } from '@scriptorium/ui'
import { loadRuntimeConfig, type RuntimeConfig } from '@/config/load-runtime-config'
import { createSite, type Site } from '@/site/create-site'
import { findSiteName } from '@/site/find-site-name'

interface Runtime {
  config: RuntimeConfig
  sites: Map<string, Site>
  started: Promise<unknown>
}

const globalRuntime = globalThis as typeof globalThis & {
  __scriptoriumRuntime?: Runtime
}

function getRuntime() {
  return (globalRuntime.__scriptoriumRuntime ??= createRuntime())
}

function createRuntime(): Runtime {
  const config = loadRuntimeConfig()
  // One queue for all sites, so that at most one bundle process needs memory at a time.
  const bundleQueue = new BundleQueue()
  const sites = new Map(
    Object.keys(config.sites).map((name) => [name, createSite(config, name, bundleQueue)]),
  )

  return {
    config,
    sites,
    started: Promise.all([...sites.values()].map((site) => site.worker.start())),
  }
}

/**
 * Resolves once every site serves what it had prepared before, if it had. Next.js keeps a process
 * whose start failed, which would answer nothing, so a start that fails ends it.
 */
export async function startRuntime() {
  try {
    await getRuntime().started
  } catch (error) {
    console.error('Scriptorium cannot start.', error instanceof Error ? error.message : error)
    process.exit(1)
  }
}

/** The site of the host name the request was sent to, if there is one. */
export async function findCurrentSite() {
  const { config, sites, started } = getRuntime()
  await started
  const name = findSiteName(config, (await headers()).get('host'))
  return name === undefined ? undefined : sites.get(name)
}

async function getCurrentSite() {
  return (await findCurrentSite()) ?? notFound()
}

async function getCurrentServer() {
  return (await getCurrentSite()).server
}

export async function getRuntimeReadiness() {
  return (await getCurrentServer()).getReadiness()
}

export async function getProjectConfig() {
  return (await getCurrentServer()).getProjectConfig()
}

export async function getBundlingCaptions() {
  return (await getCurrentServer()).getBundlingCaptions()
}

export async function getPublishedVersions() {
  return (await getCurrentServer()).getPublishedVersions()
}

export async function getPreparedPage(slugSegments: string[], language?: string) {
  return (await getCurrentServer()).getPreparedPage(slugSegments, language)
}

export async function getProjectComponents(refNameOrSlug: string) {
  return (await getCurrentServer()).getProjectComponents(refNameOrSlug)
}

export async function hasPreparedPage(
  refNameOrSlug: string,
  pageSegments: string[],
  language?: string,
) {
  return (await getCurrentServer()).hasPreparedPage(refNameOrSlug, pageSegments, language)
}

export async function getSidebarTree(refName: string, language?: string) {
  return (await getCurrentServer()).getSidebarTree(refName, language)
}

export async function resolvePreparedPageHref(
  refNameOrSlug: string,
  sourcePath: string,
  href: string,
  language?: string,
) {
  return (await getCurrentServer()).resolvePreparedPageHref(
    refNameOrSlug,
    sourcePath,
    href,
    language,
  )
}

/** Whether the process answers; it says nothing about any site. */
export function handleHealthRequest() {
  return new Response(null, { status: 204 })
}

/**
 * The readiness of the site a visitor is on. A probe asks by address instead of host name and
 * gets the instance: ready once one site has content, so that a project that cannot be built
 * never keeps the others offline.
 */
export async function handleReadinessRequest() {
  const site = await findCurrentSite()
  if (site) return site.server.handleReadinessRequest()

  const sites = await Promise.all(
    [...getRuntime().sites].map(
      async ([name, { server }]) => [name, await server.getReadiness()] as const,
    ),
  )
  return Response.json(
    { sites: Object.fromEntries(sites.map(([name, { state }]) => [name, state.kind])) },
    { status: sites.some(([, readiness]) => hasUsableContent(readiness)) ? 200 : 503 },
  )
}

export async function handleSearchRequest(request: Request) {
  return (await getCurrentServer()).handleSearchRequest(request)
}

export async function handleSourceWebhook(request: Request) {
  const result = await (await getCurrentSite()).triggerHandler.handle(request)
  return Response.json(result, {
    status: result.status,
  })
}

export async function readCurrentAsset(assetSegments: string[]) {
  return (await getCurrentServer()).readCurrentAsset(assetSegments)
}

export { renderPreparedPageArtifact, buildWorkspaceThemeStylesheet, toRefSlug }

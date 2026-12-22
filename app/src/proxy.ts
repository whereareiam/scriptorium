import { readFile } from 'node:fs/promises'
import { NextResponse, type NextRequest } from 'next/server'
import {
  loadRuntimeConfig,
  resolveSitePaths,
  type RuntimeConfig,
} from './config/load-runtime-config'
import { edgeCacheControl, isEdgeCacheCandidate } from './cache/edge-cache-policy'
import { LANGUAGE_HEADER, readPathLanguage } from './language/language-header'
import { findSiteName } from './site/find-site-name'

let runtimeConfig: RuntimeConfig | undefined

export async function proxy(request: NextRequest) {
  const hasContent = isEdgeCacheCandidate(request) && (await hasPreparedContent(request))
  const requestHeaders = new Headers(request.headers)
  requestHeaders.delete(LANGUAGE_HEADER)
  const language = readPathLanguage(request.nextUrl.pathname)
  if (language) {
    requestHeaders.set(LANGUAGE_HEADER, language)
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  response.headers.set('CDN-Cache-Control', edgeCacheControl(request, hasContent))
  return response
}

/** Whether the site of the request has content; warmup and unknown hosts are never shared-cacheable. */
async function hasPreparedContent(request: NextRequest) {
  runtimeConfig ??= loadRuntimeConfig()
  const siteName = findSiteName(runtimeConfig, request.headers.get('host'))
  if (!siteName) return false

  try {
    const { stateFile } = resolveSitePaths(runtimeConfig, siteName)
    const state = JSON.parse(await readFile(stateFile, 'utf8'))
    return Boolean(state.activeGenerationId && state.lastSuccessfulPreparedAt)
  } catch {
    return false
  }
}

export const config = {
  matcher: [
    '/',
    '/docs/:path*',
    '/:lang/docs/:path*',
    '/assets/:path*',
    '/api/search',
    '/api/health/:path*',
  ],
}

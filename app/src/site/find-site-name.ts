import type { RuntimeConfig } from '@/config/load-runtime-config'

/** The site that answers to the `Host` header of a request, if any does. */
export function findSiteName({ sites }: Pick<RuntimeConfig, 'sites'>, hostHeader: string | null) {
  const entries = Object.entries(sites)
  const [[onlyName, only]] = entries
  if (entries.length === 1 && only.hosts.length === 0) return onlyName

  const host = hostHeader?.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')
  return entries.find(([, site]) => host && site.hosts.includes(host))?.[0]
}

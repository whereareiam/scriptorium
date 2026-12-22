import { cp } from 'node:fs/promises'
import path from 'node:path'
import type { ServedBundleTranslation, ServedBundleVersion } from '@scriptorium/server-api'
import type { RecordedGeneration, RecordedVersion } from './bundle-record'

/**
 * Copies the prepared files of a version from the active generation, when they were built from
 * the same content. A copy keeps each generation whole, so older ones can be removed.
 */
export async function reuseVersion(
  active: RecordedGeneration | undefined,
  name: string,
  fingerprint: string,
  generationDir: string,
): Promise<RecordedVersion | undefined> {
  const recorded = active?.record.versions[name]
  if (!active || recorded?.fingerprint !== fingerprint) return undefined

  const take = async (sourcePath: string) => {
    const target = path.join(generationDir, path.relative(active.generationDir, sourcePath))
    await cp(sourcePath, target, { recursive: true })
    return target
  }
  const takeEdition = async (edition: ServedBundleVersion | ServedBundleTranslation) => ({
    pageIndexPath: await take(edition.pageIndexPath),
    pageTreePath: await take(edition.pageTreePath),
    pageArtifactsDir: await take(edition.pageArtifactsDir),
    searchIndexPath: await take(edition.searchIndexPath),
  })

  const { served } = recorded
  const translations: ServedBundleTranslation[] = []
  for (const translation of served.translations ?? []) {
    translations.push({ language: translation.language, ...(await takeEdition(translation)) })
  }

  return {
    ...recorded,
    served: {
      name: served.name,
      slug: served.slug,
      kind: served.kind,
      ...(await takeEdition(served)),
      ...(served.componentsPath ? { componentsPath: await take(served.componentsPath) } : {}),
      ...(translations.length > 0 ? { translations } : {}),
    },
  }
}

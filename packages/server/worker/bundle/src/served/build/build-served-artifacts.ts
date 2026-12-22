import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { AdvancedIndex } from 'fumadocs-core/search/server'
import type { BundleMessage, BundleResult, BundleTotals } from '@scriptorium/server-worker-api'
import {
  toDocsBasePath,
  type ServedBundleManifest,
  type ServedBundleTranslation,
  type ServedBundleVersion,
} from '@scriptorium/server-api'
import type { StagedBundle, StagedTranslation } from '../../build-project-bundle'
import { buildAdvancedIndex } from '../../search/build/build-advanced-index'
import { buildBreadcrumbs } from '../../search/build/build-breadcrumbs'
import { countSearchRecords, exportSearchIndex } from '../../search/build/export-search-index'
import { loadSearchSource } from '../../search/load-search-source'
import type { BundleRecord, RecordedGeneration, RecordedVersion } from '../../reuse/bundle-record'
import { releaseMemory, type PageBreak } from '../../resource-use'
import { reuseVersion } from '../../reuse/reuse-version'
import { bundleProjectComponents } from '../../components/bundle-project-components'
import { buildPageArtifacts } from './build-page-artifacts'
import { writePageArtifact } from '../write/write-page-artifact'
import { writePageIndex } from '../write/write-page-index'
import { writePageTree } from '../write/write-page-tree'

export interface BuiltServedArtifacts {
  manifest: ServedBundleManifest
  versions: BundleRecord['versions']
  result: BundleResult
}

interface BuildOptions {
  /** Names of Scriptorium's own MDX components, which project components must not shadow. */
  builtInComponentNames?: Iterable<string>
  pageBreak: PageBreak
  report: (message: BundleMessage) => void
}

/** Prepares every version, taking those that did not change from the active generation. */
export async function buildServedArtifacts(
  bundle: StagedBundle,
  generationDir: string,
  options: BuildOptions & {
    active?: RecordedGeneration
    versionFingerprints: Record<string, string>
  },
): Promise<BuiltServedArtifacts> {
  const versions: BundleRecord['versions'] = {}
  const result: BundleResult = {
    artifactBytes: 0,
    pageCount: 0,
    searchDocumentCount: 0,
    versionCount: bundle.versions.length,
    reusedVersionCount: 0,
  }

  for (const version of bundle.versions) {
    const startedAt = Date.now()
    options.report({ type: 'version-started', name: version.name })

    const fingerprint = options.versionFingerprints[version.name]
    const reused = await reuseVersion(options.active, version.name, fingerprint, generationDir)
    const recorded = reused ?? {
      fingerprint,
      ...(await buildVersion(bundle, version, generationDir, options)),
    }

    versions[version.name] = recorded
    result.artifactBytes += recorded.totals.artifactBytes
    result.pageCount += recorded.totals.pageCount
    result.searchDocumentCount += recorded.totals.searchDocumentCount
    if (reused) result.reusedVersionCount += 1

    options.report({
      type: 'version-finished',
      name: version.name,
      durationMs: Date.now() - startedAt,
      reused: Boolean(reused),
      rssBytes: process.memoryUsage().rss,
    })
  }

  return {
    manifest: {
      generatedAt: bundle.generatedAt,
      project: bundle.project,
      currentAssetsDir: bundle.currentAssetsDir,
      versions: bundle.versions.map((version) => versions[version.name].served),
    },
    versions,
    result,
  }
}

async function buildVersion(
  bundle: StagedBundle,
  version: StagedBundle['versions'][number],
  generationDir: string,
  options: BuildOptions,
): Promise<Omit<RecordedVersion, 'fingerprint'>> {
  const totals: BundleTotals = { artifactBytes: 0, pageCount: 0, searchDocumentCount: 0 }
  options.report({ type: 'phase', phase: 'preparing-content' })
  const componentsPath = await buildProjectComponents(
    version,
    generationDir,
    totals,
    options.builtInComponentNames,
  )
  const defaultEdition = await buildEdition(bundle, version, generationDir, totals, options)
  const translations: ServedBundleTranslation[] = []
  for (const translation of version.translations) {
    options.report({ type: 'phase', phase: 'preparing-content' })
    const edition = await buildEdition(
      bundle,
      version,
      path.join(generationDir, 'translations', translation.language),
      totals,
      options,
      translation,
    )
    translations.push({
      language: translation.language,
      ...edition,
    })
  }

  return {
    served: {
      name: version.name,
      slug: version.slug,
      kind: version.kind,
      ...defaultEdition,
      ...(componentsPath ? { componentsPath } : {}),
      ...(translations.length > 0 ? { translations } : {}),
    },
    totals,
  }
}

async function buildProjectComponents(
  version: StagedBundle['versions'][number],
  generationDir: string,
  totals: BundleTotals,
  builtInComponentNames?: Iterable<string>,
) {
  if (!version.componentsDir) {
    return undefined
  }

  let code
  try {
    code = await bundleProjectComponents(version.componentsDir, builtInComponentNames)
  } catch (error) {
    throw new Error(
      `Ref "${version.name}": ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }

  if (!code) {
    return undefined
  }

  const componentsPath = path.join(generationDir, 'components', `${version.slug}.cjs`)
  await mkdir(path.dirname(componentsPath), { recursive: true })
  await writeFile(componentsPath, code)
  totals.artifactBytes += Buffer.byteLength(code)
  return componentsPath
}

/**
 * Prepares the pages, sidebar and search index of one edition of a version: the default
 * language when `translation` is absent, otherwise that translated language.
 */
async function buildEdition(
  bundle: StagedBundle,
  version: StagedBundle['versions'][number],
  rootDir: string,
  totals: BundleTotals,
  options: BuildOptions,
  translation?: StagedTranslation,
) {
  const searchDir = path.join(rootDir, 'search')
  const pageIndexesDir = path.join(rootDir, 'page-indexes')
  const pageTreesDir = path.join(rootDir, 'page-trees')
  const pageArtifactsRootDir = path.join(rootDir, 'page-artifacts')
  await Promise.all([
    mkdir(searchDir, { recursive: true }),
    mkdir(pageIndexesDir, { recursive: true }),
    mkdir(pageTreesDir, { recursive: true }),
    mkdir(pageArtifactsRootDir, { recursive: true }),
  ])

  const source = await loadSearchSource(
    bundle,
    version.name,
    translation
      ? {
          contentDir: translation.contentDir,
          baseUrl: toDocsBasePath(bundle.project, translation.language),
        }
      : {},
  )
  const builtPages = await buildPageArtifacts(source, version.slug, options.pageBreak, translation)
  const pageArtifactsDir = path.join(pageArtifactsRootDir, version.slug)
  const pageIndexPath = path.join(pageIndexesDir, `${version.slug}.json`)
  const pageTreePath = path.join(pageTreesDir, `${version.slug}.json`)

  for (const builtPage of builtPages.artifacts) {
    totals.artifactBytes += await writePageArtifact(
      pageArtifactsDir,
      builtPage.entry.artifactPath,
      builtPage.artifact,
    )
  }

  totals.artifactBytes += await writePageIndex(
    pageIndexPath,
    builtPages.artifacts.map((entry) => entry.entry),
  )
  totals.artifactBytes += await writePageTree(pageTreePath, builtPages.tree)
  totals.pageCount += builtPages.artifacts.length

  options.report({ type: 'phase', phase: 'preparing-search' })
  const indexes: AdvancedIndex[] = []
  for (const page of source.getPages()) {
    const builtPage = builtPages.artifacts.find((entry) => entry.artifact.url === page.url)
    if (!builtPage) {
      continue
    }

    const index = await buildAdvancedIndex({
      path: page.path,
      url: page.url,
      data: {
        title: page.data.title,
        description: page.data.description,
        structuredData: builtPage.artifact.renderer
          .structuredData as AdvancedIndex['structuredData'],
      },
    })
    indexes.push({
      ...index,
      breadcrumbs: index.breadcrumbs ?? buildBreadcrumbs(source, page),
    })
    totals.searchDocumentCount += countSearchRecords(index)
  }

  const searchIndexPath = path.join(searchDir, `${version.slug}.json`)
  releaseMemory()
  const searchBody = await exportSearchIndex(indexes)
  releaseMemory()
  await writeFile(searchIndexPath, searchBody)
  totals.artifactBytes += Buffer.byteLength(searchBody)

  return {
    pageIndexPath,
    pageTreePath,
    pageArtifactsDir,
    searchIndexPath,
  }
}

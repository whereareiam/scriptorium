import path from 'node:path'
import type { ScriptoriumProjectConfig } from '@scriptorium/server-api'
import type { BundleJob, BundleMessage, WorkerProject } from '@scriptorium/server-worker-api'
import type { SourceAdapter } from '@scriptorium/source-api'
import { buildProjectBundle } from './build-project-bundle'
import { writeServedBundleManifest } from './content'
import { readBundleRecord, writeBundleRecord } from './reuse/bundle-record'
import { getBundleFingerprints } from './reuse/content-fingerprint'
import { createPageBreak } from './resource-use'
import { buildServedArtifacts } from './served/build/build-served-artifacts'

export interface BundleSource {
  sourceAdapter: SourceAdapter
  loadProject: (projectRoot: string) => Promise<{
    project: ScriptoriumProjectConfig
    workerProject: WorkerProject
  }>
}

/** Fetches the source and bundles it into the job's generation; returns how the job ended. */
export async function runBundleJob(
  job: BundleJob,
  source: BundleSource,
  report: (message: BundleMessage) => void,
): Promise<BundleMessage> {
  try {
    const bundleDir = path.join(job.generationDir, 'bundle')
    const { projectRoot, repository } = await source.sourceAdapter.prepareRepository()
    const stagedBundle = await buildProjectBundle({
      projectRoot,
      outputDir: bundleDir,
      repository,
      loadProject: source.loadProject,
    })

    const fingerprints = await getBundleFingerprints(bundleDir, stagedBundle)
    const active = await readBundleRecord(job.activeGenerationDir)
    if (active?.record.fingerprint === fingerprints.bundle) return { type: 'unchanged' }

    const built = await buildServedArtifacts(stagedBundle, job.generationDir, {
      active,
      versionFingerprints: fingerprints.versions,
      builtInComponentNames: job.builtInComponentNames,
      pageBreak: createPageBreak({ serving: Boolean(active) }),
      report,
    })
    await writeBundleRecord(job.generationDir, {
      fingerprint: fingerprints.bundle,
      versions: built.versions,
    })
    await writeServedBundleManifest(bundleDir, built.manifest)
    return { type: 'built', result: built.result }
  } catch (error) {
    return { type: 'failed', error: error instanceof Error ? error.message : String(error) }
  }
}

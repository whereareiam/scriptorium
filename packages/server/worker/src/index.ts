import path from 'node:path'
import type { BundleResult, WorkerService } from '@scriptorium/server-worker-api'
import type { SourceAdapter } from '@scriptorium/source-api'
import {
  BundleProcess,
  BundlingLogger,
  createPreparationController,
  getBundlerIdentity,
  type BundleQueue,
  type RuntimePaths,
} from './preparation'

export { BundleQueue, type RuntimePaths } from './preparation'

export function createWorkerService(options: {
  /** The site whose content it prepares, as named in the logs. */
  name: string
  sourceAdapter: Pick<SourceAdapter, 'type' | 'startBackgroundServices'>
  runtimePaths: RuntimePaths
  /** Shared by the workers whose bundle processes must not run beside each other. */
  bundleQueue: BundleQueue
  /**
   * The script that serves a bundle job, in a folder of its own files, its arguments, and the
   * directory it finds its configuration in.
   */
  bundleProcess: { entryPath: string; args: string[]; cwd: string }
  /** Names of the MDX components the app provides; project components must not shadow them. */
  builtInComponentNames?: Iterable<string>
}): WorkerService {
  const logger = new BundlingLogger(options.name, options.sourceAdapter.type)
  const bundleProcess = new BundleProcess(options.bundleProcess)
  const preparationController = createPreparationController<BundleResult>({
    runtimePaths: options.runtimePaths,
    bundleQueue: options.bundleQueue,
    getBundlerIdentity: () =>
      getBundlerIdentity(options.bundleProcess.entryPath, options.runtimePaths.generationsDir),
    logger,
    getCompletionPayload(value) {
      return {
        artifact_bytes: value.artifactBytes,
        page_count: value.pageCount,
        ref_count: value.versionCount,
        reused_ref_count: value.reusedVersionCount,
        search_document_count: value.searchDocumentCount,
      }
    },
    prepare({ generationId, generationDir, activeGenerationId, request, setPhase }) {
      const context = {
        run_id: generationId,
        trigger_reason: request?.reason,
        event_name: request?.event,
      }

      return bundleProcess.run(
        {
          generationDir,
          activeGenerationDir: activeGenerationId
            ? path.join(options.runtimePaths.generationsDir, activeGenerationId)
            : undefined,
          builtInComponentNames: [...(options.builtInComponentNames ?? [])],
        },
        (message) => {
          if (message.type === 'phase') {
            setPhase(message.phase)
          } else if (message.type === 'version-started') {
            logger.emit('bundle_ref_started', { ...context, ref_name: message.name })
          } else {
            logger.emit('bundle_ref_finished', {
              ...context,
              ref_name: message.name,
              duration_ms: message.durationMs,
              reused: message.reused,
              bundle_process_rss_bytes: message.rssBytes,
            })
          }
        },
      )
    },
    activate: async () => undefined,
  })

  let started = false
  let backgroundServiceHandle: { close(): void } | null = null

  return {
    async start() {
      await preparationController.restore()
      if (started) {
        return
      }

      started = true
      void preparationController.requestPrepare({
        reason: 'manual',
      })

      if (options.sourceAdapter.startBackgroundServices) {
        backgroundServiceHandle = options.sourceAdapter.startBackgroundServices({
          requestPrepare: (request) => preparationController.requestPrepare(request),
        })
      }
    },
    requestPrepare(request) {
      return preparationController.requestPrepare(request)
    },
    close() {
      backgroundServiceHandle?.close()
      backgroundServiceHandle = null
      bundleProcess.close()
    },
  }
}

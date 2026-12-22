import path from 'node:path'
import type { BundleResult, WorkerService } from '@scriptorium/server-worker-api'
import type { SourceAdapter } from '@scriptorium/source-api'
import {
  BundleProcess,
  BundlingLogger,
  createPreparationController,
  type RuntimePaths,
} from './preparation'

export { type RuntimePaths } from './preparation'

export function createWorkerService(options: {
  sourceAdapter: Pick<SourceAdapter, 'type' | 'startBackgroundServices'>
  runtimePaths: RuntimePaths
  /** The script that serves a bundle job, and the directory it finds its configuration in. */
  bundleProcess: { entryPath: string; cwd: string }
  /** Names of the MDX components the app provides; project components must not shadow them. */
  builtInComponentNames?: Iterable<string>
}): WorkerService {
  const logger = new BundlingLogger(options.sourceAdapter.type)
  const bundleProcess = new BundleProcess(options.bundleProcess)
  const preparationController = createPreparationController<BundleResult>({
    runtimePaths: options.runtimePaths,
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
    start() {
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

import type { BundleJob, BundleMessage } from '@scriptorium/server-worker-api'
import { runBundleJob, type BundleSource } from './run-bundle-job'

/**
 * Runs the one job this process was started for. The server closes the channel when it has the
 * outcome, and the channel also closes when the server stops, so no bundler is left behind.
 */
export function serveBundleJob(source: BundleSource) {
  if (!process.send) throw new Error('The bundle process is started by the Scriptorium server.')

  const send = (message: BundleMessage) => void process.send!(message)
  process.once('disconnect', () => process.exit())
  process.once('message', async (job) => {
    send(await runBundleJob(job as BundleJob, source, send))
  })
}

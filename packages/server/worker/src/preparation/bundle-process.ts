import { spawn, type ChildProcess } from 'node:child_process'
import type { BundleJob, BundleMessage, BundleResult } from '@scriptorium/server-worker-api'

type BundleOutcome = Extract<BundleMessage, { type: 'unchanged' | 'built' | 'failed' }>
type BundleProgress = Exclude<BundleMessage, BundleOutcome>

/**
 * Bundles in a process of its own, one for each job. Compiling a version keeps a process busy for
 * seconds, in which the one that serves visitors has to keep answering; its memory is returned
 * when it exits.
 */
export class BundleProcess {
  private child: ChildProcess | null = null

  constructor(private readonly options: { entryPath: string; args: string[]; cwd: string }) {}

  /**
   * Resolves once the process has exited, so the next job never runs beside it; with null when
   * the content is the same as in the active generation.
   */
  run(job: BundleJob, onProgress: (message: BundleProgress) => void) {
    return new Promise<BundleResult | null>((resolve, reject) => {
      const { entryPath, args, cwd } = this.options
      const child = spawn(process.execPath, [...process.execArgv, entryPath, ...args], {
        cwd,
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      })
      this.child = child
      let outcome: BundleOutcome | undefined

      child.on('message', (raw) => {
        const message = raw as BundleMessage
        if (isOutcome(message)) {
          outcome = message
          // The process exits when its channel closes, so its last message is never cut off.
          child.disconnect()
        } else {
          onProgress(message)
        }
      })
      child.once('error', reject)
      child.once('exit', (code, signal) => {
        this.child = null
        if (!outcome) {
          reject(new Error(`The bundle process stopped with ${signal ?? `exit code ${code}`}.`))
        } else if (outcome.type === 'failed') {
          reject(new Error(outcome.error))
        } else {
          resolve(outcome.type === 'built' ? outcome.result : null)
        }
      })
      child.send(job)
    })
  }

  close() {
    this.child?.kill()
  }
}

function isOutcome(message: BundleMessage): message is BundleOutcome {
  return message.type === 'unchanged' || message.type === 'built' || message.type === 'failed'
}

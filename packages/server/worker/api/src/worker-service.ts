import type { PrepareRequest } from './models/prepare-request'

export interface WorkerService {
  /** Resolves once the content prepared before is served again; the refresh goes on after it. */
  start(): Promise<void>
  requestPrepare(request?: PrepareRequest): Promise<void>
  close?(): void
}

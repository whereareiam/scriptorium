import type { RuntimePhase } from '../model/runtime-phase'

export interface PersistedRuntimeState {
  /** The identity of the bundler that prepared the active generation. */
  preparedBy: string
  phase: RuntimePhase
  startedAt?: string
  finishedAt?: string
  activeGenerationId?: string
  lastSuccessfulPreparedAt?: string
  error?: string
}

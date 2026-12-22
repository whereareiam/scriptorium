export interface BundleTotals {
  artifactBytes: number
  pageCount: number
  searchDocumentCount: number
}

export interface BundleResult extends BundleTotals {
  versionCount: number
  /** How many of the versions were taken from the active generation. */
  reusedVersionCount: number
}

/** What the bundle process reports to the serving process; the last message ends the job. */
export type BundleMessage =
  | { type: 'phase'; phase: 'preparing-content' | 'preparing-search' }
  | { type: 'version-started'; name: string }
  | {
      type: 'version-finished'
      name: string
      durationMs: number
      reused: boolean
      /** Memory of the bundle process, which the serving process cannot see. */
      rssBytes: number
    }
  | { type: 'unchanged' }
  | { type: 'built'; result: BundleResult }
  | { type: 'failed'; error: string }

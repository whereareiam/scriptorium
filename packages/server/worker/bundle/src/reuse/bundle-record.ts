import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ServedBundleVersion } from '@scriptorium/server-api'
import type { BundleTotals } from '@scriptorium/server-worker-api'

export interface RecordedVersion {
  fingerprint: string
  served: ServedBundleVersion
  totals: BundleTotals
}

/** What a generation was built from, kept in it so that the next one can reuse its versions. */
export interface BundleRecord {
  fingerprint: string
  versions: Record<string, RecordedVersion>
}

export interface RecordedGeneration {
  generationDir: string
  record: BundleRecord
}

const RECORD_FILE_NAME = 'record.json'

export async function writeBundleRecord(generationDir: string, record: BundleRecord) {
  await writeFile(path.join(generationDir, RECORD_FILE_NAME), JSON.stringify(record))
}

export async function readBundleRecord(
  generationDir: string | undefined,
): Promise<RecordedGeneration | undefined> {
  if (!generationDir) return undefined

  const raw = await readFile(path.join(generationDir, RECORD_FILE_NAME), 'utf8')
  return { generationDir, record: JSON.parse(raw) as BundleRecord }
}

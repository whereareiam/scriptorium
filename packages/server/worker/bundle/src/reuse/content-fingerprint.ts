import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { StagedBundle } from '../build-project-bundle'

export interface BundleFingerprints {
  /** Changes when anything that is served changes. */
  bundle: string
  /** By version name; changes when the prepared files of that version would. */
  versions: Record<string, string>
}

/** Hash staged docs, expanded includes, assets, version names, and project settings. */
export async function getBundleFingerprints(
  bundleDir: string,
  bundle: Pick<StagedBundle, 'project' | 'versions'>,
): Promise<BundleFingerprints> {
  const versions: BundleFingerprints['versions'] = {}
  for (const { name, kind } of bundle.versions) {
    versions[name] = await getContentFingerprint(path.join(bundleDir, 'versions', name), {
      name,
      kind,
      project: bundle.project,
    })
  }

  return {
    bundle: await getContentFingerprint(path.join(bundleDir, 'current'), {
      project: bundle.project,
      versions: Object.entries(versions),
    }),
    versions,
  }
}

/** Hash the files of a directory together with the settings they are prepared with. */
export async function getContentFingerprint(directory: string, settings: unknown): Promise<string> {
  const hash = createHash('sha256')
  hash.update(JSON.stringify(settings))
  await visit(directory, '')
  return hash.digest('hex')

  async function visit(directory: string, prefix: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      const relative = `${prefix}${entry.name}`
      const filePath = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        hash.update(`dir:${relative}\0`)
        await visit(filePath, `${relative}/`)
      } else {
        const bytes = await readFile(filePath)
        hash.update(`file:${relative}\0${bytes.length}\0`)
        hash.update(bytes)
      }
    }
  }
}

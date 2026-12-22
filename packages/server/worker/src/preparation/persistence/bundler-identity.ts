import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * Identifies what writes the generations of a folder: the built files of the bundle process, and
 * the folder, whose paths the generations contain. Content of another identity may have a shape
 * this server cannot read, and is prepared again.
 */
export async function getBundlerIdentity(bundleProcessEntry: string, generationsDir: string) {
  const directory = path.dirname(bundleProcessEntry)
  const hash = createHash('sha256').update(generationsDir)
  const entries = await readdir(directory, { withFileTypes: true })
  const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name)
  for (const file of files.sort()) {
    hash.update(`\0${file}\0`).update(await readFile(path.join(directory, file)))
  }
  return hash.digest('hex')
}

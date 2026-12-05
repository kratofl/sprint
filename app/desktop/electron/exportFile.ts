import { randomUUID } from 'node:crypto'
import { realpath, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * The file the driver picked, in its folder as the disk really has it: junctions, symlinks, `subst`
 * drives and 8.3 short names resolved. This is the path the host checks against the game's folder
 * and the one written, so a link cannot pass the check and then lead the write into the game (#190).
 * The promise `realpath` is the OS's own resolution (`fs.realpath.native`), not Node's JS walk.
 */
export async function resolvedDestination(filePath: string): Promise<string> {
  return path.join(await realpath(path.dirname(filePath)), path.basename(filePath))
}

/**
 * Writes `bytes` to `filePath` through a new file beside it that is then renamed over it. A link
 * already at `filePath` (symbolic or hard) is replaced, never written through, so its target keeps
 * its contents. The temporary file is removed when the write fails.
 */
export async function replaceFile(filePath: string, bytes: Uint8Array): Promise<void> {
  const temporary = path.join(path.dirname(filePath), `.${path.basename(filePath)}.${randomUUID()}.tmp`)
  try {
    // `wx`: never opens something already there, a link included.
    await writeFile(temporary, bytes, { flag: 'wx' })
    await rename(temporary, filePath)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined)
    throw error
  }
}

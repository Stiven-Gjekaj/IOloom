// Makes a built-in library from a copy of the QElectroTech element collection.
// The download script calls it at build time. It uses Node, but not Electron.
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'

import { INDEX_FILE, indexFileText } from './builtin-library'
import { findElmt } from './files'

/** The license file of the collection. The installer must hold it (CC-BY 3.0). */
export const LICENSE_FILE = 'ELEMENTS.LICENSE'

/**
 * Copies each `.elmt` file and the license file from `source` to `target`, with the same
 * folders, and writes the index file. The other files of the collection stay out.
 * Gives the number of elements.
 */
export async function makeCollection(source: string, target: string): Promise<number> {
  const files = await findElmt(source)
  for (const file of files) {
    const to = join(target, relative(source, file))
    await mkdir(dirname(to), { recursive: true })
    await copyFile(file, to)
  }
  await mkdir(target, { recursive: true })
  await copyFile(join(source, LICENSE_FILE), join(target, LICENSE_FILE))
  await writeFile(join(target, INDEX_FILE), await indexFileText(target), 'utf8')
  return files.length
}

// Makes a built-in library from a copy of the QElectroTech element collection.
// The download script calls it at build time. It uses Node, but not Electron.
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'

import { INDEX_FILE, indexFileText } from './builtin-library'
import { findElmt } from './files'

/** The license file of the collection. The installer must hold it (CC-BY 3.0). */
export const LICENSE_FILE = 'ELEMENTS.LICENSE'

/** The file that gives the credit that CC-BY 3.0 requires: the work, its authors, its source, and the license. */
export const CREDIT_FILE = 'CREDITS.txt'

/** The source of a copy of the collection. */
export interface CollectionSource {
  /** The GitHub repository, as "owner/name". */
  repository: string
  commit: string
}

export const creditText = (from: CollectionSource): string =>
  [
    'The QElectroTech element collection',
    'Authors: the QElectroTech team and the contributors of the collection (https://qelectrotech.org).',
    `Source: https://github.com/${from.repository}, commit ${from.commit}.`,
    'License: Creative Commons Attribution 3.0 (https://creativecommons.org/licenses/by/3.0/).',
    `See ${LICENSE_FILE} for the full terms.`,
    'IOloom copies the .elmt files with no change. It adds the index file index.json.',
    '',
  ].join('\n')

/**
 * Copies each `.elmt` file and the license file from `source` to `target`, with the same
 * folders, and writes the credit file and the index file. The other files of the collection stay out.
 * Gives the number of elements.
 */
export async function makeCollection(source: string, target: string, from: CollectionSource): Promise<number> {
  const files = await findElmt(source)
  for (const file of files) {
    const to = join(target, relative(source, file))
    await mkdir(dirname(to), { recursive: true })
    await copyFile(file, to)
  }
  await mkdir(target, { recursive: true })
  await copyFile(join(source, LICENSE_FILE), join(target, LICENSE_FILE))
  await writeFile(join(target, CREDIT_FILE), creditText(from), 'utf8')
  await writeFile(join(target, INDEX_FILE), await indexFileText(target), 'utf8')
  return files.length
}

// A built-in symbol library: a folder of `.elmt` files that the installer holds.
// The user cannot change it. This file runs in the Electron main process. It uses Node, but not Electron.
import { access, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'

import { readElmt } from '../qet/read-elmt'
import { renderSvg } from '../qet/render-svg'
import type { FileError, ListResult } from './api'
import { elmtPath, findElmt, message, toPosix } from './files'
import { type SymbolEntry, toEntry } from './library-index'

/** The name of the index file in the top folder of a built-in library. */
export const INDEX_FILE = 'index.json'

/** The format of the index file. Change it when the shape of `ListResult` changes. */
export const INDEX_VERSION = 1

interface IndexFile extends ListResult {
  version: number
}

/** Reads each element under a folder, and gives the entries and the files that do not load. */
export async function buildIndex(root: string): Promise<ListResult> {
  const entries: SymbolEntry[] = []
  const errors: FileError[] = []
  for (const file of await findElmt(root)) {
    const id = toPosix(relative(root, file))
    try {
      entries.push(toEntry(id, readElmt(await readFile(file, 'utf8'))))
    } catch (e) {
      errors.push({ path: id, message: message(e) })
    }
  }
  return { entries, errors }
}

/** Gives the text of the index file of a folder. The download script writes it. */
export async function indexFileText(root: string): Promise<string> {
  const index: IndexFile = { version: INDEX_VERSION, ...(await buildIndex(root)) }
  return JSON.stringify(index)
}

const exists = (p: string): Promise<boolean> =>
  access(p).then(
    () => true,
    () => false,
  )

export class BuiltinLibrary {
  readonly root: string
  private cached: Promise<ListResult> | null = null

  constructor(root: string) {
    this.root = resolve(root)
  }

  /**
   * Gives the elements of the library. It reads the index file if it is there and has the
   * current format. Else it reads each element. A missing folder is an empty library.
   * The library does not change, so the result is kept.
   */
  list(): Promise<ListResult> {
    this.cached ??= this.load()
    return this.cached
  }

  private async load(): Promise<ListResult> {
    if (!(await exists(this.root))) return { entries: [], errors: [] }
    const index = join(this.root, INDEX_FILE)
    if (await exists(index)) {
      const data = JSON.parse(await readFile(index, 'utf8')) as Partial<IndexFile>
      if (data.version === INDEX_VERSION && Array.isArray(data.entries) && Array.isArray(data.errors)) {
        return { entries: data.entries, errors: data.errors }
      }
    }
    return buildIndex(this.root)
  }

  /** Gives the `.elmt` text of one element of the library. */
  xml(id: string): Promise<string> {
    return readFile(elmtPath(this.root, id), 'utf8')
  }

  /** Draws one element of the library as SVG. */
  async svg(id: string): Promise<string> {
    return renderSvg(readElmt(await this.xml(id)), { showTerminals: false, scale: 1 })
  }
}

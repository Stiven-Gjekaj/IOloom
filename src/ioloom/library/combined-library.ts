// Many symbol libraries as one: the built-in libraries and the user library.
// This file has no dependency on Node, Electron, or React.
import type { ImportResult, ListResult } from './api'

/** One library in the combined library. */
export interface LibrarySource {
  /** The first part of each symbol ID of this library, for example "qet". It has no "/". */
  key: string
  /** The name of the library in the browser. It is the first folder of each symbol. */
  label: string
  list(): Promise<ListResult>
  svg(id: string): Promise<string>
  xml(id: string): Promise<string>
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export class CombinedLibrary {
  private readonly sources: LibrarySource[]

  constructor(sources: LibrarySource[]) {
    const keys = new Set<string>()
    for (const s of sources) {
      if (s.key === '' || s.key.includes('/') || keys.has(s.key))
        throw new Error(`The library key "${s.key}" is not valid.`)
      keys.add(s.key)
    }
    this.sources = sources
  }

  /** Gives the symbol ID in the combined library of a path in one library. */
  static qualify(key: string, id: string): string {
    return `${key}/${id}`
  }

  /**
   * Gives the elements of all libraries. Each ID starts with the key of its library, and each
   * category starts with the name of its library. A library that does not load gives an error
   * and does not stop the others.
   */
  async list(): Promise<ListResult> {
    const result: ListResult = { entries: [], errors: [] }
    for (const s of this.sources) {
      let r: ListResult
      try {
        r = await s.list()
      } catch (e) {
        result.errors.push({ path: s.label, message: message(e) })
        continue
      }
      for (const e of r.entries) {
        result.entries.push({ ...e, id: CombinedLibrary.qualify(s.key, e.id), category: [s.label, ...e.category] })
      }
      for (const f of r.errors) result.errors.push({ ...f, path: CombinedLibrary.qualify(s.key, f.path) })
    }
    return result
  }

  // Finds the library of an ID and the path in it.
  private route(id: string): { source: LibrarySource; path: string } | null {
    const cut = id.indexOf('/')
    const source = cut > 0 ? this.sources.find((s) => s.key === id.slice(0, cut)) : undefined
    return source ? { source, path: id.slice(cut + 1) } : null
  }

  /** Draws one element as SVG. The ID must start with the key of a library. */
  svg(id: string): Promise<string> {
    const r = this.route(id)
    return r ? r.source.svg(r.path) : Promise.reject(new Error(`"${id}" is not a symbol of the library.`))
  }

  /** Gives the `.elmt` text of one element. The ID must start with the key of a library. */
  xml(id: string): Promise<string> {
    const r = this.route(id)
    return r ? r.source.xml(r.path) : Promise.reject(new Error(`"${id}" is not a symbol of the library.`))
  }

  /** Gives the IDs in the combined library of the paths in an import result of one library. */
  static qualifyImport(key: string, r: ImportResult): ImportResult {
    return {
      imported: r.imported.map((id) => CombinedLibrary.qualify(key, id)),
      unchanged: r.unchanged.map((id) => CombinedLibrary.qualify(key, id)),
      failed: r.failed,
    }
  }
}

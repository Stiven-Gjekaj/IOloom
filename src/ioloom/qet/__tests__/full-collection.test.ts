/**
 * @jest-environment node
 */
// The exit test of P2: each element of the QElectroTech collection loads, or gives a clear error.
// It needs the collection on the disk, so it runs only when IOLOOM_QET_ELEMENTS names its folder.
// CI downloads the pinned collection with scripts/download-qet-elements.ts and sets the variable.
import { readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

import { BuiltinLibrary, buildIndex, INDEX_FILE } from '../../library/builtin-library'
import { findElmt, toPosix } from '../../library/files'
import { ElmtError, readElmt } from '../read-elmt'
import { renderSvg } from '../render-svg'

const root = process.env.IOLOOM_QET_ELEMENTS
const run = root ? describe : describe.skip

run('the full QElectroTech collection', () => {
  jest.setTimeout(300_000)

  it('reads and draws each element, and each failure is a clear reader error', async () => {
    const files = await findElmt(root as string)
    expect(files.length).toBeGreaterThan(0)
    const failed: string[] = []
    const unknown = new Map<string, number>()
    for (const file of files) {
      const id = toPosix(relative(root as string, file))
      try {
        const s = readElmt(await readFile(file, 'utf8'))
        expect(renderSvg(s)).toMatch(/^<svg /)
        for (const t of s.unknown) unknown.set(t, (unknown.get(t) ?? 0) + 1)
      } catch (e) {
        // A clear error names the fault in the file. Any other error is a fault of the reader.
        if (!(e instanceof ElmtError)) throw new Error(`${id}: the reader failed: ${String(e)}`)
        failed.push(`${id}: ${e.message}`)
      }
    }
    console.log(`${files.length} elements, ${files.length - failed.length} loaded, ${failed.length} with an error.`)
    expect({ failed, unknown: Object.fromEntries(unknown) }).toEqual({ failed: [], unknown: {} })
  })

  it('has an index file that lists each element', async () => {
    const index = await new BuiltinLibrary(root as string).list()
    expect(index.errors).toEqual([])
    const fresh = await buildIndex(root as string)
    expect(index.entries.map((e) => e.id).sort()).toEqual(fresh.entries.map((e) => e.id).sort())
    expect(JSON.parse(await readFile(join(root as string, INDEX_FILE), 'utf8')).entries).toHaveLength(
      fresh.entries.length,
    )
  })
})

/**
 * @jest-environment node
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { BuiltinLibrary, INDEX_FILE, INDEX_VERSION, indexFileText } from '../builtin-library'

// Each test builds its own folder and elements. The tests do not read the QElectroTech collection.
const elmt = (uuid: string, name: string): string =>
  `<definition type="element" width="20" height="20" hotspot_x="10" hotspot_y="10">` +
  `<uuid uuid="${uuid}"/><names><name lang="en">${name}</name></names>` +
  `<description><line x1="0" y1="0" x2="10" y2="0"/></description></definition>`

let work: string

const put = (path: string, text: string): void => {
  const p = join(work, path)
  mkdirSync(join(p, '..'), { recursive: true })
  writeFileSync(p, text)
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'ioloom-builtin-'))
})

afterEach(() => {
  rmSync(work, { recursive: true, force: true })
})

describe('BuiltinLibrary', () => {
  it('is empty when its folder does not exist', async () => {
    const lib = new BuiltinLibrary(join(work, 'none'))
    expect(await lib.list()).toEqual({ entries: [], errors: [] })
  })

  it('reads the elements when the folder has no index file', async () => {
    put('a/lamp.elmt', elmt('{1}', 'Lamp'))
    put('a/bad.elmt', '<nothing/>')
    const r = await new BuiltinLibrary(work).list()
    expect(r.entries.map((e) => e.id)).toEqual(['a/lamp.elmt'])
    expect(r.errors.map((e) => e.path)).toEqual(['a/bad.elmt'])
  })

  it('reads the index file and not the elements when the index file is there', async () => {
    put('a/lamp.elmt', elmt('{1}', 'Lamp'))
    put(INDEX_FILE, await indexFileText(work))
    // An element that is not in the index stays out: the index is the source of the list.
    put('a/coil.elmt', elmt('{2}', 'Coil'))
    const r = await new BuiltinLibrary(work).list()
    expect(r.entries.map((e) => e.names.en)).toEqual(['Lamp'])
  })

  it('reads the elements when the index file has an old format', async () => {
    put('a/lamp.elmt', elmt('{1}', 'Lamp'))
    put(INDEX_FILE, JSON.stringify({ version: INDEX_VERSION - 1, entries: [], errors: [] }))
    const r = await new BuiltinLibrary(work).list()
    expect(r.entries.map((e) => e.names.en)).toEqual(['Lamp'])
  })

  it('keeps the list after the first read', async () => {
    put('a/lamp.elmt', elmt('{1}', 'Lamp'))
    const lib = new BuiltinLibrary(work)
    const first = await lib.list()
    put('a/coil.elmt', elmt('{2}', 'Coil'))
    expect(await lib.list()).toBe(first)
  })

  it('draws an element as SVG', async () => {
    put('a/lamp.elmt', elmt('{1}', 'Lamp'))
    expect(await new BuiltinLibrary(work).svg('a/lamp.elmt')).toContain('<svg')
    expect(await new BuiltinLibrary(work).xml('a/lamp.elmt')).toBe(elmt('{1}', 'Lamp'))
  })

  it('refuses a path that goes out of the library', async () => {
    put('a/lamp.elmt', elmt('{1}', 'Lamp'))
    put('b/coil.elmt', elmt('{2}', 'Coil'))
    await expect(new BuiltinLibrary(join(work, 'a')).svg('../b/coil.elmt')).rejects.toThrow('not a symbol')
  })
})

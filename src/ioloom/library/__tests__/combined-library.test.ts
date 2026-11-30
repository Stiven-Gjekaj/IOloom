import type { ListResult } from '../api'
import { CombinedLibrary, type LibrarySource } from '../combined-library'

// Each test builds its own fake libraries.
const entry = (id: string, name: string, category: string[] = []) => ({
  id,
  uuid: `{${name}}`,
  names: { en: name },
  category,
})

const source = (key: string, label: string, list: ListResult | Error): LibrarySource => ({
  key,
  label,
  list: () => (list instanceof Error ? Promise.reject(list) : Promise.resolve(list)),
  svg: (id) => Promise.resolve(`<svg id="${key}:${id}"/>`),
  xml: (id) => Promise.resolve(`<definition id="${key}:${id}"/>`),
})

describe('CombinedLibrary', () => {
  it('puts the key before each ID and the label before each category', async () => {
    const lib = new CombinedLibrary([
      source('qet', 'QElectroTech', { entries: [entry('10_electric/lamp.elmt', 'Lamp', ['10_electric'])], errors: [] }),
      source('user', 'User library', {
        entries: [entry('coil.elmt', 'Coil')],
        errors: [{ path: 'bad.elmt', message: 'x' }],
      }),
    ])
    const r = await lib.list()
    expect(r.entries.map((e) => [e.id, e.category])).toEqual([
      ['qet/10_electric/lamp.elmt', ['QElectroTech', '10_electric']],
      ['user/coil.elmt', ['User library']],
    ])
    expect(r.errors).toEqual([{ path: 'user/bad.elmt', message: 'x' }])
  })

  it('gives an error for a library that does not load, and lists the others', async () => {
    const lib = new CombinedLibrary([
      source('qet', 'QElectroTech', new Error('broken index')),
      source('user', 'User library', { entries: [entry('coil.elmt', 'Coil')], errors: [] }),
    ])
    const r = await lib.list()
    expect(r.entries.map((e) => e.id)).toEqual(['user/coil.elmt'])
    expect(r.errors).toEqual([{ path: 'QElectroTech', message: 'broken index' }])
  })

  it('draws a symbol from the library that its key names', async () => {
    const empty = { entries: [], errors: [] }
    const lib = new CombinedLibrary([source('qet', 'Q', empty), source('user', 'U', empty)])
    expect(await lib.svg('user/a/coil.elmt')).toBe('<svg id="user:a/coil.elmt"/>')
    expect(await lib.svg('qet/lamp.elmt')).toBe('<svg id="qet:lamp.elmt"/>')
    expect(await lib.xml('user/a/coil.elmt')).toBe('<definition id="user:a/coil.elmt"/>')
    await expect(lib.xml('none/coil.elmt')).rejects.toThrow('is not a symbol of the library')
  })

  it('refuses an ID with no known key', async () => {
    const lib = new CombinedLibrary([source('user', 'U', { entries: [], errors: [] })])
    await expect(lib.svg('other/coil.elmt')).rejects.toThrow('is not a symbol of the library')
    await expect(lib.svg('coil.elmt')).rejects.toThrow('is not a symbol of the library')
    await expect(lib.svg('/user/coil.elmt')).rejects.toThrow('is not a symbol of the library')
  })

  it('refuses two libraries with the same key, and a key with a "/"', () => {
    const empty = { entries: [], errors: [] }
    expect(() => new CombinedLibrary([source('a', 'A', empty), source('a', 'B', empty)])).toThrow('not valid')
    expect(() => new CombinedLibrary([source('a/b', 'A', empty)])).toThrow('not valid')
  })

  it('puts the key before the paths of an import result', () => {
    expect(
      CombinedLibrary.qualifyImport('user', {
        imported: ['a.elmt'],
        unchanged: ['b.elmt'],
        failed: [{ path: '/tmp/c.elmt', message: 'x' }],
      }),
    ).toEqual({
      imported: ['user/a.elmt'],
      unchanged: ['user/b.elmt'],
      failed: [{ path: '/tmp/c.elmt', message: 'x' }],
    })
  })
})

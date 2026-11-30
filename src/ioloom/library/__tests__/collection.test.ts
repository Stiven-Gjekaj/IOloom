/**
 * @jest-environment node
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { BuiltinLibrary, INDEX_FILE } from '../builtin-library'
import { CREDIT_FILE, LICENSE_FILE, makeCollection } from '../collection'

// The test builds a small collection of its own. It does not read the QElectroTech collection.
const elmt = (uuid: string, name: string): string =>
  `<definition type="element" width="20" height="20" hotspot_x="10" hotspot_y="10">` +
  `<uuid uuid="${uuid}"/><names><name lang="en">${name}</name></names>` +
  `<description><line x1="0" y1="0" x2="10" y2="0"/></description></definition>`

const from = { repository: 'owner/elements', commit: 'abc123' }
let work: string
const put = (path: string, text: string): void => {
  const p = join(work, 'source', path)
  mkdirSync(join(p, '..'), { recursive: true })
  writeFileSync(p, text)
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'ioloom-collection-'))
})

afterEach(() => {
  rmSync(work, { recursive: true, force: true })
})

describe('makeCollection', () => {
  it('copies the elements and the license, leaves the other files out, and writes the index', async () => {
    put('10_electric/lamp.elmt', elmt('{1}', 'Lamp'))
    put('10_electric/qet_directory', '<qet-directory/>')
    put('README.md', 'readme')
    put(LICENSE_FILE, 'CC-BY 3.0')
    const target = join(work, 'target')

    expect(await makeCollection(join(work, 'source'), target, from)).toBe(1)

    expect(readFileSync(join(target, LICENSE_FILE), 'utf8')).toBe('CC-BY 3.0')
    expect(existsSync(join(target, '10_electric', 'lamp.elmt'))).toBe(true)
    expect(existsSync(join(target, '10_electric', 'qet_directory'))).toBe(false)
    expect(existsSync(join(target, 'README.md'))).toBe(false)
    expect(existsSync(join(target, INDEX_FILE))).toBe(true)
    const credit = readFileSync(join(target, CREDIT_FILE), 'utf8')
    expect(credit).toContain('https://github.com/owner/elements, commit abc123')
    expect(credit).toContain('https://creativecommons.org/licenses/by/3.0/')
    const r = await new BuiltinLibrary(target).list()
    expect(r.entries.map((e) => e.id)).toEqual(['10_electric/lamp.elmt'])
  })

  it('fails when the collection has no license file', async () => {
    put('lamp.elmt', elmt('{1}', 'Lamp'))
    await expect(makeCollection(join(work, 'source'), join(work, 'target'), from)).rejects.toThrow(LICENSE_FILE)
  })
})

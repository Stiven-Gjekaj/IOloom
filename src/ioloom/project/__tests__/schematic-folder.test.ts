/**
 * @jest-environment node
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  fmuFilePath,
  isSchematicPath,
  readSchematicFolder,
  writeFmuFile,
  writeSchematicFolder,
} from '../schematic-folder'

let project: string
beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'ioloom-project-'))
  writeFileSync(join(project, 'project.json'), '{}')
})
afterEach(() => {
  rmSync(project, { recursive: true, force: true })
})

describe('the schematic folder', () => {
  it('gives no files for a project with no schematic', async () => {
    expect(await readSchematicFolder(project)).toEqual({})
  })

  it('reads back what it writes, and deletes the sheets, symbols, tanks, and FMUs that are not in the set', async () => {
    await writeSchematicFolder(project, {
      'ioloom.json': 'r',
      'devices.json': 'd',
      'sheets/a.json': 'sa',
      'sheets/b.json': 'sb',
      'symbols/x.json': 'x',
      'plant/t1.json': 't1',
      'plant/t2.json': 't2',
      'fmu/f1.json': 'f1',
      'fmu/f2.json': 'f2',
    })
    await writeSchematicFolder(project, {
      'ioloom.json': 'r2',
      'devices.json': 'd',
      'signals.json': 'g',
      'sheets/a.json': 'sa2',
      'plant/t2.json': 't2b',
      'fmu/f2.json': 'f2b',
    })
    expect(await readSchematicFolder(project)).toEqual({
      'ioloom.json': 'r2',
      'devices.json': 'd',
      'signals.json': 'g',
      'sheets/a.json': 'sa2',
      'plant/t2.json': 't2b',
      'fmu/f2.json': 'f2b',
    })
    expect(existsSync(join(project, 'ioloom', 'sheets', 'b.json'))).toBe(false)
    expect(existsSync(join(project, 'ioloom', 'fmu', 'f1.json'))).toBe(false)
    expect(existsSync(join(project, 'ioloom', 'plant', 't1.json'))).toBe(false)
  })

  it('keeps the copy of an FMU while the project has its setup, and removes it after', async () => {
    await writeFmuFile(project, 'f-1', new Uint8Array([80, 75]))
    expect(readFileSync(fmuFilePath(project, 'f-1'))).toEqual(Buffer.from([80, 75]))
    expect(fmuFilePath(project, 'f-1')).toBe(join(project, 'ioloom', 'fmu', 'f-1.fmu'))
    await writeSchematicFolder(project, { 'ioloom.json': 'r', 'fmu/f-1.json': 'f' })
    expect(existsSync(fmuFilePath(project, 'f-1'))).toBe(true)
    // The copy is not a schematic file: a read does not give it.
    expect(Object.keys(await readSchematicFolder(project))).toEqual(['ioloom.json', 'fmu/f-1.json'])
    await writeSchematicFolder(project, { 'ioloom.json': 'r' })
    expect(existsSync(fmuFilePath(project, 'f-1'))).toBe(false)
  })

  it('writes the copy of an FMU only into a project folder', async () => {
    const other = mkdtempSync(join(tmpdir(), 'ioloom-other-'))
    try {
      await expect(writeFmuFile(other, 'f', new Uint8Array([1]))).rejects.toThrow('no project.json')
    } finally {
      rmSync(other, { recursive: true, force: true })
    }
  })

  it('keeps a file of the user in the folder that is not a schematic file', async () => {
    mkdirSync(join(project, 'ioloom', 'sheets'), { recursive: true })
    writeFileSync(join(project, 'ioloom', 'sheets', 'notes.txt'), 'mine')
    await writeSchematicFolder(project, { 'ioloom.json': 'r' })
    expect(readFileSync(join(project, 'ioloom', 'sheets', 'notes.txt'), 'utf8')).toBe('mine')
  })

  it('refuses a path that is not a schematic file, and writes nothing', async () => {
    await expect(writeSchematicFolder(project, { 'ioloom.json': 'r', '../project.json': 'x' })).rejects.toThrow(
      '"../project.json" is not a file of the schematic.',
    )
    expect(existsSync(join(project, 'ioloom'))).toBe(false)
    expect(readFileSync(join(project, 'project.json'), 'utf8')).toBe('{}')
  })

  it('refuses a folder that is not a project, and a relative path', async () => {
    const other = mkdtempSync(join(tmpdir(), 'ioloom-other-'))
    try {
      await expect(writeSchematicFolder(other, { 'ioloom.json': 'r' })).rejects.toThrow('no project.json')
      await expect(readSchematicFolder('relative/path')).rejects.toThrow('absolute path')
    } finally {
      rmSync(other, { recursive: true, force: true })
    }
  })

  it('knows the schematic paths', () => {
    expect(
      [
        'ioloom.json',
        'devices.json',
        'signals.json',
        'sheets/a-1_b.json',
        'symbols/x.json',
        'plant/t.json',
        'fmu/f.json',
      ].every(isSchematicPath),
    ).toBe(true)
    expect(
      [
        'sheets/../x.json',
        'sheets/a/b.json',
        'other.json',
        'sheets/a.txt',
        'symbols/.json',
        'plant/a/b.json',
        'fmu/a.fmu',
      ].some(isSchematicPath),
    ).toBe(false)
  })
})

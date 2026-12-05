/**
 * @jest-environment node
 */
// Work item S1: the files of a real project go through a load and a save with no change. The
// Tank Fill example has each kind of file of the ioloom/ folder: the root, the devices, a sheet,
// the symbols, the signals, and a tank.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { fromFiles, toFiles } from '../schematic'

const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))

it('saves the files of the Tank Fill example as it loads them, byte for byte', () => {
  const dir = join(__dirname, '..', '..', '..', '..', 'resources', 'examples', 'tank_fill', 'ioloom')
  const files = Object.fromEntries(
    walk(dir).map((f) => [relative(dir, f).replace(/\\/g, '/'), readFileSync(f, 'utf8')] as const),
  )
  const kinds = new Set(Object.keys(files).map((p) => p.split('/')[0]))
  expect(kinds).toEqual(new Set(['ioloom.json', 'devices.json', 'signals.json', 'sheets', 'symbols', 'plant']))
  expect(toFiles(fromFiles(files))).toEqual(files)
})

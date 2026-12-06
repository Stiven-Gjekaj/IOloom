/**
 * @jest-environment node
 */
// The client of the FMU helper. The tests with the helper run when FMU_HOST names the built
// helper (scripts/build-fmu-host.js):
// - With REFERENCE_FMUS set to the folder of the Reference FMUs, each FMU with a binary for this
//   computer runs in the helper. The result must agree with the result file of the FMU.
// - With CRASH_FMU_LIB set to the library of native/fmu-host/test/crash-fmu.c, an FMU that stops
//   with a fault, and an FMU that hangs, stop only their own helper.
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import JSZip from 'jszip'

import { readFmu } from '../../exchange/fmu-import'
import { binaryFolders, extractFmu, FmuHostSession, libraryExtension } from '../fmu-host-client'

const helper = process.env.FMU_HOST
const referenceFmus = process.env.REFERENCE_FMUS
const crashLibrary = process.env.CRASH_FMU_LIB

describe('the files of an FMU for the helper', () => {
  it('names the binary folders of each computer of the release', () => {
    expect(binaryFolders('darwin', 'arm64')).toEqual(['aarch64-darwin'])
    expect(binaryFolders('darwin', 'x64')).toEqual(['x86_64-darwin', 'darwin64'])
    expect(binaryFolders('win32', 'x64')).toEqual(['x86_64-windows', 'win64'])
    expect(binaryFolders('win32', 'arm64')).toEqual(['aarch64-windows'])
    expect(binaryFolders('linux', 'x64')).toEqual(['x86_64-linux', 'linux64'])
    expect(binaryFolders('linux', 'arm64')).toEqual(['aarch64-linux'])
  })

  it('writes the library of this computer and the resources, and nothing else', async () => {
    const zip = new JSZip()
    zip.file('modelDescription.xml', '<x/>')
    zip.file('binaries/linux64/M.so', 'lib')
    zip.file('binaries/win64/M.dll', 'dll')
    zip.file('resources/table.txt', '1 2')
    const r = await extractFmu(await zip.generateAsync({ type: 'uint8array' }), 'M', 'linux', 'x64')
    try {
      expect(r!.library).toBe(join(r!.dir, 'binaries', 'linux64', 'M.so'))
      expect(readFileSync(r!.library, 'utf8')).toBe('lib')
      expect(readFileSync(join(r!.resources, 'table.txt'), 'utf8')).toBe('1 2')
      expect(existsSync(join(r!.dir, 'binaries', 'win64'))).toBe(false)
    } finally {
      rmSync(r!.dir, { recursive: true, force: true })
    }
  })

  it('gives null for an FMU with no binary for this computer', async () => {
    const zip = new JSZip()
    zip.file('binaries/win64/M.dll', 'dll')
    expect(await extractFmu(await zip.generateAsync({ type: 'uint8array' }), 'M', 'linux', 'arm64')).toBeNull()
  })

  it('writes no file outside its folder for a name that goes out of the folder', async () => {
    const zip = new JSZip()
    zip.file('binaries/linux64/M.so', 'lib')
    zip.file('resources/../../escape.txt', 'x')
    const r = await extractFmu(await zip.generateAsync({ type: 'uint8array' }), 'M', 'linux', 'x64')
    try {
      expect(existsSync(join(r!.dir, '..', 'escape.txt'))).toBe(false)
      expect(existsSync(join(r!.dir, 'escape.txt'))).toBe(false)
    } finally {
      rmSync(r!.dir, { recursive: true, force: true })
    }
  })
})

const bytes = (file: string): Uint8Array => new Uint8Array(readFileSync(file))

;(helper && referenceFmus ? it : it.skip)(
  'runs each Reference FMU with a binary for this computer in the helper, with the result of the FMU',
  async () => {
    const ran: string[] = []
    // The release of the Reference FMUs has no binaries for some computers, for example Windows on
    // ARM. There the crash test still runs the helper.
    let available = 0
    for (const version of ['2.0', '3.0'] as const) {
      for (const name of readdirSync(join(referenceFmus!, version)).filter((f) => f.endsWith('.fmu'))) {
        const data = bytes(join(referenceFmus!, version, name))
        const fmu = await readFmu(data, name).catch(() => null)
        // The result file of Roberts comes from a solver with a variable step, from the time 1e-5.
        // The fixed step of its Co-Simulation cannot give the same numbers.
        if (!fmu || !fmu.interfaces.includes('CoSimulation') || fmu.modelIdentifier === 'Roberts') continue
        const zip = await JSZip.loadAsync(data)
        const csvFile = zip.file(`extra/org.fmi-standard.fmi-ls-ref/${fmu.modelIdentifier}_out.csv`)
        if (!csvFile) continue
        const files = await extractFmu(data, fmu.modelIdentifier)
        if (!files) continue
        available++
        const [header, ...rows] = (await csvFile.async('string'))
          .trim()
          .split(/\r?\n/)
          .map((l) => l.split(','))
        // The columns of the numbers and the Booleans that the helper gets.
        const columns = header.flatMap((column, c) => {
          const v = fmu.variables.find((x) => x.name === column)
          return v && (v.kind === 'real' || v.kind === 'integer' || v.kind === 'boolean') ? [{ c, v }] : []
        })
        const session = await FmuHostSession.start(helper!, { ...fmu, ...files })
        try {
          let time = 0
          for (const [r, row] of rows.entries()) {
            const t = Number(row[0])
            const gets = columns.map(({ v }) => ({ type: v.type, vr: v.valueReference }))
            // The first row is the state at the start. The helper gives it after a step only, so
            // the test compares each row after the step that ends at its time.
            if (r === 0) continue
            const result = await session.tick([], t - time, gets)
            time = t
            columns.forEach(({ c, v }, i) => {
              const want = row[c] === 'true' ? 1 : row[c] === 'false' ? 0 : Number(row[c])
              const got = Number(result.values[i])
              const where = `${version}/${fmu.modelIdentifier} ${v.name} at ${t}`
              expect([where, Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want))]).toEqual([where, true])
            })
            if (result.end) break
          }
        } finally {
          await session.stop()
          rmSync(files.dir, { recursive: true, force: true })
        }
        ran.push(`${version}/${fmu.modelIdentifier}`)
      }
    }
    console.log(`Ran in the helper: ${ran.join(', ') || 'none, because no FMU has a binary for this computer'}`)
    expect(ran).toHaveLength(available)
    if (
      binaryFolders(process.platform, process.arch).some((f) =>
        ['x86_64-linux', 'aarch64-linux', 'aarch64-darwin', 'x86_64-windows'].includes(f),
      )
    )
      expect(ran.length).toBeGreaterThan(4)
  },
  120_000,
)
;(helper && crashLibrary ? it : it.skip)(
  'stops only the helper of an FMU that crashes or hangs, and the next FMU runs',
  async () => {
    const args = {
      fmiVersion: '2.0' as const,
      library: crashLibrary!,
      modelIdentifier: 'Crash',
      token: '{crash}',
      resources: join(crashLibrary!, '..'),
    }
    const mode = (value: number) => [{ type: 'Real', vr: 1, value: String(value) }]
    const count = [{ type: 'Real', vr: 2 }]

    const crashing = await FmuHostSession.start(helper!, args)
    expect((await crashing.tick(mode(0), 0.1, count)).values).toEqual(['1'])
    await expect(crashing.tick(mode(1), 0.1, count)).rejects.toThrow(
      /The FMU stopped: the helper stopped with the (signal|code)/,
    )
    await expect(crashing.tick([], 0.1, count)).rejects.toThrow('The FMU stopped')

    const hanging = await FmuHostSession.start(helper!, args)
    const started = Date.now()
    await expect(hanging.tick(mode(2), 0.1, count, 500)).rejects.toThrow('did not answer in 0.5 s')
    expect(Date.now() - started).toBeLessThan(5000)

    // This process, which stands for the app, goes on, and a new FMU runs.
    const next = await FmuHostSession.start(helper!, args)
    expect((await next.tick(mode(0), 0.1, count)).values).toEqual(['1'])
    expect((await next.tick([], 0.1, count)).values).toEqual(['2'])
    await next.stop()
  },
  30_000,
)

it('names the library of each platform', () => {
  expect([libraryExtension('win32'), libraryExtension('darwin'), libraryExtension('linux')]).toEqual([
    '.dll',
    '.dylib',
    '.so',
  ])
})

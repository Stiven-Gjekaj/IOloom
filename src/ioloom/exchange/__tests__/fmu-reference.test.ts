/**
 * @jest-environment node
 */
// The exchange job of CI reads the Reference FMUs of the Modelica Association. With REFERENCE_FMUS
// set to the folder of the release, with the folders 2.0 and 3.0, the tests read each FMU and run
// each FMU that the runner knows. The result of each run must agree with the result file of the
// FMU, `extra/org.fmi-standard.fmi-ls-ref/<model>_out.csv`. With no REFERENCE_FMUS, the tests do
// nothing.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import JSZip from 'jszip'

import { readFmu } from '../fmu-import'
import { builtinModelName, instantiateFmu } from '../fmu-runner'

const folder = process.env.REFERENCE_FMUS
const each = folder ? it : it.skip

/** The bytes of a file. */
const bytes = (file: string): Uint8Array => new Uint8Array(readFileSync(file))

const fmusOf = (version: string): string[] =>
  readdirSync(join(folder!, version))
    .filter((f) => f.endsWith('.fmu'))
    .map((f) => join(folder!, version, f))

each('reads the inputs, outputs, and parameters of each Reference FMU of FMI 2.0 and 3.0', async () => {
  for (const version of ['2.0', '3.0']) {
    const files = fmusOf(version)
    expect(files.length).toBeGreaterThan(4)
    for (const file of files) {
      // Clocks is only for Scheduled Execution, which IOloom does not read.
      if (file.endsWith('Clocks.fmu')) {
        await expect(readFmu(bytes(file), file)).rejects.toThrow('only for Scheduled Execution')
        continue
      }
      const fmu = await readFmu(bytes(file), file)
      expect(fmu.fmiVersion).toBe(version)
      expect(fmu.variables.length).toBeGreaterThan(0)
    }
  }
  const ball = await readFmu(bytes(join(folder!, '2.0', 'BouncingBall.fmu')), 'BouncingBall.fmu')
  expect(ball.variables.map((v) => [v.name, v.causality])).toEqual([
    ['h', 'output'],
    ['v', 'output'],
    ['g', 'parameter'],
    ['e', 'parameter'],
  ])
  expect(ball.hasSources).toBe(true)
  expect(ball.platforms).toContain('linux64')
})

each('runs each Reference FMU that the runner knows, with the result of the FMU', async () => {
  const ran: string[] = []
  for (const version of ['2.0', '3.0']) {
    for (const file of fmusOf(version).filter((f) => !f.endsWith('Clocks.fmu'))) {
      const data = bytes(file)
      const fmu = await readFmu(data, file)
      if (!builtinModelName(fmu)) continue
      const zip = await JSZip.loadAsync(data)
      const csv = await zip.file(`extra/org.fmi-standard.fmi-ls-ref/${fmu.modelIdentifier}_out.csv`)!.async('string')
      const [header, ...rows] = csv
        .trim()
        .split(/\r?\n/)
        .map((l) => l.split(','))
      const instance = instantiateFmu(fmu)
      if (typeof instance === 'string') throw new Error(instance)
      let compared = 0
      let time = 0
      for (const row of rows) {
        const t = Number(row[0])
        if (t > time) instance.doStep(t - time)
        time = t
        header.forEach((name, c) => {
          if (c === 0) return
          const got = instance.get(name)
          if (got === undefined) return
          const want = row[c]
          const where = `${version}/${fmu.modelIdentifier} ${name} at ${t}`
          if (typeof got === 'number') {
            expect([where, Math.abs(got - Number(want)) <= 1e-9 * Math.max(1, Math.abs(Number(want)))]).toEqual([
              where,
              true,
            ])
          } else expect([where, String(got)]).toEqual([where, want])
          compared++
        })
      }
      expect(compared).toBeGreaterThan(rows.length - 1)
      ran.push(`${version}/${fmu.modelIdentifier}`)
    }
  }
  expect(ran.sort()).toEqual(
    ['BouncingBall', 'Dahlquist', 'Feedthrough', 'Stair', 'VanDerPol'].flatMap((m) => [`2.0/${m}`, `3.0/${m}`]).sort(),
  )
})

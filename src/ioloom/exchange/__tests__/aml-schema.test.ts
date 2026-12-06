/**
 * @jest-environment node
 */
// The exchange job of CI validates the AutomationML export against the CAEX 3.0 schema. With
// CAEX_XSD set to the path of `CAEX_ClassModel_V.3.0.xsd`, the test writes the export of a project
// and runs xmllint on it. With no CAEX_XSD, the test does nothing.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { schematicToAml } from '../aml-export'
import { pumpStationFixture } from '../test-fixture'

const xsd = process.env.CAEX_XSD

;(xsd ? it : it.skip)('writes an AutomationML file that the CAEX 3.0 schema accepts', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'ioloom-aml-')), 'mixer.aml')
  writeFileSync(file, schematicToAml(pumpStationFixture(), { title: 'Pump station', addressOf: () => '%IX0.0' }))
  // xmllint exits with an error and names each fault when the file does not agree with the schema.
  const out = execFileSync('xmllint', ['--noout', '--schema', xsd!, file], { encoding: 'utf8', stdio: 'pipe' })
  expect(out).toBe('')
})

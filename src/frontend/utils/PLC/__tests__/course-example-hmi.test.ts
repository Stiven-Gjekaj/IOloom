/**
 * @jest-environment node
 */
// The course example "Traffic Light HMI" (roadmap P11): the editor reads it as a project, and
// its two screens compile against its program and the bundled widget libraries, as a build
// compiles them.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { generateHmiUnit } from '../../../../backend/shared/hmi/unit/generate-hmi-unit'
import { installedWidgetArchives } from '../../../../backend/shared/hmi/unit/__tests__/fixtures/widget-libraries'
import { parseRawProjectFiles } from '../../../../backend/shared/utils/parse-project-files'
import type { PLCProjectData } from '../../../../middleware/shared/ports/types'
import { hmiBuildSources } from '../hmi-build-sources'

/** The bundled PLC libraries as `npm run setup:strucpp` installs them: TON and the IEC functions live there. */
const STRUCPP_LIBS = join(process.cwd(), 'node_modules', 'strucpp', 'libs')
const plcLibraryArchives = (): unknown[] =>
  readdirSync(STRUCPP_LIBS)
    .filter((name) => name.endsWith('.stlib'))
    .sort()
    .map((name): unknown => JSON.parse(readFileSync(join(STRUCPP_LIBS, name), 'utf8')))

const EXAMPLE = join(__dirname, '..', '..', '..', '..', '..', 'resources', 'examples', 'traffic_light_hmi')
const read = (path: string): string => readFileSync(join(EXAMPLE, path), 'utf8')
const files = (folder: string) =>
  readdirSync(join(EXAMPLE, folder)).map((name) => ({
    relativePath: `${folder}/${name}`,
    content: read(`${folder}/${name}`),
  }))

it('compiles the screens of the Traffic Light HMI example against its program', () => {
  const parsed = parseRawProjectFiles({
    projectPath: EXAMPLE,
    projectJson: read('project.json'),
    deviceConfig: read('devices/configuration.json'),
    pinMapping: read('devices/pin-mapping.json'),
    libraryManifest: '',
    pouFiles: files('pous/programs'),
    serverFiles: [],
    remoteDeviceFiles: [],
    dataTypeFiles: [],
    hmiFiles: files('hmi'),
  })
  const project: PLCProjectData = { ...parsed.projectData }
  const sources = hmiBuildSources(project)
  if (sources === null) throw new Error('the example has no screens')
  const result = generateHmiUnit({
    ...sources,
    projectLibraries: [...plcLibraryArchives(), ...installedWidgetArchives()],
  })

  expect(sources.screens.map((screen) => screen.name)).toEqual(['Overview', 'Timing'])
  expect(result.errors.map((e) => `${e.file}:${e.line ?? ''}: ${e.message}`)).toEqual([])
  expect(result.ok).toBe(true)
})

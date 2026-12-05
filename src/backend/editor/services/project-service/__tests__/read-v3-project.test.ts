import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

import { ProjectService } from '../index'

jest.mock('electron', () => ({
  app: { getPath: () => '/tmp/userData' },
  BrowserWindow: class {},
  dialog: {},
}))

describe('ProjectService.readRawProjectFiles on an OpenPLC Editor v3 folder', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'v3-project-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('hands over the plc.xml as a pending import and writes no file into the folder', async () => {
    writeFileSync(join(dir, 'plc.xml'), '<project/>')
    writeFileSync(join(dir, 'beremiz.xml'), '<BeremizRoot/>')

    const result = await new ProjectService().readRawProjectFiles(dir)

    expect(result.success).toBe(true)
    expect(result.data?.pendingPlcopenSource).toBe('<project/>')
    expect(result.data?.projectJson).toBe('')
    // The renderer reads the HMI screens of each project; an import has none.
    expect(result.data?.hmiFiles).toEqual([])
    expect(existsSync(join(dir, 'project.json'))).toBe(false)
    expect(existsSync(join(dir, 'devices'))).toBe(false)
  })

  it('still refuses a folder with neither a project.json nor a plc.xml', async () => {
    const result = await new ProjectService().readRawProjectFiles(dir)
    expect(result.success).toBe(false)
  })
})

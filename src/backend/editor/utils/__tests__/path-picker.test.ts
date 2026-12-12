/**
 * `getPlcopenImportFilePath` / `getPlcopenExportSavePath` — focused tests.
 *
 * Electron's `dialog` is mocked (no real native dialog in Jest); the
 * filesystem is real (per-test temp dir) so read/write failure paths
 * are exercised against actual I/O rather than stubbed error shapes.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const showOpenDialogMock = jest.fn()
const showSaveDialogMock = jest.fn()
const showMessageBoxMock = jest.fn()

jest.mock('electron', () => ({
  BrowserWindow: class {},
  dialog: {
    showOpenDialog: (...args: unknown[]) => showOpenDialogMock(...args),
    showSaveDialog: (...args: unknown[]) => showSaveDialogMock(...args),
    showMessageBox: (...args: unknown[]) => showMessageBoxMock(...args),
  },
}))

import {
  getElementImportFile,
  getOpenProjectPath,
  getPdfExportSavePath,
  getPlcopenExportSavePath,
  getPlcopenImportFilePath,
  getProjectPath,
  getSaveAsProjectPath,
} from '../path-picker'

describe('getPlcopenImportFilePath', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'plcopen-import-'))
    jest.clearAllMocks()
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('reads and returns the selected file content', async () => {
    const filePath = join(dir, 'program.xml')
    writeFileSync(filePath, '<project/>')
    showOpenDialogMock.mockResolvedValue({ canceled: false, filePaths: [filePath] })

    const result = await getPlcopenImportFilePath({} as never)

    expect(showOpenDialogMock).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        title: 'Select a PLCopen XML file to import',
        properties: ['openFile'],
        filters: [{ name: 'PLCopen XML', extensions: ['xml'] }],
      }),
    )
    expect(result).toEqual({ success: true, content: '<project/>' })
  })

  it('returns a canceled error when the user dismisses the dialog', async () => {
    showOpenDialogMock.mockResolvedValue({ canceled: true, filePaths: [] })

    const result = await getPlcopenImportFilePath({} as never)

    expect(result).toEqual({
      success: false,
      error: { title: 'Operation canceled', description: 'Operation canceled by the user.' },
    })
  })

  it('returns a read error when the selected file cannot be read', async () => {
    const missingPath = join(dir, 'missing.xml')
    showOpenDialogMock.mockResolvedValue({ canceled: false, filePaths: [missingPath] })

    const result = await getPlcopenImportFilePath({} as never)

    expect(result).toEqual({
      success: false,
      error: { title: 'Error reading file', description: 'Failed to read the selected PLCopen XML file.' },
    })
  })
})

describe('getPlcopenExportSavePath', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'plcopen-export-'))
    jest.clearAllMocks()
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('writes the XML content to the chosen path', async () => {
    const filePath = join(dir, 'exported.xml')
    showSaveDialogMock.mockResolvedValue({ canceled: false, filePath })

    const result = await getPlcopenExportSavePath({} as never, 'exported.xml', '<project/>')

    expect(showSaveDialogMock).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        title: 'Export PLCopen XML',
        defaultPath: 'exported.xml',
        filters: [{ name: 'PLCopen XML', extensions: ['xml'] }],
      }),
    )
    expect(result).toEqual({ success: true })
    expect(readFileSync(filePath, 'utf-8')).toBe('<project/>')
  })

  it('reports a cancel, not an error, when the user dismisses the dialog', async () => {
    showSaveDialogMock.mockResolvedValue({ canceled: true, filePath: undefined })

    const result = await getPlcopenExportSavePath({} as never, 'exported.xml', '<project/>')

    expect(result).toEqual({ success: false, canceled: true })
  })

  it('returns a write error when the target path cannot be written', async () => {
    const badPath = join(dir, 'nonexistent-subdir', 'exported.xml')
    showSaveDialogMock.mockResolvedValue({ canceled: false, filePath: badPath })

    const result = await getPlcopenExportSavePath({} as never, 'exported.xml', '<project/>')

    expect(result).toEqual({
      success: false,
      error: { title: 'Error writing file', description: 'Failed to write the PLCopen XML file.' },
    })
  })
})

describe('getPdfExportSavePath', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pdf-export-'))
    jest.clearAllMocks()
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('writes the PDF bytes to the chosen path', async () => {
    const filePath = join(dir, 'exported.pdf')
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46])
    showSaveDialogMock.mockResolvedValue({ canceled: false, filePath })

    const result = await getPdfExportSavePath({} as never, 'exported.pdf', bytes)

    expect(showSaveDialogMock).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        title: 'Export PDF',
        defaultPath: 'exported.pdf',
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      }),
    )
    expect(result).toEqual({ success: true })
    expect(new Uint8Array(readFileSync(filePath))).toEqual(bytes)
  })

  it('returns a canceled result when the user dismisses the dialog', async () => {
    showSaveDialogMock.mockResolvedValue({ canceled: true, filePath: undefined })

    const result = await getPdfExportSavePath({} as never, 'exported.pdf', new Uint8Array([1]))

    expect(result).toEqual({ success: false, canceled: true })
  })

  it('returns a write error when the target path cannot be written', async () => {
    const badPath = join(dir, 'nonexistent-subdir', 'exported.pdf')
    showSaveDialogMock.mockResolvedValue({ canceled: false, filePath: badPath })

    const result = await getPdfExportSavePath({} as never, 'exported.pdf', new Uint8Array([1]))

    expect(result).toEqual({
      success: false,
      error: { title: 'Error writing file', description: 'Failed to write the PDF file.' },
    })
  })
})

describe('getOpenProjectPath', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'open-project-'))
    jest.clearAllMocks()
    showOpenDialogMock.mockResolvedValue({ canceled: false, filePaths: [dir] })
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('accepts a folder with a project.json', async () => {
    writeFileSync(join(dir, 'project.json'), '{}')
    await expect(getOpenProjectPath({} as never)).resolves.toEqual({ success: true, path: dir })
  })

  it('accepts the folder of an OpenPLC Editor v3 project, which has a plc.xml', async () => {
    writeFileSync(join(dir, 'plc.xml'), '<project/>')
    await expect(getOpenProjectPath({} as never)).resolves.toEqual({ success: true, path: dir })
  })

  it('refuses a folder with neither file', async () => {
    const result = await getOpenProjectPath({} as never)
    expect(result.success).toBe(false)
  })
})

describe('getElementImportFile', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'element-import-'))
    jest.clearAllMocks()
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('returns the content and the file name, which tells the format', async () => {
    const filePath = join(dir, 'Pump.st')
    writeFileSync(filePath, 'FUNCTION_BLOCK Pump END_FUNCTION_BLOCK')
    showOpenDialogMock.mockResolvedValue({ canceled: false, filePaths: [filePath] })

    await expect(getElementImportFile({} as never)).resolves.toEqual({
      success: true,
      content: 'FUNCTION_BLOCK Pump END_FUNCTION_BLOCK',
      fileName: 'Pump.st',
    })
  })

  it('offers the L5X and SimaticML files with the PLCopen and Structured Text files', async () => {
    showOpenDialogMock.mockResolvedValue({ canceled: true, filePaths: [] })
    await getElementImportFile({} as never)
    const { filters } = showOpenDialogMock.mock.calls[0][1] as { filters: { extensions: string[] }[] }
    expect(filters[0].extensions).toEqual(expect.arrayContaining(['xml', 'st', 'l5x', 'L5X']))
    expect(filters.some((f) => f.extensions.includes('l5x') && !f.extensions.includes('xml'))).toBe(true)
  })
})

describe('getPlcopenExportSavePath with a Structured Text file', () => {
  it('offers the Structured Text file type', async () => {
    showSaveDialogMock.mockResolvedValue({ canceled: true })
    await getPlcopenExportSavePath({} as never, 'Pump.st', '')
    expect(showSaveDialogMock.mock.calls[0][1]).toMatchObject({
      filters: [{ name: 'Structured Text', extensions: ['st'] }],
    })
  })
})

describe('getSaveAsProjectPath (upstream issue 1342)', () => {
  let dir: string

  const writeProject = (type: string) => {
    writeFileSync(join(dir, 'project.json'), JSON.stringify({ meta: { name: 'old', type }, data: {} }))
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'save-as-'))
    jest.clearAllMocks()
    showOpenDialogMock.mockResolvedValue({ canceled: false, filePaths: [dir] })
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('accepts an empty folder without a question', async () => {
    const result = await getSaveAsProjectPath({} as never)

    expect(result).toEqual({ success: true, path: dir, replacesProject: false, replacedFiles: [] })
    expect(showMessageBoxMock).not.toHaveBeenCalled()
  })

  it('accepts the folder of a project after the user confirms the replacement', async () => {
    writeProject('plc-project')
    showMessageBoxMock.mockResolvedValue({ response: 0 })

    const result = await getSaveAsProjectPath({} as never)

    expect(showMessageBoxMock).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ success: true, path: dir, replacesProject: true, replacedFiles: [] })
  })

  it('accepts the folder of an OpenPLC project with the old meta type', async () => {
    writeProject('PLC')
    showMessageBoxMock.mockResolvedValue({ response: 0 })

    const result = await getSaveAsProjectPath({} as never)

    expect(result.success).toBe(true)
  })

  it('lists the loaded files of the replaced project, and not the other files', async () => {
    writeProject('plc-project')
    mkdirSync(join(dir, 'pous', 'programs'), { recursive: true })
    mkdirSync(join(dir, 'datatypes'), { recursive: true })
    mkdirSync(join(dir, 'devices', 'servers'), { recursive: true })
    writeFileSync(join(dir, 'pous', 'programs', 'main.st'), '')
    writeFileSync(join(dir, 'pous', 'programs', 'notes.txt'), '')
    writeFileSync(join(dir, 'datatypes', 'Point.dt'), '')
    writeFileSync(join(dir, 'devices', 'servers', 'modbus.json'), '{}')
    writeFileSync(join(dir, 'README.md'), '')
    showMessageBoxMock.mockResolvedValue({ response: 0 })

    const result = await getSaveAsProjectPath({} as never)

    expect(result.success).toBe(true)
    expect([...(result.replacedFiles ?? [])].sort()).toEqual([
      'datatypes/Point.dt',
      'devices/servers/modbus.json',
      'pous/programs/main.st',
    ])
  })

  it('lists the single files of the replaced project that the loader reads', async () => {
    writeProject('plc-library')
    mkdirSync(join(dir, 'devices'), { recursive: true })
    writeFileSync(join(dir, 'library.json'), '{}')
    writeFileSync(join(dir, 'devices', 'configuration.json'), '{}')
    writeFileSync(join(dir, 'devices', 'pin-mapping.json'), '{}')
    showMessageBoxMock.mockResolvedValue({ response: 0 })

    const result = await getSaveAsProjectPath({} as never)

    expect([...(result.replacedFiles ?? [])].sort()).toEqual([
      'devices/configuration.json',
      'devices/pin-mapping.json',
      'library.json',
    ])
  })

  it('reports a cancel and keeps the project when the user does not confirm', async () => {
    writeProject('plc-project')
    showMessageBoxMock.mockResolvedValue({ response: 1 })

    const result = await getSaveAsProjectPath({} as never)

    expect(result).toEqual({ success: false })
  })

  it('refuses a folder with unrelated files, so no user file is lost', async () => {
    writeFileSync(join(dir, 'thesis.docx'), 'mine')

    const result = await getSaveAsProjectPath({} as never)

    expect(result.success).toBe(false)
    expect(result.error?.title).toBe('Folder is not empty')
    expect(showMessageBoxMock).not.toHaveBeenCalled()
  })

  it('refuses a folder whose project.json has no valid meta type', async () => {
    writeFileSync(join(dir, 'project.json'), JSON.stringify({ meta: { name: 'x', type: 'something-else' } }))

    const result = await getSaveAsProjectPath({} as never)

    expect(result.success).toBe(false)
    expect(result.error?.title).toBe('Folder is not empty')
  })

  it('refuses a folder whose project.json is not JSON', async () => {
    writeFileSync(join(dir, 'project.json'), 'not json')

    const result = await getSaveAsProjectPath({} as never)

    expect(result.success).toBe(false)
  })

  it('reports a cancel when the user closes the folder dialog', async () => {
    showOpenDialogMock.mockResolvedValue({ canceled: true, filePaths: [] })

    const result = await getSaveAsProjectPath({} as never)

    expect(result).toEqual({ success: false })
  })
})

describe('getProjectPath (New Project)', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'new-project-'))
    jest.clearAllMocks()
    showOpenDialogMock.mockResolvedValue({ canceled: false, filePaths: [dir] })
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('still refuses the folder of a project', async () => {
    writeFileSync(join(dir, 'project.json'), JSON.stringify({ meta: { name: 'old', type: 'plc-project' } }))

    const result = await getProjectPath({} as never)

    expect(result.success).toBe(false)
    expect(result.error?.title).toBe('Directory is not empty')
  })
})

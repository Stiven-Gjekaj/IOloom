/**
 * @jest-environment node
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { registerSchematicIpc, SCHEMATIC_CHANNELS, type SchematicMainDeps } from '../schematic-main'
import { createSchematicBridge } from '../schematic-preload'

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>

// A fake ipcMain and ipcRenderer that connect the bridge of the preload to the handlers.
function fakeIpc() {
  const handlers = new Map<string, Handler>()
  const listeners = new Map<string, Set<(e: unknown) => void>>()
  return {
    handlers,
    emit: (channel: string) => listeners.get(channel)?.forEach((l) => l({})),
    ipcMain: {
      handle: (channel: string, h: Handler) => {
        if (handlers.has(channel)) throw new Error(`second handler for ${channel}`)
        handlers.set(channel, h)
      },
      removeHandler: (channel: string) => handlers.delete(channel),
    },
    ipcRenderer: {
      invoke: (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args),
      on: (channel: string, l: (e: unknown) => void) => {
        if (!listeners.has(channel)) listeners.set(channel, new Set())
        listeners.get(channel)!.add(l)
      },
      removeListener: (channel: string, l: (e: unknown) => void) => listeners.get(channel)?.delete(l),
    },
  }
}

let work: string
beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'ioloom-sch-ipc-'))
  writeFileSync(join(work, 'project.json'), '{}')
})
afterEach(() => rmSync(work, { recursive: true, force: true }))

function setup(savePath: string | null, openPath: string | null = null) {
  const ipc = fakeIpc()
  const dialog = {
    showSaveDialog: jest.fn(async () => ({ canceled: savePath === null, filePath: savePath ?? '' })),
    showOpenDialog: jest.fn(async () => ({ canceled: openPath === null, filePaths: openPath ? [openPath] : [] })),
  }
  registerSchematicIpc({ ipcMain: ipc.ipcMain, dialog, getWindow: () => null } as unknown as SchematicMainDeps)
  return { ipc, dialog, bridge: createSchematicBridge(ipc.ipcRenderer as never) }
}

describe('the schematic seams', () => {
  it('registers each channel once, also on a second call', () => {
    const { ipc } = setup(null)
    registerSchematicIpc({ ipcMain: ipc.ipcMain, dialog: {}, getWindow: () => null } as unknown as SchematicMainDeps)
    expect([...ipc.handlers.keys()].sort()).toEqual(Object.values(SCHEMATIC_CHANNELS).sort())
  })

  it('saves and loads the files of a project', async () => {
    const { bridge } = setup(null)
    await bridge.save(work, { 'ioloom.json': '{"a":1}' })
    expect(await bridge.load(work)).toEqual({ 'ioloom.json': '{"a":1}' })
  })

  it('writes an export where the user chooses, or nothing if the user cancels', async () => {
    const target = join(work, 'out.pdf')
    const { bridge, dialog } = setup(target)
    expect(await bridge.saveExport('demo.pdf', 'pdf', new Uint8Array([37, 80, 68, 70]))).toBe(target)
    expect(readFileSync(target, 'latin1')).toBe('%PDF')
    expect(dialog.showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: 'demo.pdf', filters: [{ name: 'PDF document', extensions: ['pdf'] }] }),
    )
    const cancelled = setup(null)
    expect(await cancelled.bridge.saveExport('demo.pdf', 'pdf', new Uint8Array([1]))).toBeNull()
  })

  it('reads the file that the user opens for an import, or nothing if the user cancels', async () => {
    const source = join(work, 'list.csv')
    writeFileSync(source, 'Name\r\nStart\r\n')
    const { bridge, dialog } = setup(null, source)
    const opened = await bridge.openImport(['csv', 'xlsx'])
    expect(opened?.name).toBe('list.csv')
    expect(new TextDecoder().decode(opened!.data)).toBe('Name\r\nStart\r\n')
    expect(dialog.showOpenDialog).toHaveBeenCalledWith(
      expect.objectContaining({ filters: expect.arrayContaining([{ name: 'I/O list', extensions: ['csv', 'xlsx'] }]) }),
    )
    expect(await setup(null, null).bridge.openImport(['csv'])).toBeNull()
    await expect(bridge.openImport(['exe' as never])).rejects.toThrow('not valid')
  })

  it('opens a QElectroTech project or a DXF drawing, and writes them with their file types', async () => {
    const source = join(work, 'plant.qet')
    writeFileSync(source, '<project/>')
    const { bridge, dialog } = setup(join(work, 'out.dxf'), source)
    expect((await bridge.openImport(['qet', 'dxf']))?.name).toBe('plant.qet')
    expect(dialog.showOpenDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: [
          { name: 'Supported files', extensions: ['qet', 'dxf'] },
          { name: 'QElectroTech project', extensions: ['qet'] },
          { name: 'DXF drawing', extensions: ['dxf'] },
        ],
      }),
    )
    await bridge.saveExport('sheet.dxf', 'dxf', new TextEncoder().encode('0\nEOF\n'))
    expect(dialog.showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({ filters: [{ name: 'DXF drawing', extensions: ['dxf'] }] }),
    )
  })

  it('opens an AutomationML file or an FMU, and writes an AutomationML file, but not an FMU', async () => {
    const source = join(work, 'tank.fmu')
    writeFileSync(source, 'PK')
    const { bridge, dialog } = setup(join(work, 'out.aml'), source)
    expect((await bridge.openImport(['aml', 'fmu']))?.name).toBe('tank.fmu')
    expect(dialog.showOpenDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: [
          { name: 'Supported files', extensions: ['aml', 'fmu'] },
          { name: 'AutomationML file', extensions: ['aml'] },
          { name: 'Functional Mock-up Unit', extensions: ['fmu'] },
        ],
      }),
    )
    await bridge.saveExport('plant.aml', 'aml', new TextEncoder().encode('<CAEXFile/>'))
    expect(dialog.showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({ filters: [{ name: 'AutomationML file', extensions: ['aml'] }] }),
    )
    await expect(bridge.saveExport('x.fmu', 'fmu' as never, new Uint8Array())).rejects.toThrow('not valid')
  })

  it('gives the font of the PDF from the main process', async () => {
    const ipc = fakeIpc()
    registerSchematicIpc({
      ipcMain: ipc.ipcMain,
      dialog: {},
      getWindow: () => null,
      pdfFont: () => new Uint8Array([7]),
    } as unknown as SchematicMainDeps)
    expect(await createSchematicBridge(ipc.ipcRenderer as never).pdfFont()).toEqual(new Uint8Array([7]))
    expect(await setup(null).bridge.pdfFont()).toBeUndefined()
  })

  it('asks the main process for a power cycle of the simulator', async () => {
    const ipc = fakeIpc()
    const powerCycleSimulator = jest.fn(() => true)
    registerSchematicIpc({
      ipcMain: ipc.ipcMain,
      dialog: {},
      getWindow: () => null,
      powerCycleSimulator,
    } as unknown as SchematicMainDeps)
    expect(await createSchematicBridge(ipc.ipcRenderer as never).powerCycle()).toBe(true)
    expect(powerCycleSimulator).toHaveBeenCalledTimes(1)
    // A main process with no simulator gives false.
    expect(await setup(null).bridge.powerCycle()).toBe(false)
  })

  it('refuses an export request that is not valid', async () => {
    const { bridge } = setup(join(work, 'x'))
    await expect(bridge.saveExport('a', 'exe' as never, new Uint8Array([1]))).rejects.toThrow('not valid')
  })

  it('gives the Undo and Redo of the Edit menu to a listener until it stops', () => {
    const { ipc, bridge } = setup(null)
    const undo = jest.fn()
    const stop = bridge.onUndo(undo)
    ipc.emit('edit:undo-request')
    stop()
    ipc.emit('edit:undo-request')
    expect(undo).toHaveBeenCalledTimes(1)
  })
})

import { BrowserWindow, dialog } from 'electron'
import { promises } from 'fs'
import { basename, join } from 'path'

import { PLCProjectMetaSchema } from '../../shared/types/PLC/open-plc'
import { isEmptyDir } from './is-empty-dir'

type GetProjectPathProps = InstanceType<typeof BrowserWindow>

const getProjectPath = async (serviceManager: GetProjectPathProps) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(serviceManager, {
    title: 'Choose an empty directory for new project',
    properties: ['openDirectory', 'createDirectory'],
  })
  if (canceled) {
    return {
      success: false,
      error: {
        title: 'Operation canceled',
        description: 'Operation canceled by the user.',
      },
    }
  }

  const [filePath] = filePaths

  if (!(await isEmptyDir(filePath))) {
    return {
      success: false,
      error: {
        title: 'Directory is not empty',
        description: 'The selected directory is not empty. Please choose an empty directory for a new project.',
      },
    }
  }

  return {
    success: true,
    path: filePath,
  }
}

/**
 * The folders whose files the project loader reads into the project.
 * A replaced project keeps no file here that the new project does not write,
 * because the loader merges each one into the new project on the next open.
 */
const LOADED_PROJECT_FOLDERS = ['pous', 'datatypes', 'devices/servers', 'devices/remote']

/** The single files that the loader reads, other than project.json. */
const LOADED_PROJECT_ROOT_FILES = ['library.json', 'devices/configuration.json', 'devices/pin-mapping.json']

/** The extensions of the files that the loader reads in those folders. */
const LOADED_PROJECT_EXTENSIONS = ['.st', '.il', '.ld', '.fbd', '.sfc', '.py', '.cpp', '.json', '.dt']

/**
 * What a Save As destination holds.
 * - `empty`: no entry.
 * - `project`: a `project.json` with a valid `meta.type`, from IOloom or OpenPLC.
 * - `other`: any other content. Save As refuses it, so no user file is lost.
 */
export type SaveAsTarget = 'empty' | 'project' | 'other'

export const classifySaveAsTarget = async (directory: string): Promise<SaveAsTarget> => {
  if (await isEmptyDir(directory)) return 'empty'
  try {
    const projectJson: unknown = JSON.parse(await promises.readFile(join(directory, 'project.json'), 'utf-8'))
    const meta = (projectJson as { meta?: unknown } | null)?.meta
    return PLCProjectMetaSchema.pick({ type: true }).safeParse(meta).success ? 'project' : 'other'
  } catch {
    return 'other'
  }
}

/** The files in a project directory that the loader reads, as relative paths with `/` separators. */
export const listLoadedProjectFiles = async (directory: string): Promise<string[]> => {
  const found: string[] = []
  const walk = async (relative: string) => {
    let entries
    try {
      entries = await promises.readdir(join(directory, ...relative.split('/')), { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const child = `${relative}/${entry.name}`
      if (entry.isDirectory()) await walk(child)
      else if (entry.isFile() && LOADED_PROJECT_EXTENSIONS.some((ext) => entry.name.endsWith(ext))) found.push(child)
    }
  }
  for (const file of LOADED_PROJECT_ROOT_FILES) {
    try {
      if ((await promises.stat(join(directory, ...file.split('/')))).isFile()) found.push(file)
    } catch {
      // The file is not there.
    }
  }
  for (const folder of LOADED_PROJECT_FOLDERS) await walk(folder)
  return found
}

/**
 * The folder picker of Save As.
 * An empty folder is accepted as is.
 * A folder with a project is accepted after the user confirms the replacement.
 * The result then has `replacesProject`, and lists the loaded files of the old project in `replacedFiles`.
 * Any other folder is refused.
 * New Project uses `getProjectPath`, which accepts an empty folder only.
 */
const getSaveAsProjectPath = async (serviceManager: GetProjectPathProps) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(serviceManager, {
    title: 'Choose a folder to save the project in',
    properties: ['openDirectory', 'createDirectory'],
  })
  if (canceled || filePaths.length === 0) {
    return { success: false }
  }

  const [filePath] = filePaths
  const target = await classifySaveAsTarget(filePath)

  if (target === 'other') {
    return {
      success: false,
      error: {
        title: 'Folder is not empty',
        description:
          'The selected folder holds files that are not a project. Choose an empty folder, or the folder of a project to replace.',
      },
    }
  }

  if (target === 'project') {
    const { response } = await dialog.showMessageBox(serviceManager, {
      type: 'warning',
      buttons: ['Replace', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      title: 'Replace the project?',
      message: 'The selected folder already holds a project.',
      detail: `Save As replaces the project in ${filePath}. Files that are not part of the project stay.`,
    })
    if (response !== 0) {
      return { success: false }
    }
    return {
      success: true,
      path: filePath,
      replacesProject: true,
      replacedFiles: await listLoadedProjectFiles(filePath),
    }
  }

  return { success: true, path: filePath, replacesProject: false, replacedFiles: [] }
}

/** The file of an OpenPLC Editor v3 project: the whole program as PLCopen XML. */
export const V3_PROJECT_FILE = 'plc.xml'

const getOpenProjectPath = async (serviceManager: GetProjectPathProps) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(serviceManager, {
    title: 'Select a PLC project to open',
    properties: ['openDirectory'],
  })
  if (canceled) {
    return {
      success: false,
      error: {
        title: 'Operation canceled',
        description: 'Operation canceled by the user.',
      },
    }
  }

  const [filePath] = filePaths

  // An IOloom project has a project.json. An OpenPLC Editor v3 project has a plc.xml, and opens as an import.
  const found = await Promise.any(
    ['project.json', V3_PROJECT_FILE].map((name) => promises.access(join(filePath, name))),
  ).then(
    () => true,
    () => false,
  )
  if (!found) {
    return {
      success: false,
      error: {
        title: 'Invalid project',
        description:
          'The selected directory is not a valid project. It has no project.json, and no plc.xml of an OpenPLC Editor v3 project.',
      },
    }
  }

  return {
    success: true,
    path: filePath,
  }
}

const getPlcopenImportFilePath = async (serviceManager: GetProjectPathProps) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(serviceManager, {
    title: 'Select a PLCopen XML file to import',
    properties: ['openFile'],
    filters: [{ name: 'PLCopen XML', extensions: ['xml'] }],
  })
  if (canceled) {
    return {
      success: false,
      error: {
        title: 'Operation canceled',
        description: 'Operation canceled by the user.',
      },
    }
  }

  const [filePath] = filePaths

  try {
    const content = await promises.readFile(filePath, 'utf-8')
    return { success: true, content }
  } catch {
    return {
      success: false,
      error: {
        title: 'Error reading file',
        description: 'Failed to read the selected PLCopen XML file.',
      },
    }
  }
}

/**
 * A file with POUs and data types to import: PLCopen XML, Structured Text, Rockwell L5X, or
 * Siemens SimaticML (an XML file of a TIA Portal export).
 */
const getElementImportFile = async (serviceManager: GetProjectPathProps) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(serviceManager, {
    title: 'Select a file with POUs and data types',
    properties: ['openFile'],
    filters: [
      { name: 'All supported files', extensions: ['xml', 'st', 'l5x', 'L5X'] },
      { name: 'PLCopen XML or SimaticML', extensions: ['xml'] },
      { name: 'Structured Text', extensions: ['st'] },
      { name: 'Rockwell L5X', extensions: ['l5x', 'L5X'] },
    ],
  })
  if (canceled || filePaths.length === 0) {
    return { success: false, error: { title: 'Operation canceled', description: 'Operation canceled by the user.' } }
  }
  const [filePath] = filePaths
  try {
    return { success: true, content: await promises.readFile(filePath, 'utf-8'), fileName: basename(filePath) }
  } catch {
    return { success: false, error: { title: 'Error reading file', description: 'Failed to read the selected file.' } }
  }
}

const getPlcopenExportSavePath = async (serviceManager: GetProjectPathProps, defaultFileName: string, xml: string) => {
  const structuredText = defaultFileName.toLowerCase().endsWith('.st')
  const { canceled, filePath } = await dialog.showSaveDialog(serviceManager, {
    title: structuredText ? 'Export Structured Text' : 'Export PLCopen XML',
    defaultPath: defaultFileName,
    filters: [
      structuredText ? { name: 'Structured Text', extensions: ['st'] } : { name: 'PLCopen XML', extensions: ['xml'] },
    ],
  })
  if (canceled || !filePath) {
    return { success: false, canceled: true }
  }

  try {
    await promises.writeFile(filePath, xml, 'utf-8')
    return { success: true }
  } catch {
    return {
      success: false,
      error: {
        title: 'Error writing file',
        description: 'Failed to write the PLCopen XML file.',
      },
    }
  }
}

const getPdfExportSavePath = async (
  serviceManager: GetProjectPathProps,
  defaultFileName: string,
  bytes: Uint8Array,
) => {
  const { canceled, filePath } = await dialog.showSaveDialog(serviceManager, {
    title: 'Export PDF',
    defaultPath: defaultFileName,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  })
  if (canceled || !filePath) {
    return { success: false, canceled: true }
  }

  try {
    await promises.writeFile(filePath, bytes)
    return { success: true }
  } catch {
    return {
      success: false,
      error: {
        title: 'Error writing file',
        description: 'Failed to write the PDF file.',
      },
    }
  }
}

export {
  getElementImportFile,
  getOpenProjectPath,
  getPdfExportSavePath,
  getPlcopenExportSavePath,
  getPlcopenImportFilePath,
  getProjectPath,
  getSaveAsProjectPath,
}

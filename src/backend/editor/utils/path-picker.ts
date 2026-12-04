import { BrowserWindow, dialog } from 'electron'
import { promises } from 'fs'
import { basename, join } from 'path'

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

/** A file with POUs and data types to import: PLCopen XML, or Structured Text. */
const getElementImportFile = async (serviceManager: GetProjectPathProps) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(serviceManager, {
    title: 'Select a file with POUs and data types',
    properties: ['openFile'],
    filters: [
      { name: 'PLCopen XML or Structured Text', extensions: ['xml', 'st'] },
      { name: 'PLCopen XML', extensions: ['xml'] },
      { name: 'Structured Text', extensions: ['st'] },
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
}

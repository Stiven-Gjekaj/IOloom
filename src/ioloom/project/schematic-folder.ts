// Reads and writes the `ioloom/` folder of a project. This file runs in the Electron main
// process. It uses Node, but not Electron.
import { access, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'

import { DEVICES_FILE, fmuPath, ROOT_FILE, SCHEMATIC_FOLDER, SIGNALS_FILE } from '../model/schematic'

/** The folders that hold one file for each sheet, each symbol, each tank of the plant, and each FMU. */
const LISTS = ['sheets', 'symbols', 'plant', 'fmu'] as const

/** True for a path that the schematic writes: the root file, the devices file, or one file in a list folder. */
export function isSchematicPath(path: string): boolean {
  if (path === ROOT_FILE || path === DEVICES_FILE || path === SIGNALS_FILE) return true
  const m = /^(sheets|symbols|plant|fmu)\/([A-Za-z0-9_-]+)\.json$/.exec(path)
  return m !== null
}

// Refuses a folder that is not an OpenPLC project, so a fault cannot write into another folder.
async function projectRoot(projectPath: string): Promise<string> {
  if (typeof projectPath !== 'string' || !isAbsolute(projectPath))
    throw new Error('The project path must be an absolute path.')
  try {
    await access(join(projectPath, 'project.json'))
  } catch {
    throw new Error(`${projectPath} is not a project folder: it has no project.json.`)
  }
  return projectPath
}

/** Reads the files of the schematic, by their path in the `ioloom/` folder. A project with no folder gives no files. */
export async function readSchematicFolder(projectPath: string): Promise<Record<string, string>> {
  const root = join(await projectRoot(projectPath), SCHEMATIC_FOLDER)
  const files: Record<string, string> = {}
  const read = async (rel: string): Promise<void> => {
    try {
      files[rel] = await readFile(join(root, ...rel.split('/')), 'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
  }
  await read(ROOT_FILE)
  await read(DEVICES_FILE)
  await read(SIGNALS_FILE)
  for (const list of LISTS) {
    let names: string[] = []
    try {
      names = await readdir(join(root, list))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
    for (const name of names.sort()) {
      const rel = `${list}/${name}`
      if (isSchematicPath(rel)) await read(rel)
    }
  }
  return files
}

/**
 * Writes the files of the schematic into the `ioloom/` folder, and deletes each sheet, symbol, or
 * tank file that is not in the set. It refuses the whole set if one path is not a schematic path.
 */
export async function writeSchematicFolder(projectPath: string, files: Record<string, string>): Promise<void> {
  const bad = Object.keys(files).find((p) => !isSchematicPath(p))
  if (bad !== undefined) throw new Error(`"${bad}" is not a file of the schematic.`)
  for (const [p, text] of Object.entries(files)) {
    if (typeof text !== 'string') throw new Error(`The content of "${p}" must be a text.`)
  }
  const root = join(await projectRoot(projectPath), SCHEMATIC_FOLDER)
  for (const list of LISTS) await mkdir(join(root, list), { recursive: true })
  for (const [rel, text] of Object.entries(files)) await writeFile(join(root, ...rel.split('/')), text, 'utf8')
  for (const list of LISTS) {
    for (const name of await readdir(join(root, list))) {
      const rel = `${list}/${name}`
      if (isSchematicPath(rel) && !(rel in files)) await rm(join(root, list, name))
      // The copy of an FMU goes with the file of its setup.
      if (list === 'fmu' && /^[A-Za-z0-9_-]+\.fmu$/.test(name) && !(rel.replace(/\.fmu$/, '.json') in files))
        await rm(join(root, list, name))
    }
  }
}

/** The path of the copy of an FMU in a project folder: `ioloom/fmu/<id>.fmu`, next to its setup. */
export const fmuFilePath = (projectPath: string, fmuId: string): string =>
  join(
    projectPath,
    SCHEMATIC_FOLDER,
    ...fmuPath(fmuId)
      .replace(/\.json$/, '.fmu')
      .split('/'),
  )

/**
 * Writes the copy of an FMU into the project folder. The FMU helper runs the binary from this copy.
 * The next save of the schematic removes it when the project has no setup of the FMU.
 */
export async function writeFmuFile(projectPath: string, fmuId: string, data: Uint8Array): Promise<void> {
  if (!(data instanceof Uint8Array)) throw new Error('The FMU must be bytes.')
  await mkdir(join(await projectRoot(projectPath), SCHEMATIC_FOLDER, 'fmu'), { recursive: true })
  await writeFile(fmuFilePath(projectPath, fmuId), data)
}

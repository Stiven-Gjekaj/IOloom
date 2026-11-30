// The file helpers of a symbol library: a folder of `.elmt` files on the disk.
// This file runs in the Electron main process. It uses Node, but not Electron.
import { lstat, readdir } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'

export const isElmt = (name: string): boolean => name.toLowerCase().endsWith('.elmt')
export const toPosix = (p: string): string => p.split(sep).join('/')
export const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Finds the .elmt files under a folder. It does not follow symbolic links, so a loop cannot occur. */
export async function findElmt(dir: string): Promise<string[]> {
  const found: string[] = []
  const walk = async (d: string): Promise<void> => {
    const names = (await readdir(d)).sort()
    for (const name of names) {
      const p = join(d, name)
      const st = await lstat(p)
      if (st.isDirectory()) await walk(p)
      else if (st.isFile() && isElmt(name)) found.push(p)
    }
  }
  await walk(dir)
  return found
}

/** Gives the absolute path of a library path. Refuses a path that goes out of the library. */
export function elmtPath(root: string, id: string): string {
  const p = resolve(root, ...id.split('/'))
  if (!p.startsWith(root + sep) || !isElmt(p)) throw new Error(`"${id}" is not a symbol of the library.`)
  return p
}

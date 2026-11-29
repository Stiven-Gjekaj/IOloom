import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * The app name from the nearest package.json at or above `from`: its `productName`, else
 * its `name`.
 *
 * Walking up is required, not defensive: launched as `electron
 * path/to/build/cli.js`, `app.getAppPath()` is the BUILD directory, which has
 * no package.json — reading only there silently finds nothing and leaves the
 * process on the default "Electron" userData, which is how a board the GUI
 * builds fine comes back as "not found in hals.json or installed VPP packages".
 */
export function nearestAppName(from: string): string | undefined {
  let directory = from
  for (;;) {
    try {
      const manifest: unknown = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf-8'))
      if (typeof manifest === 'object' && manifest !== null) {
        const fields: Record<string, unknown> = { ...manifest }
        // Electron prefers productName over name for app.getName(), and so userData.
        if (typeof fields.productName === 'string' && fields.productName.length > 0) return fields.productName
        if (typeof fields.name === 'string' && fields.name.length > 0) return fields.name
      }
    } catch {
      // No manifest here; try the parent.
    }
    const parent = dirname(directory)
    if (parent === directory) return undefined
    directory = parent
  }
}

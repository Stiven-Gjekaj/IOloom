import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { nearestAppName } from '../app-name'

function appDir(manifest: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), 'cli-app-name-'))
  writeFileSync(join(root, 'package.json'), JSON.stringify(manifest))
  const build = join(root, 'build')
  mkdirSync(build)
  return build
}

describe('nearestAppName', () => {
  it('takes the productName, as Electron does for the editor', () => {
    expect(nearestAppName(appDir({ name: 'open-plc-editor', productName: 'IOloom' }))).toBe('IOloom')
  })

  it('takes the name when there is no productName', () => {
    expect(nearestAppName(appDir({ name: 'open-plc-editor' }))).toBe('open-plc-editor')
  })
})

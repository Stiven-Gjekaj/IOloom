/**
 * @jest-environment node
 */
// Upstream issue 326 (issue 18 here): the main process created a POU service for each main
// window, and macOS opens the window again when the user clicks the dock icon. The process now
// creates one. This test reads main.ts: the service is created one time, outside the function
// that creates a window. Code in main.ts cannot run in a unit test, because it starts Electron.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const MAIN = readFileSync(join(__dirname, '..', 'main.ts'), 'utf8')

// The text of the function that creates a main window, to the end of its body.
function createMainWindowBody(text: string): string {
  const start = text.search(/const createMainWindow = async \(\) => \{/)
  expect(start).toBeGreaterThanOrEqual(0)
  let depth = 0
  for (let i = text.indexOf('{', start); i < text.length; i++) {
    if (text[i] === '{') depth++
    if (text[i] === '}' && --depth === 0) return text.slice(start, i + 1)
  }
  throw new Error('createMainWindow has no end')
}

describe('the POU service of the main process', () => {
  it('is created one time', () => {
    expect(MAIN.match(/new\s+PouService\s*\(/g)).toHaveLength(1)
  })

  it('is not created again for each main window', () => {
    expect(createMainWindowBody(MAIN)).not.toMatch(/new\s+PouService\s*\(/)
  })
})

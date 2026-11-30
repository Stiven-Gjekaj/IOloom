/**
 * @jest-environment node
 */
// The preload script runs in a sandbox, which has no Node modules. If a module of the preload
// imports one, the preload stops and the window has no bridge, so the app does not start.
// This test follows the imports of the preload, and refuses a Node module.
import { existsSync, readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { dirname, join, resolve } from 'node:path'

const SRC = resolve(__dirname, '..', '..', '..')
const PRELOAD = join(SRC, 'main', 'modules', 'preload', 'preload.ts')
const NODE = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]))

// The modules that a file loads when it runs. An `import type` loads nothing.
function runtimeImports(file: string): string[] {
  const text = readFileSync(file, 'utf8')
  const out: string[] = []
  for (const m of text.matchAll(/^\s*import\s+(?!type\s)(?:[^'"]*?from\s+)?['"]([^'"]+)['"]/gm)) out.push(m[1])
  for (const m of text.matchAll(/^\s*export\s+(?!type\s)[^'"]*?from\s+['"]([^'"]+)['"]/gm)) out.push(m[1])
  return out
}

function resolveLocal(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec)
  for (const f of [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) if (existsSync(f)) return f
  return null
}

describe('the preload script', () => {
  it('loads no Node module, in its own files or in the files that it imports', () => {
    const seen = new Set<string>()
    const bad: string[] = []
    const visit = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      for (const spec of runtimeImports(file)) {
        if (NODE.has(spec)) bad.push(`${file.slice(SRC.length + 1)} imports ${spec}`)
        else if (spec.startsWith('.')) {
          const next = resolveLocal(file, spec)
          if (next) visit(next)
        }
      }
    }
    visit(PRELOAD)
    // The test must see the IOloom seams, or it proves nothing.
    expect([...seen].some((f) => f.endsWith('schematic-preload.ts'))).toBe(true)
    expect(bad).toEqual([])
  })
})

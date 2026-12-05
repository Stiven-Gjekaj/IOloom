/**
 * Upstream issue Autonomy-Logic/openplc-editor#1345, against the REAL strucpp.
 *
 * Upstream, a user library whose function block uses TON (or any TIME value)
 * stops the Simulator build with "iec-std-functions: the library has no code
 * of its own". STruC++ declares the chunkless `iec-std-functions` library as a
 * dependency when code names TIME, and the upstream firmware bundle step built
 * one unit for each declared library.
 *
 * IOloom gives every archive to one strucpp compile and composes the firmware
 * bundle from that single output. These tests prove that a library of this
 * shape builds, installs, compiles into a program, and composes into the
 * firmware bundle with one definition of each block.
 *
 * Requires the pinned strucpp in `node_modules`.
 */

import { readFileSync } from 'fs'
import { join } from 'path'

import { composeFirmwareBundle } from '../../compile/steps/compose-firmware-bundle'
import { libraryBuildFromTranspiledSt } from '../build-pipeline'
import { runProgramBuildPipeline } from '../program-build-pipeline'
import { __setStrucppRuntimeForTests, loadStrucpp } from '../strucpp-runtime'

const BUNDLED_LIBRARIES = ['iec-std-functions.stlib', 'iec-standard-fb.stlib', 'additional-function-blocks.stlib']

/** Reads the bundled `.stlib` archives that the installed strucpp package ships. */
function bundledLibraries(): unknown[] {
  const libsDir = join(process.cwd(), 'node_modules', 'strucpp', 'libs')
  return BUNDLED_LIBRARIES.map((file) => loadStrucpp().loadStlibFromString(readFileSync(join(libsDir, file), 'utf-8')))
}

/** Reads the name and the version of a loaded archive. */
function archiveRef(archive: unknown): { name: string; version: string } {
  const manifest = (archive as { manifest?: { name?: unknown; version?: unknown } }).manifest
  if (typeof manifest?.name !== 'string' || typeof manifest.version !== 'string') {
    throw new Error('archive has no name or version')
  }
  return { name: manifest.name, version: manifest.version }
}

const STUB_PROGRAM = 'PROGRAM main\n  VAR LocalVar : INT; END_VAR\n  LocalVar := 3;\nEND_PROGRAM\n'

// A block that holds a TON instance, as in the issue.
const DELAY_ON =
  'FUNCTION_BLOCK DELAY_ON\n' +
  '  VAR_INPUT\n    START : BOOL;\n    DELAY : TIME;\n  END_VAR\n' +
  '  VAR_OUTPUT\n    DONE : BOOL;\n    ELAPSED : TIME;\n  END_VAR\n' +
  '  VAR\n    timer : TON;\n  END_VAR\n' +
  '  timer(IN := START, PT := DELAY);\n' +
  '  DONE := timer.Q;\n' +
  '  ELAPSED := timer.ET;\n' +
  'END_FUNCTION_BLOCK\n\n'

// The minimal case from the issue comment: a TIME copy with no timer.
const TIME_COPY =
  'FUNCTION_BLOCK TIME_COPY\n' +
  '  VAR_INPUT\n    T_IN : TIME;\n  END_VAR\n' +
  '  VAR_OUTPUT\n    T_OUT : TIME;\n  END_VAR\n' +
  '  T_OUT := T_IN;\n' +
  'END_FUNCTION_BLOCK\n\n'

const PROGRAM_ST =
  'PROGRAM main\n' +
  '  VAR\n' +
  '    delay : DELAY_ON;\n' +
  '    copy : TIME_COPY;\n' +
  '    direct : TON;\n' +
  '    run : BOOL := TRUE;\n' +
  '    done : BOOL;\n' +
  '    elapsed : TIME;\n' +
  '  END_VAR\n' +
  '  delay(START := run, DELAY := T#500ms);\n' +
  '  done := delay.DONE;\n' +
  '  copy(T_IN := delay.ELAPSED);\n' +
  '  elapsed := copy.T_OUT;\n' +
  '  direct(IN := run, PT := T#1s);\n' +
  'END_PROGRAM\n\n' +
  'CONFIGURATION Config0\n' +
  '  RESOURCE Res0 ON PLC\n' +
  '    TASK MainTask(INTERVAL := T#20ms,PRIORITY := 0);\n' +
  '    PROGRAM MainInstance WITH MainTask : main;\n' +
  '  END_RESOURCE\n' +
  'END_CONFIGURATION\n'

/**
 * Builds the user library and installs it as the editor does: the archive is
 * written to disk as JSON and read back with `loadStlibFromString`. The
 * archive declares `iec-std-functions` as a dependency, which is the shape
 * that fails upstream.
 */
function buildInstalledUserLibrary(): unknown {
  const dependencies = bundledLibraries()
  const res = libraryBuildFromTranspiledSt(
    `${DELAY_ON}${TIME_COPY}${STUB_PROGRAM}`,
    [
      { name: 'DELAY_ON', kind: 'FUNCTION_BLOCK' },
      { name: 'TIME_COPY', kind: 'FUNCTION_BLOCK' },
      { name: 'main', kind: 'PROGRAM' },
    ],
    { name: 'timer_lib', version: '1.0.0', namespace: 'timer_lib', extra: {} },
    { dependencyArchives: dependencies, dependencyRefs: dependencies.map(archiveRef) },
  )
  expect(res.errors).toEqual([])
  expect(res.success).toBe(true)
  return loadStrucpp().loadStlibFromString(JSON.stringify(res.archive))
}

const buildProgram = (userLibrary: unknown) =>
  runProgramBuildPipeline({
    source: PROGRAM_ST,
    md5: '0123456789abcdef0123456789abcdef',
    pous: [],
    libraries: [...bundledLibraries(), userLibrary],
    missingLibraries: [],
    hasCBlocks: false,
  })

/** Counts the class definitions of a block in a C++ text, case ignored. */
const classDefinitions = (cpp: string, block: string): number =>
  (cpp.match(new RegExp(`\\bclass\\s+(?:\\w+_)?${block}\\b[^;]*\\{`, 'gi')) ?? []).length

beforeAll(() => {
  __setStrucppRuntimeForTests(null)
})

afterAll(() => {
  __setStrucppRuntimeForTests(null)
})

describe('a user library that uses TON, against the real strucpp (upstream #1345)', () => {
  it('declares iec-std-functions as a dependency of the installed archive', () => {
    const archive = buildInstalledUserLibrary() as { dependencies?: Array<{ name: string }> }

    expect((archive.dependencies ?? []).map((dep) => dep.name)).toContain('iec-std-functions')
  })

  it('compiles a program that calls the library blocks', () => {
    const result = buildProgram(buildInstalledUserLibrary())

    expect(result.errors.map((error) => error.raw.message)).toEqual([])
    expect(result.success).toBe(true)
    expect(result.files.length).toBeGreaterThan(0)
  })

  it('composes the firmware bundle with one definition of each block', () => {
    const result = buildProgram(buildInstalledUserLibrary())
    expect(result.success).toBe(true)

    const bundle = composeFirmwareBundle({
      strucppFiles: Object.fromEntries(result.files.map((file) => [file.name, file.content])),
      cBlocks: { header: '// Empty file\n', code: null },
      definesH: '// defines\n',
      firmwareSkeleton: {},
    })

    const cpp = Object.entries(bundle)
      .filter(([path]) => /\.(c|h)pp$/.test(path))
      .map(([, content]) => content)
      .join('\n')
    expect(classDefinitions(cpp, 'DELAY_ON')).toBe(1)
    expect(classDefinitions(cpp, 'TIME_COPY')).toBe(1)
    expect(classDefinitions(cpp, 'TON')).toBe(1)
  })
})

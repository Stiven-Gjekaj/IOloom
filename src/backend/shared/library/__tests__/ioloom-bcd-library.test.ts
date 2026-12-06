import { spawnSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

import { runProgramBuildPipeline } from '../program-build-pipeline'
import { __setStrucppRuntimeForTests, loadStrucpp } from '../strucpp-runtime'

/**
 * The BCD functions of IOloom (roadmap P12). STruC++ accepts a call to INT_TO_BCD, but no library of it holds the
 * function, so the build failed late with a C++ error. The library `ioloom-bcd` in `resources/plc-libraries` holds
 * the IEC BCD functions, and the library manager gives it to each build.
 */

const LIBRARIES_DIR = join(process.cwd(), 'resources', 'plc-libraries')
const SOURCES_DIR = join(LIBRARIES_DIR, 'sources', 'ioloom-bcd')
const ARCHIVE = join(LIBRARIES_DIR, 'ioloom-bcd.stlib')
const STRUCPP = join(process.cwd(), 'node_modules', '.bin', 'strucpp')

let workDir: string

beforeAll(() => {
  __setStrucppRuntimeForTests(null)
  workDir = mkdtempSync(join(tmpdir(), 'ioloom-bcd-'))
})

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true })
})

function strucpp(args: string[]) {
  const result = spawnSync(STRUCPP, args, { encoding: 'utf-8', cwd: workDir })
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

describe('the BCD library of IOloom', () => {
  it('is the archive that `npm run build:plc-libraries` makes from the ST sources', () => {
    const outDir = join(workDir, 'built')
    const built = strucpp(['--compile-lib', SOURCES_DIR, '-o', outDir, '--lib-name', 'ioloom-bcd'])

    expect(built.output).toContain('Library compilation successful')
    expect(readFileSync(join(outDir, 'ioloom-bcd.stlib'), 'utf-8')).toBe(readFileSync(ARCHIVE, 'utf-8'))
  })

  it('gives the IEC results when the program runs (INT_TO_BCD(80) is 16#80, which is 128)', () => {
    const program = join(workDir, 'main.st')
    const tests = join(workDir, 'bcd_test.st')
    writeFileSync(program, 'PROGRAM main\n  VAR w : WORD; END_VAR\n  w := INT_TO_BCD(80);\nEND_PROGRAM\n')
    writeFileSync(
      tests,
      [
        "TEST 'INT_TO_BCD and BCD_TO_INT'",
        '  ASSERT_EQ(INT_TO_BCD(80), 128);',
        '  ASSERT_EQ(INT_TO_BCD(IN := 1234), 16#1234);',
        '  ASSERT_EQ(INT_TO_BCD(10000), 16#FFFF);',
        '  ASSERT_EQ(INT_TO_BCD(-1), 16#FFFF);',
        '  ASSERT_EQ(BCD_TO_INT(16#80), 80);',
        '  ASSERT_EQ(BCD_TO_INT(16#1A), -1);',
        'END_TEST',
        "TEST 'the BYTE, WORD and DWORD forms'",
        '  ASSERT_EQ(SINT_TO_BCD_BYTE(42), 16#42);',
        '  ASSERT_EQ(SINT_TO_BCD_BYTE(100), 16#FF);',
        '  ASSERT_EQ(BYTE_BCD_TO_SINT(16#42), 42);',
        '  ASSERT_EQ(INT_TO_BCD_WORD(9999), 16#9999);',
        '  ASSERT_EQ(WORD_BCD_TO_INT(16#4321), 4321);',
        '  ASSERT_EQ(DINT_TO_BCD_DWORD(12345678), 16#12345678);',
        '  ASSERT_EQ(DWORD_BCD_TO_DINT(16#99999999), 99999999);',
        '  ASSERT_EQ(DWORD_BCD_TO_DINT(16#F0000000), -1);',
        'END_TEST',
        '',
      ].join('\n'),
    )

    const run = strucpp([program, '-o', join(workDir, 'main.cpp'), '-L', LIBRARIES_DIR, '--test', tests])

    expect(run.output).toContain('2 tests, 2 passed, 0 failed')
    expect(run.status).toBe(0)
  })

  it('declares each function in its manifest, so a program build finds it', () => {
    const archive = loadStrucpp().loadStlibFromString(readFileSync(ARCHIVE, 'utf-8')) as {
      manifest: { functions: Array<{ name: string }> }
    }
    expect(archive.manifest.functions.map((f) => f.name).sort()).toEqual([
      'BCD_TO_INT',
      'BYTE_BCD_TO_SINT',
      'DINT_TO_BCD_DWORD',
      'DWORD_BCD_TO_DINT',
      'INT_TO_BCD',
      'INT_TO_BCD_WORD',
      'SINT_TO_BCD_BYTE',
      'WORD_BCD_TO_INT',
    ])

    const result = runProgramBuildPipeline({
      source:
        'PROGRAM main\n  VAR w : WORD; i : INT; END_VAR\n  w := INT_TO_BCD(80);\n  i := BCD_TO_INT(w);\nEND_PROGRAM\n' +
        'CONFIGURATION Config0\n  RESOURCE Res0 ON PLC\n    TASK t(INTERVAL := T#20ms,PRIORITY := 0);\n' +
        '    PROGRAM i0 WITH t : main;\n  END_RESOURCE\nEND_CONFIGURATION\n',
      md5: '0123456789abcdef0123456789abcdef',
      pous: [],
      libraries: [archive],
      missingLibraries: [],
      hasCBlocks: false,
    })
    expect(result.errors.map((error) => error.raw.message)).toEqual([])
    expect(result.success).toBe(true)
  })
})

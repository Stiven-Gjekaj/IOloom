/**
 * The ST of an SFC chart runs as IEC 61131-3 says. Each case transpiles a chart, compiles the
 * program with the STruC++ test runner (C++ through g++ or clang++), and runs scans on it.
 * ADVANCE_TIME moves the clock of the timers between two scans.
 */
import { describe, expect, it } from '@jest/globals'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { PLCPou, PLCProjectData, PLCVariable } from '../../../../../middleware/shared/ports/types'
import { ChartBuilder, doorChart } from '../../../../../middleware/shared/utils/sfc/__tests__/fixtures/chart-builder'
import type { SfcChart } from '../../../../../middleware/shared/utils/sfc/schema'
import { transpileToSt } from '..'
import { fromPortShape } from '../../transpile-from-port'

const CLI = join(process.cwd(), 'node_modules', 'strucpp', 'dist', 'node', 'cli.js')

const bool = (name: string): PLCVariable => ({
  name,
  class: 'local',
  type: { definition: 'base-type', value: 'BOOL' },
  location: '',
  documentation: '',
})
const int = (name: string): PLCVariable => ({ ...bool(name), type: { definition: 'base-type', value: 'INT' } })

const program = (chart: SfcChart, variables: PLCVariable[]): PLCPou => ({
  name: chart.name,
  pouType: 'program',
  interface: { variables },
  body: { language: 'sfc', value: chart },
  documentation: '',
})

function qualifiersChart(): SfcChart {
  const b = new ChartBuilder('Quals').action('Count', 'n := n + 1;')
  const a = b.step('A', { initial: true })
  const go1 = b.transition('go1')
  const s = b.step('B', {
    actions: [
      { qualifier: 'N', name: 'qn' },
      { qualifier: 'S', name: 'qs' },
      { qualifier: 'P', name: 'Count' },
      { qualifier: 'L', name: 'ql', duration: 'T#2s' },
      { qualifier: 'D', name: 'qd', duration: 'T#2s' },
    ],
  })
  const go2 = b.transition('go2')
  const c = b.step('C', { actions: [{ qualifier: 'R', name: 'qs' }] })
  const go3 = b.transition('go3')
  b.chain(a, go1, s, go2, c, go3, b.jump('A'))
  return b.build()
}

function selectionChart(): SfcChart {
  const b = new ChartBuilder('Sel')
  const s0 = b.step('S0', { initial: true })
  const div = b.branch('selection-divergence')
  const ta = b.transition('a')
  const tb = b.transition('b')
  const sa = b.step('SA')
  const sb = b.step('SB')
  const ta2 = b.transition('done')
  const tb2 = b.transition('done')
  const conv = b.branch('selection-convergence')
  const end = b.step('Last')
  const back = b.transition('reset')
  b.link(s0, div).link(div, ta, 'out-0').link(div, tb, 'out-1').chain(ta, sa, ta2).chain(tb, sb, tb2)
  b.link(ta2, conv, 'out', 'in-0').link(tb2, conv, 'out', 'in-1').chain(conv, end, back, b.jump('S0'))
  return b.build()
}

function parallelChart(): SfcChart {
  const b = new ChartBuilder('Par')
  const s0 = b.step('S0', { initial: true })
  const go = b.transition('go')
  const div = b.branch('simultaneous-divergence')
  const p1 = b.step('P1')
  const t1 = b.transition('x1')
  const p1b = b.step('P1b')
  const p2 = b.step('P2')
  const conv = b.branch('simultaneous-convergence')
  const join = b.transition('TRUE')
  const done = b.step('Done')
  const back = b.transition('reset')
  b.chain(s0, go, div).link(div, p1, 'out-0').link(div, p2, 'out-1').chain(p1, t1, p1b)
  b.link(p1b, conv, 'out', 'in-0').link(p2, conv, 'out', 'in-1').chain(conv, join, done, back, b.jump('S0'))
  return b.build()
}

function chainChart(): SfcChart {
  const b = new ChartBuilder('Chain')
  const s0 = b.step('S0', { initial: true })
  const t0 = b.transition('TRUE')
  const s1 = b.step('S1')
  const t1 = b.transition('TRUE')
  const s2 = b.step('S2')
  const t2 = b.transition('S2.T >= T#3s')
  b.chain(s0, t0, s1, t1, s2, t2, b.jump('S0'))
  return b.build()
}

/** A chart that names direct addresses, as the class writes them in Machine Expert. The compiler must build it. */
function addressChart(): SfcChart {
  const b = new ChartBuilder('Addr')
  const init = b.step('Init', { initial: true })
  const go = b.transition('%IX0.0 AND NOT %IX0.1')
  const run = b.step('Run', { actions: [{ qualifier: 'N', name: '%QX0.0' }] })
  b.chain(init, go, run, b.transition('NOT %IX0.0'), b.jump('Init'))
  return b.build()
}

// The program Addr only compiles here: the test runner cannot make an instance of a program with a
// VAR_EXTERNAL, and the hidden variables of the addresses reach the program as VAR_EXTERNAL.
const TESTS = `
TEST 'door: Init, Hap for 60 s, Mbyll, and back to Init'
  VAR d : Door; END_VAR
  d();
  ASSERT_TRUE(d.Init.X); ASSERT_FALSE(d.Hap.X); ASSERT_FALSE(d.Q_Hap);
  d.X0 := TRUE; d.LS1 := TRUE; d();
  ASSERT_TRUE(d.Init.X);
  d.LS1 := FALSE; d();
  ASSERT_FALSE(d.Init.X); ASSERT_TRUE(d.Hap.X); ASSERT_TRUE(d.Q_Hap);
  d.X0 := FALSE;
  ADVANCE_TIME(T#59s); d();
  ASSERT_TRUE(d.Hap.X); ASSERT_FALSE(d.T1_Q);
  ADVANCE_TIME(T#2s); d();
  ASSERT_TRUE(d.T1_Q); ASSERT_TRUE(d.Hap.T >= T#60s);
  d();
  ASSERT_FALSE(d.Hap.X); ASSERT_TRUE(d.Mbyll.X); ASSERT_FALSE(d.Q_Hap); ASSERT_TRUE(d.Q_Mbyll);
  ASSERT_TRUE(d.Hap.T >= T#60s);
  d.LS2 := TRUE; d();
  ASSERT_TRUE(d.Init.X); ASSERT_FALSE(d.Mbyll.X); ASSERT_FALSE(d.Q_Mbyll);
END_TEST

TEST 'door: a person (X1) holds the door open'
  VAR d : Door; END_VAR
  d.X0 := TRUE; d(); d.X0 := FALSE; d.X1 := TRUE;
  ADVANCE_TIME(T#70s); d(); d();
  ASSERT_TRUE(d.Hap.X);
  d.X1 := FALSE; d();
  ASSERT_TRUE(d.Mbyll.X);
END_TEST

TEST 'qualifiers N, S, R, P, L and D'
  VAR q : Quals; END_VAR
  q();
  ASSERT_FALSE(q.qn); ASSERT_FALSE(q.qs); ASSERT_EQ(q.n, 0);
  q.go1 := TRUE; q(); q.go1 := FALSE;
  ASSERT_TRUE(q.B.X); ASSERT_TRUE(q.qn); ASSERT_TRUE(q.qs); ASSERT_TRUE(q.ql); ASSERT_FALSE(q.qd);
  ASSERT_EQ(q.n, 1);
  q();
  ASSERT_EQ(q.n, 1);
  ADVANCE_TIME(T#1s); q();
  ASSERT_TRUE(q.ql); ASSERT_FALSE(q.qd);
  ADVANCE_TIME(T#1500ms); q();
  ASSERT_FALSE(q.ql); ASSERT_TRUE(q.qd); ASSERT_TRUE(q.qn);
  q.go2 := TRUE; q(); q.go2 := FALSE;
  ASSERT_TRUE(q.C.X); ASSERT_FALSE(q.qn); ASSERT_FALSE(q.qd); ASSERT_FALSE(q.qs);
  q.go3 := TRUE; q(); q.go3 := FALSE;
  ASSERT_TRUE(q.A.X); ASSERT_FALSE(q.qs);
  q.go1 := TRUE; q();
  ASSERT_EQ(q.n, 2);
END_TEST

TEST 'S keeps the action active after its step'
  VAR q : Quals; END_VAR
  q.go1 := TRUE; q(); q.go1 := FALSE; q();
  q.go2 := TRUE; q.go3 := FALSE;
  ASSERT_TRUE(q.qs);
END_TEST

TEST 'alternative branch: the left branch wins when both conditions are TRUE'
  VAR s : Sel; END_VAR
  s.a := TRUE; s.b := TRUE; s();
  ASSERT_TRUE(s.SA.X); ASSERT_FALSE(s.SB.X); ASSERT_FALSE(s.S0.X);
  s.done := TRUE; s();
  ASSERT_TRUE(s.Last.X); ASSERT_FALSE(s.SA.X);
  s.reset := TRUE; s.done := FALSE; s.a := FALSE; s();
  ASSERT_TRUE(s.S0.X); s.reset := FALSE;
  s();
  ASSERT_TRUE(s.SB.X); ASSERT_FALSE(s.SA.X);
  s.done := TRUE; s();
  ASSERT_TRUE(s.Last.X); ASSERT_FALSE(s.SB.X);
END_TEST

TEST 'parallel branch: both steps start, and the join waits for both'
  VAR p : Par; END_VAR
  p.go := TRUE; p(); p.go := FALSE;
  ASSERT_TRUE(p.P1.X); ASSERT_TRUE(p.P2.X); ASSERT_FALSE(p.S0.X);
  p(); p();
  ASSERT_TRUE(p.P1.X); ASSERT_TRUE(p.P2.X); ASSERT_FALSE(p.Done.X);
  p.x1 := TRUE; p();
  ASSERT_TRUE(p.P1b.X); ASSERT_TRUE(p.P2.X); ASSERT_FALSE(p.Done.X);
  p();
  ASSERT_TRUE(p.Done.X); ASSERT_FALSE(p.P1b.X); ASSERT_FALSE(p.P2.X);
END_TEST

TEST 'one step for each scan, a jump, and the step time'
  VAR c : Chain; END_VAR
  c();
  ASSERT_TRUE(c.S1.X); ASSERT_FALSE(c.S0.X); ASSERT_FALSE(c.S2.X);
  c();
  ASSERT_TRUE(c.S2.X); ASSERT_FALSE(c.S1.X);
  ADVANCE_TIME(T#2s); c();
  ASSERT_TRUE(c.S2.X); ASSERT_TRUE(c.S2.T >= T#2s); ASSERT_TRUE(c.S2.T < T#3s);
  ADVANCE_TIME(T#2s); c();
  ASSERT_TRUE(c.S0.X); ASSERT_FALSE(c.S2.X);
  ASSERT_TRUE(c.S2.T >= T#3s);
  c(); c();
  ASSERT_TRUE(c.S2.X); ASSERT_TRUE(c.S2.T < T#1s);
END_TEST
`

const compilerAvailable = (): boolean => {
  for (const cxx of ['g++', 'clang++']) {
    try {
      execFileSync(cxx, ['--version'], { stdio: 'ignore' })
      return true
    } catch {
      // Try the next compiler.
    }
  }
  return false
}

// CI always has the compiler and strucpp, so the case cannot skip there.
const canRun = (existsSync(CLI) && compilerAvailable()) || process.env.CI !== undefined

describe('the ST of an SFC chart, run by the STruC++ test runner', () => {
  ;(canRun ? it : it.skip)(
    'runs each chart as IEC 61131-3 says',
    () => {
      const data: PLCProjectData = {
        dataTypes: [],
        pous: [
          program(doorChart(), ['X0', 'X1', 'LS1', 'LS2', 'Q_Hap', 'Q_Mbyll', 'T1_Q'].map(bool)),
          program(qualifiersChart(), [...['go1', 'go2', 'go3', 'qn', 'qs', 'ql', 'qd'].map(bool), int('n')]),
          program(selectionChart(), ['a', 'b', 'done', 'reset'].map(bool)),
          program(parallelChart(), ['go', 'x1', 'reset'].map(bool)),
          program(chainChart(), []),
          program(addressChart(), []),
        ],
        configurations: {
          resource: {
            tasks: [{ name: 'task0', triggering: 'Cyclic', interval: 'T#20ms', priority: 1 }],
            instances: [{ name: 'instance0', task: 'task0', program: 'Door' }],
            globalVariables: [],
          },
        },
      }
      const result = transpileToSt(fromPortShape(data))
      expect(result.errors).toEqual([])

      const dir = mkdtempSync(join(tmpdir(), 'ioloom-sfc-'))
      try {
        writeFileSync(join(dir, 'prog.st'), result.programSt ?? '')
        writeFileSync(join(dir, 'test.st'), TESTS)
        let output: string
        try {
          output = execFileSync(
            process.execPath,
            [CLI, 'prog.st', '--test', 'test.st', '--cxx-flags', '-std=c++17 -w'],
            { cwd: dir, encoding: 'utf8', stdio: 'pipe', timeout: 240000 },
          )
        } catch (error) {
          const failed = error as { stdout?: string; stderr?: string }
          throw new Error(`The test runner failed:\n${failed.stdout ?? ''}\n${failed.stderr ?? ''}`)
        }
        expect(output).toContain('7 tests, 7 passed, 0 failed')
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    300000,
  )
})

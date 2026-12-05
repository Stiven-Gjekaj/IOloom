import { PlcopenXmlGenerator } from '../../../../../backend/shared/utils/PLC/plcopen-xml-generator'
import type { PLCProjectData } from '../../../../../middleware/shared/ports/open-plc-types'
import { analyzeSfcChart } from '../../../../../middleware/shared/utils/sfc/analyze'
import { ChartBuilder, doorChart } from '../../../../../middleware/shared/utils/sfc/__tests__/fixtures/chart-builder'
import { isSfcChart, type SfcChart } from '../../../../../middleware/shared/utils/sfc/schema'
import { parsePlcopenXml } from '../index'

function branchesChart(): SfcChart {
  const b = new ChartBuilder('Branches').action('Count', 'n := n + 1;\nlast := n;')
  const s0 = b.step('S0', { initial: true, actions: [{ qualifier: 'P', name: 'Count' }] })
  const div = b.branch('selection-divergence', 3)
  const ta = b.transition('a')
  const tb = b.transition('b AND NOT a')
  const tc = b.transition('S0.T > T#5s')
  const pa = b.step('PA', {
    actions: [
      { qualifier: 'S', name: 'Lamp' },
      { qualifier: 'L', name: 'Horn', duration: 'T#2s' },
    ],
  })
  const pb = b.step('PB', { actions: [{ qualifier: 'R', name: 'Lamp' }] })
  const t1 = b.transition('go')
  const par = b.branch('simultaneous-divergence')
  const q1 = b.step('Q1', { actions: [{ qualifier: 'D', name: 'Fan', duration: 'T#500ms' }] })
  const q2 = b.step('Q2', { actions: [{ qualifier: 'N', name: 'Pump' }] })
  const join = b.branch('simultaneous-convergence')
  const tj = b.transition('done')
  const sel = b.branch('selection-convergence', 3)
  const back = b.jump('S0')
  b.link(s0, div).link(div, ta, 'out-0').link(div, tb, 'out-1').link(div, tc, 'out-2')
  b.chain(ta, pa, t1, par).link(par, q1, 'out-0').link(par, q2, 'out-1')
  b.link(q1, join, 'out', 'in-0').link(q2, join, 'out', 'in-1').chain(join, tj)
  b.link(tj, sel, 'out', 'in-0').chain(tb, pb)
  const tpb = b.transition('NOT b')
  b.chain(pb, tpb).link(tpb, sel, 'out', 'in-1').link(tc, sel, 'out', 'in-2').chain(sel, back)
  return b.build()
}

const project = (charts: SfcChart[]): PLCProjectData =>
  ({
    dataTypes: [],
    pous: charts.map((chart) => ({
      type: 'program',
      data: {
        name: chart.name,
        language: 'sfc',
        variables: [],
        body: { language: 'sfc', value: chart },
        documentation: '',
      },
    })),
    configuration: { resource: { tasks: [], instances: [], globalVariables: [] } },
  }) as unknown as PLCProjectData

/** The chart without its ids: each element by its type and its position, which the file keeps. */
function shape(chart: SfcChart) {
  const key = (id: string) => {
    const element = chart.elements.find((e) => e.id === id)
    return element ? `${element.type}@${element.position.x},${element.position.y}` : `?${id}`
  }
  const elements = chart.elements
    .map(({ id, ...rest }) => ({
      key: key(id),
      ...rest,
      ...('actions' in rest ? { actions: rest.actions.map(({ id: _id, ...action }) => action) } : {}),
    }))
    .sort((a, b) => a.key.localeCompare(b.key))
  const links = chart.links
    .map((link) => `${key(link.source)}:${link.sourceHandle} > ${key(link.target)}:${link.targetHandle}`)
    .sort()
  const actions = chart.actions.map(({ name, body }) => ({ name, body }))
  return { name: chart.name, elements, links, actions }
}

const roundTrip = (charts: SfcChart[]) => {
  const generated = PlcopenXmlGenerator(project(charts))
  expect(generated.ok).toBe(true)
  return { xml: generated.data as string, result: parsePlcopenXml(generated.data as string) }
}

describe('SFC in PLCopen XML', () => {
  it('writes an SFC body with steps, transitions, a jump and action blocks', () => {
    const { xml } = roundTrip([doorChart()])

    expect(xml).toContain('<SFC>')
    expect(xml).toMatch(/<step localId="1" height="40" width="120" name="Init" initialStep="true">/)
    expect(xml).toContain('<jumpStep')
    expect(xml).toContain('targetName="Init"')
    expect(xml).toMatch(/<action localId="\d+" qualifier="D" duration="T#60s">/)
    expect(xml).not.toContain('This body was SFC')
  })

  it('reads the door chart back as the same chart', () => {
    const chart = doorChart()
    const { result } = roundTrip([chart])
    const pou = result.projectData.pous[0]

    expect(result.warnings).toEqual([])
    expect(pou.body.language).toBe('sfc')
    expect(isSfcChart(pou.body.value)).toBe(true)
    expect(shape(pou.body.value as SfcChart)).toEqual(shape(chart))
  })

  it('reads back the branches, each qualifier, the times and the named actions', () => {
    const chart = branchesChart()
    expect(analyzeSfcChart(chart).issues).toEqual([])
    const { result } = roundTrip([chart])
    const back = result.projectData.pous[0].body.value as SfcChart

    expect(result.warnings).toEqual([])
    expect(shape(back)).toEqual(shape(chart))
    const name = (c: SfcChart) => (id: string) => c.elements.find((e) => e.id === id && e.type === 'step')
    const evolution = (c: SfcChart) =>
      analyzeSfcChart(c).transitions.map((t) => ({
        condition: t.condition,
        from: t.from.map((id) => (name(c)(id) as { name: string }).name),
        to: t.to.map((id) => (name(c)(id) as { name: string }).name),
        priority: t.higherPriority.length,
      }))
    expect(evolution(back)).toEqual(evolution(chart))
  })

  it('reads an SFC body of another tool, with the branches from left to right', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<project xmlns="http://www.plcopen.org/xml/tc6_0201" xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <fileHeader companyName="x" productName="x" productVersion="1" creationDateTime="2026-01-01T00:00:00"/>
  <contentHeader name="Other"><coordinateInfo><fbd><scaling x="1" y="1"/></fbd><ld><scaling x="1" y="1"/></ld><sfc><scaling x="1" y="1"/></sfc></coordinateInfo></contentHeader>
  <types><dataTypes/><pous>
    <pou name="Seq" pouType="program">
      <interface/>
      <transitions><transition name="GoRight"><body><ST><xhtml:p>:= b;</xhtml:p></ST></body></transition></transitions>
      <body><SFC>
        <step localId="1" name="Start" initialStep="true"><position x="100" y="0"/><connectionPointOut formalParameter=""/></step>
        <selectionDivergence localId="2"><position x="100" y="60"/><connectionPointIn><connection refLocalId="1"/></connectionPointIn><connectionPointOut formalParameter=""/><connectionPointOut formalParameter=""/></selectionDivergence>
        <transition localId="4"><position x="300" y="80"/><connectionPointIn><connection refLocalId="2"/></connectionPointIn><condition><reference name="GoRight"/></condition></transition>
        <transition localId="3"><position x="100" y="80"/><connectionPointIn><connection refLocalId="2"/></connectionPointIn><condition negated="true"><inline name=""><ST><xhtml:p>a</xhtml:p></ST></inline></condition></transition>
        <step localId="5" name="Left"><position x="100" y="120"/><connectionPointIn><connection refLocalId="3"/></connectionPointIn></step>
        <step localId="6" name="Right"><position x="300" y="120"/><connectionPointIn><connection refLocalId="4"/></connectionPointIn></step>
        <actionBlock localId="7"><position x="200" y="120"/><connectionPointIn><connection refLocalId="5"/></connectionPointIn>
          <action localId="8" qualifier="P1"><relPosition x="0" y="0"/><reference name="Beep"/></action>
          <action localId="9" qualifier="SD" duration="T#1s"><relPosition x="0" y="0"/><reference name="Late"/></action>
          <action localId="10"><relPosition x="0" y="0"/><inline><ST><xhtml:p>count := count + 1;</xhtml:p></ST></inline></action>
        </actionBlock>
      </SFC></body>
    </pou>
  </pous></types>
  <instances><configurations/></instances>
</project>`

    const result = parsePlcopenXml(xml)
    const chart = result.projectData.pous[0].body.value as SfcChart
    const analysis = analyzeSfcChart(chart)
    const stepName = (id: string) => analysis.steps.find((s) => s.id === id)?.name

    const byPriority = [...analysis.transitions].sort((a, b) => a.higherPriority.length - b.higherPriority.length)
    expect(byPriority.map((t) => [t.condition, t.to.map(stepName), t.higherPriority.length])).toEqual([
      ['NOT (a)', ['Left'], 0],
      ['b', ['Right'], 1],
    ])
    expect(chart.elements.find((e) => e.type === 'step' && e.name === 'Left')).toMatchObject({
      actions: [
        { qualifier: 'P', name: 'Beep' },
        { qualifier: 'N', name: 'Left_Inline1' },
      ],
    })
    expect(chart.actions).toEqual([{ id: 'action-inline-1', name: 'Left_Inline1', body: 'count := count + 1;' }])
    expect(result.warnings).toEqual([
      'POU "Seq": the qualifier SD of step "Left" is not supported, so the action is dropped',
    ])
  })
})

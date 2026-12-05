import {
  boolVariable,
  seriesRung,
} from '@root/backend/shared/transpilers/st-transpiler/__tests__/ld-relayout-corpus/rung-builder'
import {
  answerScopeQueriesFrom,
  debugSession,
  installLadderScreen,
  ladderStore,
  nodeElement,
  outlineColours,
  renderLadder,
  settle,
} from '@root/backend/shared/transpilers/st-transpiler/__tests__/ld-relayout-corpus/ladder-screen'
import { LADDER_PALETTE } from '@root/middleware/shared/utils/ladder-layout/style'

installLadderScreen()

const POU = 'main'
const LIGHT = LADDER_PALETTE.light

/**
 * A negated edge contact is NOT(edge of x) (upstream issue 553). In a debug session it reads the Q output of its
 * trigger instance and shows the opposite value.
 */
async function openNegatedRisingEdge(triggerOutput: 'TRUE' | 'FALSE'): Promise<HTMLElement> {
  const rung = seriesRung('rung_edge', [
    { kind: 'contact', id: 'start', name: 'Start' },
    { kind: 'coil', id: 'motor', name: 'Motor' },
  ])
  const contact = rung.nodes.find((node) => node.id === 'start')
  if (contact === undefined) throw new Error('no contact start')
  contact.data = { ...contact.data, variant: 'negatedRisingEdge' }
  const store = ladderStore([{ name: POU, variables: [boolVariable('Start'), boolVariable('Motor')], rungs: [rung] }])
  answerScopeQueriesFrom(store)
  const { container } = await renderLadder(store, POU)
  debugSession(store, POU, { Start: 'TRUE', [`_TMP_R_TRIG${String(contact.data.numericId)}.Q`]: triggerOutput })
  await settle()
  return container
}

describe('a negated rising edge contact in a debug session', () => {
  it('is drawn in the on colour while its trigger output is FALSE', async () => {
    const outlines = new Set(outlineColours(nodeElement(await openNegatedRisingEdge('FALSE'), 'start')))
    expect({ on: outlines.has(LIGHT.on), ink: outlines.has(LIGHT.text) }).toEqual({ on: true, ink: false })
  })

  it('is drawn in the normal ink on the scan of the edge', async () => {
    const outlines = new Set(outlineColours(nodeElement(await openNegatedRisingEdge('TRUE'), 'start')))
    expect({ on: outlines.has(LIGHT.on), ink: outlines.has(LIGHT.text) }).toEqual({ on: false, ink: true })
  })
})

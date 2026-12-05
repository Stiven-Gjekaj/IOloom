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
  renderLadder,
  settle,
} from '@root/backend/shared/transpilers/st-transpiler/__tests__/ld-relayout-corpus/ladder-screen'
import type { PLCVariable } from '@root/middleware/shared/ports/types'

installLadderScreen()

const POU = 'main'

const intVariable = (name: string): PLCVariable => ({
  name,
  class: 'local',
  type: { definition: 'base-type', value: 'INT' },
  location: '',
  documentation: '',
})

/** The badge with `text` in node `id`, and the box it hangs from. */
function badgeIn(container: HTMLElement, id: string, text: string): { badge: HTMLElement; anchor: HTMLElement } {
  const badge = Array.from(nodeElement(container, id).querySelectorAll('div')).find(
    (element) => element.textContent === text && element.children.length === 0,
  )
  const anchor = badge?.parentElement
  if (!badge || !anchor) throw new Error(`no badge ${text} in ${id}`)
  return { badge, anchor }
}

// Upstream issue 1338: the live value of a block pin variable went beside the name, on the pin wire. A long value
// covered the name, and a badge near the left power rail was cut off.
describe('the debug value of a ladder block pin variable', () => {
  it('goes on a line above the name, from the pin side of the name', async () => {
    const rung = seriesRung('rung_counter', [
      { kind: 'contact', id: 'cu', name: 'Count_Up' },
      { kind: 'block', id: 'c', template: 'CTU', instance: 'Counter1', pins: { PV: 'Preset', CV: 'Count' } },
    ])
    const variables: PLCVariable[] = [
      boolVariable('Count_Up'),
      intVariable('Preset'),
      intVariable('Count'),
      { ...intVariable('Counter1'), type: { definition: 'derived', value: 'CTU' } },
    ]
    const store = ladderStore([{ name: POU, variables, rungs: [rung] }])
    answerScopeQueriesFrom(store)
    const { container } = await renderLadder(store, POU)
    debugSession(store, POU, { Preset: '5', Count: '17', Count_Up: 'TRUE' })
    await settle()

    const input = badgeIn(container, 'c:PV', '5')
    const output = badgeIn(container, 'c:CV', '17')
    /** The x of the pin end of a name: the anchor of its text, which ends at the pin for an input and starts there for an output. */
    const pinX = (id: string) =>
      `${container.querySelector(`[data-testid="ld-name-${id}"]`)?.getAttribute('x') ?? ''}px`
    expect({ input: input.anchor.style.left, output: output.anchor.style.left }).toEqual({
      input: pinX('c:PV'),
      output: pinX('c:CV'),
    })
    expect({
      inputAbove: input.badge.className.includes('bottom-[calc(50%+6px)]'),
      inputOnPinEdge: input.badge.className.includes('right-0'),
      outputAbove: output.badge.className.includes('bottom-[calc(50%+6px)]'),
      outputOnPinEdge: output.badge.className.includes('left-0'),
    }).toEqual({ inputAbove: true, inputOnPinEdge: true, outputAbove: true, outputOnPinEdge: true })
  })
})

import { seriesRung } from '@root/backend/shared/transpilers/st-transpiler/__tests__/ld-relayout-corpus/rung-builder'
import { LADDER_PALETTE } from '@root/middleware/shared/utils/ladder-layout/style'
import { act } from '@testing-library/react'

import {
  answerScopeQueriesFrom,
  getTestId,
  installLadderScreen,
  ladderStore,
  outlineColours,
  nodeElement,
  renderLadder,
  settle,
} from '@root/backend/shared/transpilers/st-transpiler/__tests__/ld-relayout-corpus/ladder-screen'

installLadderScreen()

const POU = 'main'

/** A contact on %IX0.0 drives a coil on %QX0.0. The program declares no variable (roadmap P12). */
async function openDebug(values: ReadonlyMap<string, string>) {
  const rungs = [
    seriesRung('rung_io', [
      { kind: 'contact', id: 'in', name: '%IX0.0' },
      { kind: 'coil', id: 'out', name: '%QX0.0' },
    ]),
  ]
  const store = ladderStore([{ name: POU, variables: [], rungs }])
  answerScopeQueriesFrom(store)
  const { container } = await renderLadder(store, POU)
  act(() => {
    const actions = store.getState().workspaceActions
    actions.setDebuggerVisible(true)
    actions.setDebugValues({ boolValues: new Map(values), nonBoolValues: new Map() })
  })
  await settle()
  return container
}

describe('a ladder contact and coil on direct addresses in a debug session', () => {
  it('shows the value of each address, which the debug tree keys as Config0:<address>', async () => {
    const container = await openDebug(
      new Map([
        ['Config0:%IX0.0', 'TRUE'],
        ['Config0:%QX0.0', 'FALSE'],
      ]),
    )

    expect(getTestId(container, 'ld-cell-in').getAttribute('data-debug-state')).toBe('on')
    expect(getTestId(container, 'ld-cell-out').getAttribute('data-debug-state')).toBe('off')
    // The contact is drawn in the on colour, so the address is valid and not drawn as an error.
    expect(new Set(outlineColours(nodeElement(container, 'in'))).has(LADDER_PALETTE.light.on)).toBe(true)
  })
})

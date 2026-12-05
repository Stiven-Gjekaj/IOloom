import { act, render, screen } from '@testing-library/react'

import type { OpenPLCStore } from '../../../../store'
import { createStoreWrapper, createTestStore } from '../../../../store/testing'
import { GraphicalEditorActiveProvider } from '../../../_features/[workspace]/editor/graphical/active-context'
import { DebugValueBadge, type DebugValueBadgeProps } from '../debug-value-badge'

const KEY = 'RES0.INSTANCE0.MAIN.TEMPERATURE'
const LONG_VALUE = '42.2872944'

let store: OpenPLCStore

beforeEach(() => {
  store = createTestStore()
  act(() => {
    store.getState().workspaceActions.setDebugValues({ nonBoolValues: new Map([[KEY, LONG_VALUE]]) })
  })
})

const renderBadge = (position: DebugValueBadgeProps['position']) =>
  render(
    <GraphicalEditorActiveProvider pouName='main' isActive>
      <DebugValueBadge compositeKey={KEY} variableType='REAL' position={position} />
    </GraphicalEditorActiveProvider>,
    { wrapper: createStoreWrapper(store) },
  )

// The name of a ladder pin variable is one 12 px text line in the vertical
// center of its node. A badge above the name has its bottom edge at the top
// of that line, so the badge never covers the name.
const ABOVE_NAME = 'bottom-[calc(50%+6px)]'

const classesOf = (element: HTMLElement) => Array.from(element.classList)

describe('DebugValueBadge above the variable name (issue 1338)', () => {
  it.each([
    ['above-right', 'right-0'],
    ['above-left', 'left-0'],
  ] as const)('puts the %s badge on a line above the name, aligned on the pin side', (position, edge) => {
    renderBadge(position)

    const classes = classesOf(screen.getByText(LONG_VALUE))
    expect(classes).toEqual(expect.arrayContaining([ABOVE_NAME, edge, 'whitespace-nowrap']))
    // The side positions draw the badge beside the name, on the pin wire.
    expect(classes).not.toContain('left-full')
    expect(classes).not.toContain('right-full')
    expect(classes).not.toContain('top-1/2')
  })

  it('keeps the side position of the FBD badges', () => {
    renderBadge('right')

    expect(classesOf(screen.getByText(LONG_VALUE))).toEqual(expect.arrayContaining(['left-full', 'top-1/2']))
  })
})

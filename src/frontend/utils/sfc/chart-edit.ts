/**
 * Edit operations on an SFC chart. Each operation returns a new chart and
 * does not change its argument, so the editor can keep the old chart for
 * undo. The operations know the structure rules of IEC 61131-3, so the
 * editor cannot connect two elements that cannot follow each other.
 */

import {
  SFC_MAX_BRANCHES,
  SFC_MIN_BRANCHES,
  type SfcActionAssociation,
  type SfcBranchType,
  type SfcChart,
  type SfcElement,
  sfcElementHandles,
  type SfcLink,
  type SfcStep,
} from '../../../middleware/shared/utils/sfc/schema'
import { newUuid } from '../new-uuid'

export type SfcElementKind = SfcElement['type']

export interface SfcConnection {
  source: string
  sourceHandle: string
  target: string
  targetHandle: string
}

/** The vertical distance between an element and the element that the editor adds after it. */
export const SFC_ROW = 90
/** The horizontal distance between two branches. */
export const SFC_COLUMN = 180

/** The element types that can come after each element type. */
const FOLLOWERS: Record<SfcElementKind, readonly SfcElementKind[]> = {
  step: ['transition', 'selection-divergence', 'simultaneous-convergence'],
  transition: ['step', 'jump', 'selection-convergence', 'simultaneous-divergence'],
  jump: [],
  'selection-divergence': ['transition'],
  'selection-convergence': ['step', 'jump'],
  'simultaneous-divergence': ['step'],
  'simultaneous-convergence': ['transition'],
}

const newId = (kind: string) => `${kind}-${newUuid()}`

/** True when an element of the type `target` can come after an element of the type `source`. */
export function canFollow(source: SfcElementKind, target: SfcElementKind): boolean {
  return FOLLOWERS[source].includes(target)
}

/** A step name that no step of the chart has: Step1, Step2, and so on. */
export function nextStepName(chart: SfcChart, base = 'Step'): string {
  const taken = new Set(chart.elements.filter((e) => e.type === 'step').map((e) => e.name.toUpperCase()))
  for (let i = 1; ; i++) {
    const name = `${base}${i}`
    if (!taken.has(name.toUpperCase())) return name
  }
}

/** The outputs of the element that no link uses. */
export function freeOutputs(chart: SfcChart, element: SfcElement): string[] {
  const used = new Set(chart.links.filter((link) => link.source === element.id).map((link) => link.sourceHandle))
  return sfcElementHandles(element).outputs.filter((handle) => !used.has(handle))
}

/** The reason why the connection is not valid, or undefined when it is valid. */
export function connectionProblem(chart: SfcChart, connection: SfcConnection): string | undefined {
  const source = chart.elements.find((e) => e.id === connection.source)
  const target = chart.elements.find((e) => e.id === connection.target)
  if (!source || !target) return 'The element does not exist.'
  if (source.id === target.id) return 'An element cannot connect to itself.'
  if (!sfcElementHandles(source).outputs.includes(connection.sourceHandle)) return 'The output does not exist.'
  if (!sfcElementHandles(target).inputs.includes(connection.targetHandle)) return 'The input does not exist.'
  if (!canFollow(source.type, target.type)) return `A ${target.type} cannot come after a ${source.type}.`
  const busy = chart.links.some(
    (link) =>
      (link.source === source.id && link.sourceHandle === connection.sourceHandle) ||
      (link.target === target.id && link.targetHandle === connection.targetHandle),
  )
  if (busy) return 'The output or the input already has a link.'
  return undefined
}

export function connect(chart: SfcChart, connection: SfcConnection): SfcChart {
  if (connectionProblem(chart, connection) !== undefined) return chart
  const link: SfcLink = { id: newId('link'), ...connection }
  return { ...chart, links: [...chart.links, link] }
}

function createElement(chart: SfcChart, kind: SfcElementKind, position: { x: number; y: number }): SfcElement {
  switch (kind) {
    case 'step':
      return { id: newId('step'), type: 'step', name: nextStepName(chart), initial: false, position, actions: [] }
    case 'transition':
      return { id: newId('transition'), type: 'transition', condition: 'TRUE', position }
    case 'jump': {
      const initial = chart.elements.find((e): e is SfcStep => e.type === 'step' && e.initial)
      return { id: newId('jump'), type: 'jump', target: initial?.name ?? '', position }
    }
    default:
      return { id: newId('branch'), type: kind, branches: SFC_MIN_BRANCHES, position }
  }
}

/**
 * Add an element. When an element is selected and one of its outputs is free,
 * the new element goes below that output and the editor connects the two.
 *
 * @returns the new chart and the id of the new element.
 */
export function addElement(
  chart: SfcChart,
  kind: SfcElementKind,
  afterId?: string,
  fallbackPosition = { x: 200, y: 40 },
): { chart: SfcChart; id: string } {
  const after = afterId ? chart.elements.find((e) => e.id === afterId) : undefined
  const output = after ? freeOutputs(chart, after)[0] : undefined
  const outputIndex = output?.startsWith('out-') ? Number(output.slice(4)) : 0
  const position = after
    ? { x: after.position.x + outputIndex * SFC_COLUMN, y: after.position.y + SFC_ROW }
    : fallbackPosition
  const element = createElement(chart, kind, position)
  let next: SfcChart = { ...chart, elements: [...chart.elements, element] }
  if (after && output) {
    const input = sfcElementHandles(element).inputs[0]
    if (input) next = connect(next, { source: after.id, sourceHandle: output, target: element.id, targetHandle: input })
  }
  return { chart: next, id: element.id }
}

/** Remove the elements and the links, and each link of a removed element. */
export function removeItems(chart: SfcChart, elementIds: readonly string[], linkIds: readonly string[] = []): SfcChart {
  const elements = new Set(elementIds)
  const links = new Set(linkIds)
  return {
    ...chart,
    elements: chart.elements.filter((e) => !elements.has(e.id)),
    links: chart.links.filter((l) => !links.has(l.id) && !elements.has(l.source) && !elements.has(l.target)),
  }
}

export function moveElements(chart: SfcChart, positions: ReadonlyMap<string, { x: number; y: number }>): SfcChart {
  return {
    ...chart,
    elements: chart.elements.map((e) => {
      const position = positions.get(e.id)
      return position ? { ...e, position: { x: position.x, y: position.y } } : e
    }),
  }
}

export type SfcElementPatch =
  | { name?: string; initial?: boolean; actions?: SfcActionAssociation[] }
  | { condition?: string }
  | { target?: string }
  | { branches?: number }

/**
 * Change the fields of an element. A new step name also changes each jump to
 * the step. Only one step can be the initial step. Fewer branches remove the
 * links of the branches that go away.
 */
export function updateElement(chart: SfcChart, id: string, patch: SfcElementPatch): SfcChart {
  const element = chart.elements.find((e) => e.id === id)
  if (!element) return chart
  let elements = chart.elements.map((e) => (e.id === id ? ({ ...e, ...patch } as SfcElement) : e))
  let links = chart.links

  if (element.type === 'step' && 'name' in patch && patch.name !== undefined && patch.name !== element.name) {
    const oldName = element.name.toUpperCase()
    const newName = patch.name
    elements = elements.map((e) =>
      e.type === 'jump' && e.target.toUpperCase() === oldName ? { ...e, target: newName } : e,
    )
  }
  if (element.type === 'step' && 'initial' in patch && patch.initial === true) {
    elements = elements.map((e) => (e.type === 'step' && e.id !== id ? { ...e, initial: false } : e))
  }
  if ('branches' in patch && patch.branches !== undefined && element.type !== 'step') {
    const branches = Math.min(SFC_MAX_BRANCHES, Math.max(SFC_MIN_BRANCHES, Math.round(patch.branches)))
    elements = elements.map((e) => (e.id === id ? ({ ...e, branches } as SfcElement) : e))
    const updated = elements.find((e) => e.id === id)
    if (updated) {
      const { inputs, outputs } = sfcElementHandles(updated)
      links = links.filter(
        (l) =>
          (l.source !== id || outputs.includes(l.sourceHandle)) && (l.target !== id || inputs.includes(l.targetHandle)),
      )
    }
  }
  return { ...chart, elements, links }
}

/** The part of a chart that copy puts on the clipboard. */
export interface SfcClip {
  elements: SfcElement[]
  links: SfcLink[]
}

/** Copy the elements and the links between them. */
export function copyItems(chart: SfcChart, elementIds: readonly string[]): SfcClip {
  const ids = new Set(elementIds)
  return {
    elements: chart.elements.filter((e) => ids.has(e.id)),
    links: chart.links.filter((l) => ids.has(l.source) && ids.has(l.target)),
  }
}

/**
 * Paste a clip with new ids, moved by the offset. A pasted step gets a new name
 * when the chart has a step with its name, and it is never the initial step.
 */
export function pasteItems(
  chart: SfcChart,
  clip: SfcClip,
  offset = { x: 40, y: 40 },
): { chart: SfcChart; ids: string[] } {
  const ids = new Map<string, string>()
  let working: SfcChart = chart
  const pasted: SfcElement[] = []
  for (const element of clip.elements) {
    const id = newId(
      element.type === 'step' || element.type === 'transition' || element.type === 'jump' ? element.type : 'branch',
    )
    ids.set(element.id, id)
    const position = { x: element.position.x + offset.x, y: element.position.y + offset.y }
    let copy: SfcElement = { ...element, id, position }
    if (copy.type === 'step') {
      const taken = working.elements.some(
        (e) => e.type === 'step' && e.name.toUpperCase() === (copy as SfcStep).name.toUpperCase(),
      )
      copy = {
        ...copy,
        initial: false,
        name: taken ? nextStepName(working, copy.name.replace(/\d+$/, '')) : copy.name,
        actions: copy.actions.map((action) => ({ ...action, id: newId('action') })),
      }
    }
    pasted.push(copy)
    working = { ...working, elements: [...working.elements, copy] }
  }
  const links = clip.links.flatMap((link) => {
    const source = ids.get(link.source)
    const target = ids.get(link.target)
    return source && target ? [{ ...link, id: newId('link'), source, target }] : []
  })
  return { chart: { ...working, links: [...working.links, ...links] }, ids: pasted.map((e) => e.id) }
}

/** The branch types, in the order of the toolbar. */
export const SFC_BRANCH_KINDS: readonly SfcBranchType[] = [
  'selection-divergence',
  'selection-convergence',
  'simultaneous-divergence',
  'simultaneous-convergence',
]

export type SfcDirection = 'up' | 'down' | 'left' | 'right'

/**
 * The element that an arrow key selects. Down follows the first link out of
 * the element, and up the first link into it. Left and right go to the
 * nearest element in that direction, on about the same row.
 */
export function neighbour(chart: SfcChart, id: string, direction: SfcDirection): string | undefined {
  const element = chart.elements.find((e) => e.id === id)
  if (!element) return undefined
  if (direction === 'down') {
    const link = chart.links
      .filter((l) => l.source === id)
      .sort((a, b) => a.sourceHandle.localeCompare(b.sourceHandle))[0]
    return link?.target
  }
  if (direction === 'up') {
    const link = chart.links
      .filter((l) => l.target === id)
      .sort((a, b) => a.targetHandle.localeCompare(b.targetHandle))[0]
    return link?.source
  }
  const sign = direction === 'right' ? 1 : -1
  const candidates = chart.elements
    .filter((e) => e.id !== id && Math.abs(e.position.y - element.position.y) <= SFC_ROW / 2)
    .map((e) => ({ id: e.id, dx: (e.position.x - element.position.x) * sign }))
    .filter((c) => c.dx > 0)
    .sort((a, b) => a.dx - b.dx)
  return candidates[0]?.id
}

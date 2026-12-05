/**
 * An SFC chart as a PLCopen TC6 `SFC` body (tc6_xml_v201.xsd).
 *
 * Each element gets a `localId`. A link becomes a `connection` in the
 * `connectionPointIn` of its target, with the `refLocalId` of its source.
 * A link from a divergence names its branch in `formalParameter`
 * (`out-0`, `out-1`, ...), so the import finds the branch again. The
 * actions of a step go into an `actionBlock` that connects to the step.
 * A transition condition is inline ST. The named actions of the chart go
 * into the `actions` element of the POU.
 */

import type { SfcChart, SfcElement, SfcStep } from '@root/middleware/shared/utils/sfc/schema'
import { SFC_TIMED_QUALIFIERS, sfcElementHandles } from '@root/middleware/shared/utils/sfc/schema'

type XmlNode = Record<string, unknown>

const STEP_SIZE = { width: 120, height: 40 }
const SMALL_SIZE = { width: 120, height: 24 }
const BRANCH_COLUMN = 180

const xhtml = (text: string) => ({ 'xhtml:p': { $: text } })
const point = (x: number, y: number) => ({ '@x': x, '@y': y })

const TAGS: Record<SfcElement['type'], string> = {
  step: 'step',
  transition: 'transition',
  jump: 'jumpStep',
  'selection-divergence': 'selectionDivergence',
  'selection-convergence': 'selectionConvergence',
  'simultaneous-divergence': 'simultaneousDivergence',
  'simultaneous-convergence': 'simultaneousConvergence',
}

/** The relative position of a handle: the inputs at the top, the outputs at the bottom. */
function handlePosition(element: SfcElement, handle: string): { '@x': number; '@y': number } {
  const index = /-(\d+)$/.exec(handle)
  const x = STEP_SIZE.width / 2 + (index ? Number(index[1]) * BRANCH_COLUMN : 0)
  const height = element.type === 'step' ? STEP_SIZE.height : element.type.includes('-') ? 0 : SMALL_SIZE.height
  return point(x, handle.startsWith('in') ? 0 : height)
}

export interface SfcXml {
  body: { SFC: XmlNode }
  actions?: XmlNode
}

export function sfcToXml(chart: SfcChart): SfcXml {
  const localIds = new Map<string, number>()
  chart.elements.forEach((element, index) => localIds.set(element.id, index + 1))
  let nextLocalId = chart.elements.length + 1

  const connectionPointIn = (element: SfcElement, handle: string): XmlNode => {
    const links = chart.links.filter((link) => link.target === element.id && link.targetHandle === handle)
    const connections = links.flatMap((link) => {
      const refLocalId = localIds.get(link.source)
      if (refLocalId === undefined) return []
      const source = chart.elements.find((e) => e.id === link.source)
      const branch = source?.type.endsWith('divergence') ? { '@formalParameter': link.sourceHandle } : {}
      return [{ '@refLocalId': refLocalId, ...branch }]
    })
    return {
      relPosition: handlePosition(element, handle),
      ...(connections.length > 0 ? { connection: connections } : {}),
    }
  }

  const groups: Record<string, XmlNode[]> = {}
  const push = (tag: string, node: XmlNode) => {
    groups[tag] = [...(groups[tag] ?? []), node]
  }

  for (const element of chart.elements) {
    const localId = localIds.get(element.id)
    const position = point(element.position.x, element.position.y)
    const { inputs, outputs } = sfcElementHandles(element)
    switch (element.type) {
      case 'step':
        push('step', {
          '@localId': localId,
          '@height': STEP_SIZE.height,
          '@width': STEP_SIZE.width,
          '@name': element.name,
          '@initialStep': element.initial ? 'true' : 'false',
          position,
          connectionPointIn: connectionPointIn(element, 'in'),
          connectionPointOut: { '@formalParameter': 'sfc', relPosition: handlePosition(element, 'out') },
          ...(element.actions.length > 0
            ? {
                connectionPointOutAction: {
                  '@formalParameter': '',
                  relPosition: point(STEP_SIZE.width, STEP_SIZE.height / 2),
                },
              }
            : {}),
        })
        break
      case 'transition':
        push('transition', {
          '@localId': localId,
          '@height': SMALL_SIZE.height,
          '@width': SMALL_SIZE.width,
          position,
          connectionPointIn: connectionPointIn(element, 'in'),
          connectionPointOut: { relPosition: handlePosition(element, 'out') },
          condition: { inline: { '@name': '', ST: xhtml(element.condition) } },
        })
        break
      case 'jump':
        push('jumpStep', {
          '@localId': localId,
          '@height': SMALL_SIZE.height,
          '@width': SMALL_SIZE.width,
          '@targetName': element.target,
          position,
          connectionPointIn: connectionPointIn(element, 'in'),
        })
        break
      case 'selection-divergence':
      case 'simultaneous-divergence':
        push(TAGS[element.type], {
          '@localId': localId,
          '@height': 1,
          '@width': (element.branches - 1) * BRANCH_COLUMN + STEP_SIZE.width,
          position,
          connectionPointIn: connectionPointIn(element, 'in'),
          connectionPointOut: outputs.map((handle) => ({
            '@formalParameter': handle,
            relPosition: handlePosition(element, handle),
          })),
        })
        break
      case 'selection-convergence':
      case 'simultaneous-convergence':
        push(TAGS[element.type], {
          '@localId': localId,
          '@height': 1,
          '@width': (element.branches - 1) * BRANCH_COLUMN + STEP_SIZE.width,
          position,
          connectionPointIn: inputs.map((handle) => connectionPointIn(element, handle)),
          connectionPointOut: { relPosition: handlePosition(element, 'out') },
        })
        break
    }
  }

  const steps = chart.elements.filter((element): element is SfcStep => element.type === 'step')
  for (const step of steps) {
    if (step.actions.length === 0) continue
    push('actionBlock', {
      '@localId': nextLocalId++,
      '@height': step.actions.length * 20,
      '@width': 160,
      position: point(step.position.x + STEP_SIZE.width + 20, step.position.y),
      connectionPointIn: {
        relPosition: point(0, STEP_SIZE.height / 2),
        connection: [{ '@refLocalId': localIds.get(step.id) }],
      },
      action: step.actions.map((action, index) => ({
        '@localId': nextLocalId++,
        '@qualifier': action.qualifier,
        ...(SFC_TIMED_QUALIFIERS.has(action.qualifier) && action.duration ? { '@duration': action.duration } : {}),
        relPosition: point(0, index * 20),
        reference: { '@name': action.name },
      })),
    })
  }

  return {
    body: { SFC: groups },
    ...(chart.actions.length > 0
      ? {
          actions: {
            action: chart.actions.map((action) => ({ '@name': action.name, body: { ST: xhtml(action.body) } })),
          },
        }
      : {}),
  }
}

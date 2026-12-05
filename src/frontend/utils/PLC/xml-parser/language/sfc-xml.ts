/**
 * A PLCopen TC6 `SFC` body as an SFC chart. Reverse of
 * `xml-generator/old-editor/language/sfc-xml.ts`, and it also reads the SFC
 * bodies of other tools (Beremiz, CODESYS).
 *
 * A link from a divergence finds its branch from the `formalParameter` of
 * the connection. A file without it gives the branches from left to right,
 * in the order of the x positions of the next elements.
 */

import {
  SFC_MAX_BRANCHES,
  SFC_MIN_BRANCHES,
  SFC_QUALIFIERS,
  type SfcAction,
  type SfcActionAssociation,
  type SfcBranchType,
  type SfcChart,
  type SfcElement,
  type SfcLink,
  type SfcQualifier,
  type SfcStep,
} from '../../../../../middleware/shared/utils/sfc/schema'
import { extractXhtmlText } from '../variable-xml'
import { asArray, asRecord, asString } from '../xml-node'

const BRANCH_TAGS: Record<string, SfcBranchType> = {
  selectionDivergence: 'selection-divergence',
  selectionConvergence: 'selection-convergence',
  simultaneousDivergence: 'simultaneous-divergence',
  simultaneousConvergence: 'simultaneous-convergence',
}

const position = (node: Record<string, unknown>) => {
  const p = asRecord(node.position)
  return { x: Number(asString(p['@x'])) || 0, y: Number(asString(p['@y'])) || 0 }
}

const clampBranches = (count: number) => Math.min(SFC_MAX_BRANCHES, Math.max(SFC_MIN_BRANCHES, count))

/** The text of an ST body (`<ST><xhtml:p>`), or undefined when the body is in another language. */
function stText(body: unknown): string | undefined {
  const record = asRecord(body)
  return record.ST !== undefined ? extractXhtmlText(record.ST) : undefined
}

interface PendingConnection {
  target: string
  targetHandle: string
  refLocalId: string
  formalParameter: string | undefined
}

export function parseSfcXml(
  pouName: string,
  sfcXml: unknown,
  actionsXml?: unknown,
  transitionsXml?: unknown,
): { body: SfcChart; warnings: string[] } {
  const sfc = asRecord(sfcXml)
  const warnings: string[] = []
  const elements: SfcElement[] = []
  const byLocalId = new Map<string, SfcElement>()
  const pending: PendingConnection[] = []

  const actions: SfcAction[] = asArray(asRecord(actionsXml).action).map((raw, index) => {
    const action = asRecord(raw)
    const name = asString(action['@name'])
    const body = stText(action.body)
    if (body === undefined) warnings.push(`POU "${pouName}": the action "${name}" is not in ST, so its body is empty`)
    return { id: `action-${index + 1}`, name, body: body ?? '' }
  })
  const namedTransitions = new Map(
    asArray(asRecord(transitionsXml).transition).map((raw) => {
      const transition = asRecord(raw)
      return [asString(transition['@name']).toUpperCase(), stText(transition.body)] as const
    }),
  )

  const register = (node: Record<string, unknown>, element: SfcElement) => {
    elements.push(element)
    byLocalId.set(asString(node['@localId']), element)
  }
  const collect = (element: SfcElement, pointIn: unknown, handle: string) => {
    for (const connection of asArray(asRecord(pointIn).connection)) {
      const c = asRecord(connection)
      const formal = asString(c['@formalParameter'])
      pending.push({
        target: element.id,
        targetHandle: handle,
        refLocalId: asString(c['@refLocalId']),
        formalParameter: formal === '' ? undefined : formal,
      })
    }
  }

  for (const raw of asArray(sfc.step)) {
    const node = asRecord(raw)
    const step: SfcStep = {
      id: `step-${asString(node['@localId'])}`,
      type: 'step',
      name: asString(node['@name']),
      initial: asString(node['@initialStep']) === 'true',
      position: position(node),
      actions: [],
    }
    register(node, step)
    collect(step, node.connectionPointIn, 'in')
  }

  for (const raw of asArray(sfc.transition)) {
    const node = asRecord(raw)
    const condition = asRecord(node.condition)
    let text = 'FALSE'
    if (condition.inline !== undefined) {
      text = stText(condition.inline) ?? 'FALSE'
      if (stText(condition.inline) === undefined) {
        warnings.push(`POU "${pouName}": a transition condition is not in ST, so it is FALSE`)
      }
    } else if (condition.reference !== undefined) {
      const name = asString(asRecord(condition.reference)['@name'])
      const named = namedTransitions.get(name.toUpperCase())
      // A named transition holds `:= <expression>;` in ST. A name without a transition is a BOOL variable.
      text =
        named !== undefined
          ? named
              .trim()
              .replace(/^:=\s*/, '')
              .replace(/;\s*$/, '')
          : name
    } else if (condition.connectionPointIn !== undefined) {
      warnings.push(`POU "${pouName}": a transition condition is a diagram, which IOloom cannot read, so it is FALSE`)
    }
    if (asString(condition['@negated']) === 'true') text = `NOT (${text})`
    const transition: SfcElement = {
      id: `transition-${asString(node['@localId'])}`,
      type: 'transition',
      condition: text,
      position: position(node),
    }
    register(node, transition)
    collect(transition, node.connectionPointIn, 'in')
  }

  for (const raw of asArray(sfc.jumpStep)) {
    const node = asRecord(raw)
    const jump: SfcElement = {
      id: `jump-${asString(node['@localId'])}`,
      type: 'jump',
      target: asString(node['@targetName']),
      position: position(node),
    }
    register(node, jump)
    collect(jump, node.connectionPointIn, 'in')
  }

  for (const [tag, type] of Object.entries(BRANCH_TAGS)) {
    for (const raw of asArray(sfc[tag])) {
      const node = asRecord(raw)
      const divergence = type.endsWith('divergence')
      const count = asArray(divergence ? node.connectionPointOut : node.connectionPointIn).length
      const branch: SfcElement = {
        id: `branch-${asString(node['@localId'])}`,
        type,
        branches: clampBranches(count),
        position: position(node),
      }
      register(node, branch)
      if (divergence) collect(branch, node.connectionPointIn, 'in')
      else asArray(node.connectionPointIn).forEach((pointIn, i) => collect(branch, pointIn, `in-${i}`))
    }
  }

  // The links. A link from a divergence without a branch name takes the next free branch, from left to right.
  const links: SfcLink[] = []
  const usedBranches = new Map<string, Set<string>>()
  const byX = [...pending].sort((a, b) => {
    const ax = elements.find((e) => e.id === a.target)?.position.x ?? 0
    const bx = elements.find((e) => e.id === b.target)?.position.x ?? 0
    return ax - bx
  })
  for (const connection of [...byX.filter((c) => c.formalParameter), ...byX.filter((c) => !c.formalParameter)]) {
    const source = byLocalId.get(connection.refLocalId)
    if (!source) {
      warnings.push(`POU "${pouName}": a link goes from an element that is not in the chart, so it is dropped`)
      continue
    }
    let sourceHandle = 'out'
    if (source.type === 'selection-divergence' || source.type === 'simultaneous-divergence') {
      const used = usedBranches.get(source.id) ?? new Set<string>()
      const named =
        connection.formalParameter && /^out-\d+$/.test(connection.formalParameter)
          ? connection.formalParameter
          : undefined
      sourceHandle =
        named ??
        Array.from({ length: source.branches }, (_, i) => `out-${i}`).find((handle) => !used.has(handle)) ??
        'out-0'
      used.add(sourceHandle)
      usedBranches.set(source.id, used)
    }
    links.push({
      id: `link-${links.length + 1}`,
      source: source.id,
      sourceHandle,
      target: connection.target,
      targetHandle: connection.targetHandle,
    })
  }

  // The action blocks: each action goes to the step that its block connects to.
  let inlineCount = 0
  for (const raw of asArray(sfc.actionBlock)) {
    const node = asRecord(raw)
    const ref = asString(asRecord(asArray(asRecord(node.connectionPointIn).connection)[0])['@refLocalId'])
    const step = byLocalId.get(ref)
    if (step?.type !== 'step') {
      warnings.push(`POU "${pouName}": an action block is not connected to a step, so it is dropped`)
      continue
    }
    for (const actionRaw of asArray(node.action)) {
      const action = asRecord(actionRaw)
      const qualifierText = asString(action['@qualifier']) || 'N'
      const qualifier = (qualifierText === 'P1' ? 'P' : qualifierText) as SfcQualifier
      if (!SFC_QUALIFIERS.includes(qualifier)) {
        warnings.push(
          `POU "${pouName}": the qualifier ${qualifierText} of step "${step.name}" is not supported, so the action is dropped`,
        )
        continue
      }
      let name = asString(asRecord(action.reference)['@name'])
      if (action.inline !== undefined) {
        inlineCount += 1
        name = `${step.name}_Inline${inlineCount}`
        actions.push({ id: `action-inline-${inlineCount}`, name, body: stText(action.inline) ?? '' })
      }
      const duration = asString(action['@duration'])
      const association: SfcActionAssociation = {
        id: `${step.id}-a${step.actions.length + 1}`,
        qualifier,
        name,
        ...(duration !== '' ? { duration } : {}),
      }
      step.actions.push(association)
    }
  }

  if (sfc.macroStep !== undefined) {
    warnings.push(`POU "${pouName}": IOloom cannot read a macro step, so it is dropped`)
  }

  return { body: { name: pouName, elements, links, actions }, warnings }
}

import {
  SFC_STEP_TYPE,
  SFC_TIMED_QUALIFIERS,
  type SfcChart,
  type SfcElement,
  type SfcLink,
  type SfcStep,
} from './schema'

/** A fault in a chart. `elementId` names the element that the editor selects. */
export interface SfcIssue {
  elementId: string
  message: string
}

/** A transition, with the steps before it and after it. */
export interface SfcResolvedTransition {
  id: string
  /** The name of the BOOL that holds "the transition fires in this scan". */
  variable: string
  /** The name of the BOOL that holds the value of the condition in this scan. */
  conditionVariable: string
  condition: string
  /** The ids of the steps that must all be active. */
  from: string[]
  /** The ids of the steps that the transition activates. */
  to: string[]
  /**
   * The transitions of the same selection divergence that have a higher
   * priority. The transition fires only when none of them fires.
   */
  higherPriority: string[]
}

export interface SfcAnalysis {
  steps: SfcStep[]
  transitions: SfcResolvedTransition[]
  issues: SfcIssue[]
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

/** True when the text is an IEC identifier. IEC does not permit two underscores in sequence. */
export function isSfcIdentifier(text: string): boolean {
  return IDENTIFIER.test(text) && !text.includes('__')
}

/** The name of the BOOL of the transition with the index (from 0) in the chart. */
export function sfcTransitionVariable(index: number): string {
  return `_SFC_T${index + 1}`
}

/** The name of the BOOL of the condition of the transition with the index (from 0) in the chart. */
export function sfcConditionVariable(index: number): string {
  return `_SFC_C${index + 1}`
}

/**
 * Find the steps before and after each transition, and the faults of the chart.
 *
 * The rules are the rules of IEC 61131-3 for the structure of a chart:
 * - A step or a simultaneous convergence of steps comes before a transition.
 *   A selection divergence can be between a step and its transitions.
 * - A step, a jump, or a simultaneous divergence to steps comes after a
 *   transition. A selection convergence can be between the transitions and
 *   the next step.
 */
export function analyzeSfcChart(chart: SfcChart): SfcAnalysis {
  const issues: SfcIssue[] = []
  const byId = new Map<string, SfcElement>(chart.elements.map((element) => [element.id, element]))
  const steps = chart.elements.filter((element): element is SfcStep => element.type === 'step')
  const stepsByName = new Map<string, SfcStep>()

  for (const step of steps) {
    if (!isSfcIdentifier(step.name)) {
      issues.push({ elementId: step.id, message: `The step name "${step.name}" is not a valid identifier.` })
      continue
    }
    const key = step.name.toUpperCase()
    if (key.startsWith('_SFC_') || key === SFC_STEP_TYPE) {
      issues.push({ elementId: step.id, message: `The step name "${step.name}" is kept for the generated ST.` })
      continue
    }
    if (stepsByName.has(key)) {
      issues.push({ elementId: step.id, message: `Two steps have the name "${step.name}".` })
      continue
    }
    stepsByName.set(key, step)
  }

  const initialSteps = steps.filter((step) => step.initial)
  if (initialSteps.length === 0) {
    issues.push({ elementId: steps[0]?.id ?? '', message: 'The chart has no initial step.' })
  } else if (initialSteps.length > 1) {
    for (const step of initialSteps.slice(1)) {
      issues.push({ elementId: step.id, message: 'The chart has more than one initial step.' })
    }
  }

  for (const step of steps) {
    for (const association of step.actions) {
      if (association.name.trim() === '') {
        issues.push({ elementId: step.id, message: `An action of step "${step.name}" has no name.` })
      }
      if (SFC_TIMED_QUALIFIERS.has(association.qualifier) && !association.duration?.trim()) {
        issues.push({
          elementId: step.id,
          message: `The action "${association.name}" of step "${step.name}" has the qualifier ${association.qualifier} and no time.`,
        })
      }
    }
  }

  const linksIn = (id: string, handle?: string): SfcLink[] =>
    chart.links.filter((link) => link.target === id && (handle === undefined || link.targetHandle === handle))
  const linksOut = (id: string, handle?: string): SfcLink[] =>
    chart.links.filter((link) => link.source === id && (handle === undefined || link.sourceHandle === handle))

  /** The steps that come before the input handle of an element. */
  const stepsBefore = (id: string, handle: string, transitionId: string, seen: Set<string>): string[] => {
    const links = linksIn(id, handle)
    if (links.length !== 1) {
      issues.push({
        elementId: transitionId,
        message: links.length === 0 ? 'Nothing comes before this transition.' : 'Two links go into one input.',
      })
      return []
    }
    const source = byId.get(links[0].source)
    if (!source || seen.has(source.id)) {
      issues.push({ elementId: transitionId, message: 'The link before this transition is not valid.' })
      return []
    }
    seen.add(source.id)
    switch (source.type) {
      case 'step':
        return [source.id]
      case 'selection-divergence':
        return stepsBefore(source.id, 'in', transitionId, seen)
      case 'simultaneous-convergence':
        return Array.from({ length: source.branches }, (_, i) =>
          stepsBefore(source.id, `in-${i}`, transitionId, seen),
        ).flat()
      default:
        issues.push({ elementId: transitionId, message: `A ${source.type} cannot come before a transition.` })
        return []
    }
  }

  /** The steps that come after the output handle of an element. */
  const stepsAfter = (id: string, handle: string, transitionId: string, seen: Set<string>): string[] => {
    const links = linksOut(id, handle)
    if (links.length !== 1) {
      issues.push({
        elementId: transitionId,
        message: links.length === 0 ? 'Nothing comes after this transition.' : 'Two links go out of one output.',
      })
      return []
    }
    const target = byId.get(links[0].target)
    if (!target || seen.has(target.id)) {
      issues.push({ elementId: transitionId, message: 'The link after this transition is not valid.' })
      return []
    }
    seen.add(target.id)
    switch (target.type) {
      case 'step':
        return [target.id]
      case 'jump': {
        const step = stepsByName.get(target.target.toUpperCase())
        if (!step) {
          issues.push({ elementId: target.id, message: `The jump goes to "${target.target}", which is not a step.` })
          return []
        }
        return [step.id]
      }
      case 'selection-convergence':
        return stepsAfter(target.id, 'out', transitionId, seen)
      case 'simultaneous-divergence':
        return Array.from({ length: target.branches }, (_, i) =>
          stepsAfter(target.id, `out-${i}`, transitionId, seen),
        ).flat()
      default:
        issues.push({ elementId: transitionId, message: `A ${target.type} cannot come after a transition.` })
        return []
    }
  }

  const transitionElements = chart.elements.filter((element) => element.type === 'transition')
  const transitions: SfcResolvedTransition[] = transitionElements.map((transition, index) => {
    if (transition.condition.trim() === '') {
      issues.push({ elementId: transition.id, message: 'The transition has no condition.' })
    }
    return {
      id: transition.id,
      variable: sfcTransitionVariable(index),
      conditionVariable: sfcConditionVariable(index),
      condition: transition.condition,
      from: [...new Set(stepsBefore(transition.id, 'in', transition.id, new Set([transition.id])))],
      to: [...new Set(stepsAfter(transition.id, 'out', transition.id, new Set([transition.id])))],
      higherPriority: [],
    }
  })

  // A selection divergence: branch 0 has the highest priority (IEC 61131-3, the left branch).
  for (const divergence of chart.elements) {
    if (divergence.type !== 'selection-divergence') continue
    const ordered: string[] = []
    for (let i = 0; i < divergence.branches; i++) {
      const link = linksOut(divergence.id, `out-${i}`)[0]
      const target = link ? byId.get(link.target) : undefined
      if (target?.type !== 'transition') {
        issues.push({
          elementId: divergence.id,
          message: `Branch ${i + 1} of the selection divergence has no transition.`,
        })
        continue
      }
      const resolved = transitions.find((transition) => transition.id === target.id)
      if (resolved) resolved.higherPriority = [...ordered]
      ordered.push(target.id)
    }
  }

  return { steps, transitions, issues }
}

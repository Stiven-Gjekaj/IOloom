import { analyzeSfcChart, type SfcIssue } from './analyze'
import type { SfcActionAssociation, SfcChart, SfcStep } from './schema'

/** The structure type of a step: `<step>.X` is TRUE while the step is active, `<step>.T` is its time. */
export const SFC_STEP_TYPE = 'IOLOOM_SFC_STEP'

/** The longest time that `<step>.T` counts to. It is in the range of a 32-bit TIME in ms. */
export const SFC_STEP_TIME_LIMIT = 'T#24d'

/** A variable that the generated ST needs. The POU declares it as a local variable. */
export interface SfcGeneratedVariable {
  name: string
  /** `base-type` for BOOL, `derived` for the step type and the standard function blocks. */
  type: { definition: 'base-type' | 'derived'; value: string }
  initialValue?: string
  /** The element that owns the variable. */
  elementId: string
}

export interface SfcStResult {
  /** The ST statements of the body. */
  body: string
  /** One entry for each line of `body`: the id of the element that the line comes from. */
  lineElements: (string | undefined)[]
  variables: SfcGeneratedVariable[]
  issues: SfcIssue[]
}

/** The fields of the step structure type. */
export const SFC_STEP_TYPE_FIELDS = [
  { name: 'X', type: 'BOOL' },
  { name: 'T', type: 'TIME' },
] as const

const stepTimer = (step: SfcStep) => `_SFC_${step.name}_T`

interface ActionTarget {
  /** The name as the first association wrote it. */
  name: string
  /** The body of a named action, or undefined for a BOOL variable. */
  body: string | undefined
  /** The index, from 1, for the generated names. */
  index: number
  uses: { step: SfcStep; association: SfcActionAssociation }[]
}

/**
 * Turn a chart into ST, as IEC 61131-3 describes the evolution of a chart.
 *
 * One scan does these things in this sequence:
 * 1. It updates the time `<step>.T` of each active step, so that a condition
 *    such as `S2.T >= T#3s` sees the time of this scan. The time keeps its
 *    value when the step is deactivated.
 * 2. It calculates each transition: all steps before it are active, its
 *    condition is TRUE, and no transition with a higher priority fires.
 * 3. It deactivates the steps before each transition that fires. Then it
 *    activates the steps after it, and sets their time to 0. A step that a
 *    transition activates cannot be deactivated again in the same scan, so
 *    the chart moves at most one step for each scan. All steps of a parallel
 *    branch must be active before the transition after the convergence fires.
 * 4. It calculates each action from its qualifiers, and writes the BOOL
 *    variable or runs the body of the named action.
 */
export function generateSfcSt(chart: SfcChart): SfcStResult {
  const analysis = analyzeSfcChart(chart)
  const lines: string[] = []
  const lineElements: (string | undefined)[] = []
  const variables: SfcGeneratedVariable[] = []
  const stepsById = new Map(analysis.steps.map((step) => [step.id, step]))
  const transitionsById = new Map(analysis.transitions.map((transition) => [transition.id, transition]))

  const emit = (text: string, elementId?: string) => {
    for (const line of text.split('\n')) {
      lines.push(line)
      lineElements.push(elementId)
    }
  }

  for (const step of analysis.steps) {
    variables.push({
      name: step.name,
      type: { definition: 'derived', value: SFC_STEP_TYPE },
      ...(step.initial ? { initialValue: '(X := TRUE)' } : {}),
      elementId: step.id,
    })
    variables.push({ name: stepTimer(step), type: { definition: 'derived', value: 'TON' }, elementId: step.id })
  }

  // The body starts with a statement, not with a comment: STruC++ counts the body line of an
  // error from the first statement, and `lineElements` counts from the first line.
  analysis.steps.forEach((step, index) => {
    const note = index === 0 ? ' (* SFC: the time of each active step. *)' : ''
    emit(`${stepTimer(step)}(IN := ${step.name}.X, PT := ${SFC_STEP_TIME_LIMIT});${note}`, step.id)
    emit(`IF ${step.name}.X THEN ${step.name}.T := ${stepTimer(step)}.ET; END_IF;`, step.id)
  })

  emit('(* SFC: the condition of each transition, and the transitions that fire in this scan. *)')
  for (const transition of analysis.transitions) {
    for (const name of [transition.conditionVariable, transition.variable]) {
      variables.push({ name, type: { definition: 'base-type', value: 'BOOL' }, elementId: transition.id })
    }
    const condition = transition.condition.trim() === '' ? 'FALSE' : transition.condition.trim()
    emit(`${transition.conditionVariable} := ${condition};`, transition.id)
    const active = transition.from.map((id) => `${stepsById.get(id)?.name ?? id}.X`)
    const blocked = transition.higherPriority.map((id) => `NOT ${transitionsById.get(id)?.variable ?? id}`)
    const terms = [...(active.length > 0 ? active : ['FALSE']), transition.conditionVariable, ...blocked]
    emit(`${transition.variable} := ${terms.join(' AND ')};`, transition.id)
  }

  emit('(* SFC: deactivate the steps before each transition that fires. *)')
  for (const transition of analysis.transitions) {
    if (transition.from.length === 0) continue
    const statements = transition.from.map((id) => `  ${stepsById.get(id)?.name}.X := FALSE;`)
    emit([`IF ${transition.variable} THEN`, ...statements, 'END_IF;'].join('\n'), transition.id)
  }

  emit('(* SFC: activate the steps after each transition that fires. *)')
  for (const transition of analysis.transitions) {
    if (transition.to.length === 0) continue
    const statements = transition.to.flatMap((id) => {
      const step = stepsById.get(id)
      return step
        ? [
            `  ${step.name}.X := TRUE;`,
            `  ${step.name}.T := T#0s;`,
            // Restart the timer now: the time counts from this scan, also when the step was active.
            `  ${stepTimer(step)}(IN := FALSE);`,
            `  ${stepTimer(step)}(IN := TRUE, PT := ${SFC_STEP_TIME_LIMIT});`,
          ]
        : []
    })
    emit([`IF ${transition.variable} THEN`, ...statements, 'END_IF;'].join('\n'), transition.id)
  }

  const namedActions = new Map(chart.actions.map((action) => [action.name.trim().toUpperCase(), action]))
  const targets = new Map<string, ActionTarget>()
  for (const step of analysis.steps) {
    for (const association of step.actions) {
      const name = association.name.trim()
      if (name === '') continue
      const key = name.toUpperCase()
      let target = targets.get(key)
      if (!target) {
        target = { name, body: namedActions.get(key)?.body, index: targets.size + 1, uses: [] }
        targets.set(key, target)
      }
      target.uses.push({ step, association })
    }
  }

  let counter = 0
  for (const target of targets.values()) {
    const kind = target.body === undefined ? 'a BOOL variable' : 'a named action'
    emit(`(* SFC: action ${target.name}, ${kind}. *)`)
    const terms: string[] = []
    const stored = `_SFC_A${target.index}_S`
    const hasStored = target.uses.some(
      ({ association }) => association.qualifier === 'S' || association.qualifier === 'R',
    )
    if (hasStored) {
      variables.push({
        name: stored,
        type: { definition: 'base-type', value: 'BOOL' },
        elementId: target.uses[0].step.id,
      })
    }
    // S first and R after it: when both are active in one scan, R wins (IEC 61131-3, RS flip-flop).
    const ordered = [...target.uses].sort(
      (a, b) => Number(a.association.qualifier === 'R') - Number(b.association.qualifier === 'R'),
    )
    for (const { step, association } of ordered) {
      const active = `${step.name}.X`
      switch (association.qualifier) {
        case 'N':
          terms.push(active)
          break
        case 'S':
          emit(`IF ${active} THEN ${stored} := TRUE; END_IF;`, step.id)
          break
        case 'R':
          emit(`IF ${active} THEN ${stored} := FALSE; END_IF;`, step.id)
          break
        case 'P': {
          const instance = `_SFC_P${++counter}`
          variables.push({ name: instance, type: { definition: 'derived', value: 'R_TRIG' }, elementId: step.id })
          emit(`${instance}(CLK := ${active});`, step.id)
          terms.push(`${instance}.Q`)
          break
        }
        case 'L': {
          const instance = `_SFC_L${++counter}`
          variables.push({ name: instance, type: { definition: 'derived', value: 'TON' }, elementId: step.id })
          emit(`${instance}(IN := ${active}, PT := ${association.duration?.trim() || 'T#0s'});`, step.id)
          terms.push(`(${active} AND NOT ${instance}.Q)`)
          break
        }
        case 'D': {
          const instance = `_SFC_D${++counter}`
          variables.push({ name: instance, type: { definition: 'derived', value: 'TON' }, elementId: step.id })
          emit(`${instance}(IN := ${active}, PT := ${association.duration?.trim() || 'T#0s'});`, step.id)
          terms.push(`${instance}.Q`)
          break
        }
      }
    }
    if (hasStored) terms.push(stored)
    const value = terms.length > 0 ? terms.join(' OR ') : 'FALSE'
    const owner = target.uses[0].step.id
    if (target.body === undefined) {
      emit(`${target.name} := ${value};`, owner)
    } else {
      const flag = `_SFC_A${target.index}`
      variables.push({ name: flag, type: { definition: 'base-type', value: 'BOOL' }, elementId: owner })
      emit(`${flag} := ${value};`, owner)
      const body = target.body
        .split('\n')
        .map((line) => (line.trim() === '' ? '' : `  ${line}`))
        .join('\n')
      emit([`IF ${flag} THEN`, body, 'END_IF;'].join('\n'), owner)
    }
  }

  return { body: lines.join('\n'), lineElements, variables, issues: analysis.issues }
}

/** The id of the element that a line of the generated body (from 1) comes from. */
export function sfcElementAtLine(result: Pick<SfcStResult, 'lineElements'>, line: number): string | undefined {
  for (let i = Math.min(line, result.lineElements.length) - 1; i >= 0; i--) {
    const id = result.lineElements[i]
    if (id !== undefined) return id
  }
  return undefined
}

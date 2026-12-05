import { z } from 'zod'

/**
 * The SFC chart of a POU (IEC 61131-3, sequential function chart).
 *
 * The elements are the elements of the PLCopen TC6 `SFC` body: steps,
 * transitions, jumps, and the four branch elements. A link connects the
 * output handle of one element to the input handle of the next element.
 *
 * Handles:
 * - A step and a transition have the input `in` and the output `out`.
 * - A jump has only the input `in`.
 * - A divergence has the input `in` and the outputs `out-0` to `out-<n-1>`.
 * - A convergence has the inputs `in-0` to `in-<n-1>` and the output `out`.
 *
 * The branch with the lower number has the higher priority in a selection
 * divergence. The editor draws branch 0 at the left, as IEC 61131-3 says.
 */

/** The structure type of a step: `<step>.X` is TRUE while the step is active, `<step>.T` is its time. */
export const SFC_STEP_TYPE = 'IOLOOM_SFC_STEP'

export const SFC_QUALIFIERS = ['N', 'S', 'R', 'P', 'L', 'D'] as const
export type SfcQualifier = (typeof SFC_QUALIFIERS)[number]

/** The qualifiers that need a time. */
export const SFC_TIMED_QUALIFIERS: ReadonlySet<SfcQualifier> = new Set(['L', 'D'])

export const SFC_BRANCH_TYPES = [
  'selection-divergence',
  'selection-convergence',
  'simultaneous-divergence',
  'simultaneous-convergence',
] as const
export type SfcBranchType = (typeof SFC_BRANCH_TYPES)[number]

export const SFC_MIN_BRANCHES = 2
export const SFC_MAX_BRANCHES = 8

const positionSchema = z.object({ x: z.number(), y: z.number() })

export const sfcActionAssociationSchema = z.object({
  id: z.string(),
  qualifier: z.enum(SFC_QUALIFIERS),
  /** The name of a BOOL variable, or the name of an action of the chart. */
  name: z.string(),
  /** A TIME literal such as `T#5s`. Only the qualifiers L and D use it. */
  duration: z.string().optional(),
})

export const sfcStepSchema = z.object({
  id: z.string(),
  type: z.literal('step'),
  name: z.string(),
  initial: z.boolean(),
  position: positionSchema,
  actions: z.array(sfcActionAssociationSchema),
})

export const sfcTransitionSchema = z.object({
  id: z.string(),
  type: z.literal('transition'),
  /** A BOOL expression in Structured Text. */
  condition: z.string(),
  position: positionSchema,
})

export const sfcJumpSchema = z.object({
  id: z.string(),
  type: z.literal('jump'),
  /** The name of the step that the jump activates. */
  target: z.string(),
  position: positionSchema,
})

export const sfcBranchSchema = z.object({
  id: z.string(),
  type: z.enum(SFC_BRANCH_TYPES),
  branches: z.number().int().min(SFC_MIN_BRANCHES).max(SFC_MAX_BRANCHES),
  position: positionSchema,
})

export const sfcElementSchema = z.union([sfcStepSchema, sfcTransitionSchema, sfcJumpSchema, sfcBranchSchema])

export const sfcLinkSchema = z.object({
  id: z.string(),
  source: z.string(),
  sourceHandle: z.string(),
  target: z.string(),
  targetHandle: z.string(),
})

/** A named action. Its body is Structured Text. */
export const sfcActionSchema = z.object({
  id: z.string(),
  name: z.string(),
  body: z.string(),
})

export const sfcChartSchema = z.object({
  /** The name of the POU, as in the LD and FBD bodies. */
  name: z.string(),
  elements: z.array(sfcElementSchema),
  links: z.array(sfcLinkSchema),
  actions: z.array(sfcActionSchema),
})

export type SfcActionAssociation = z.infer<typeof sfcActionAssociationSchema>
export type SfcStep = z.infer<typeof sfcStepSchema>
export type SfcTransition = z.infer<typeof sfcTransitionSchema>
export type SfcJump = z.infer<typeof sfcJumpSchema>
export type SfcBranch = z.infer<typeof sfcBranchSchema>
export type SfcElement = z.infer<typeof sfcElementSchema>
export type SfcLink = z.infer<typeof sfcLinkSchema>
export type SfcAction = z.infer<typeof sfcActionSchema>
export type SfcChart = z.infer<typeof sfcChartSchema>

/** True when the value has the shape of a chart. An old SFC body is a string. */
export function isSfcChart(value: unknown): value is SfcChart {
  return sfcChartSchema.safeParse(value).success
}

/** The handles of an element: the inputs and the outputs. */
export function sfcElementHandles(element: SfcElement): { inputs: string[]; outputs: string[] } {
  switch (element.type) {
    case 'step':
    case 'transition':
      return { inputs: ['in'], outputs: ['out'] }
    case 'jump':
      return { inputs: ['in'], outputs: [] }
    case 'selection-divergence':
    case 'simultaneous-divergence':
      return { inputs: ['in'], outputs: Array.from({ length: element.branches }, (_, i) => `out-${i}`) }
    case 'selection-convergence':
    case 'simultaneous-convergence':
      return { inputs: Array.from({ length: element.branches }, (_, i) => `in-${i}`), outputs: ['out'] }
  }
}

/** The chart of a new SFC POU: one initial step. */
export function createInitialSfcChart(name: string): SfcChart {
  return {
    name,
    elements: [
      { id: 'step-init', type: 'step', name: 'Init', initial: true, position: { x: 200, y: 40 }, actions: [] },
    ],
    links: [],
    actions: [],
  }
}

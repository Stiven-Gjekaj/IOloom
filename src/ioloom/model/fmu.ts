// A Functional Mock-up Unit (FMU, FMI 2.0 or 3.0) in a project: its variables, and the links of
// its inputs and outputs to the signals. An FMU input reads a PLC output, and an FMU output
// drives a PLC input. This file has no dependency on Node, Electron, or React.
import { z } from 'zod'

import type { Schematic, Signal } from './schematic'

/** The kind of the value of a variable. IOloom links a real, an integer, or a Boolean. */
export type FmuKind = 'real' | 'integer' | 'boolean' | 'string' | 'other'

/** The causality of a variable that the project shows. */
export type FmuCausality = 'input' | 'output' | 'parameter'

/** A variable of the model description. */
export interface FmuVariable {
  name: string
  valueReference: number
  causality: FmuCausality
  /** The FMI type, for example Real (FMI 2.0) or Float64 (FMI 3.0). */
  type: string
  kind: FmuKind
  /** The start value, as the model description gives it. */
  start?: string
  unit?: string
  description?: string
}

/** A link of a variable to a signal. */
export interface FmuLink {
  variable: string
  signalId: string
}

/** An FMU of the project: what IOloom read from its `modelDescription.xml`, and the links. */
export interface FmuSetup {
  id: string
  /** The name of the `.fmu` file. */
  fileName: string
  modelName: string
  fmiVersion: '2.0' | '3.0'
  modelIdentifier: string
  /** The guid (FMI 2.0) or the instantiationToken (FMI 3.0). */
  token: string
  /** The interfaces of the FMU. */
  interfaces: ('ModelExchange' | 'CoSimulation')[]
  /** The step size of the default experiment, in seconds. */
  stepSize?: number
  /** The platforms of the binaries in the FMU, for example linux64. */
  platforms: string[]
  /** True when the FMU has its C source files. */
  hasSources: boolean
  variables: FmuVariable[]
  links: FmuLink[]
}

const kind = z.union([
  z.literal('real'),
  z.literal('integer'),
  z.literal('boolean'),
  z.literal('string'),
  z.literal('other'),
])
const variableSchema = z.object({
  name: z.string().min(1),
  valueReference: z.number().int().nonnegative(),
  causality: z.union([z.literal('input'), z.literal('output'), z.literal('parameter')]),
  type: z.string(),
  kind,
  start: z.string().optional(),
  unit: z.string().optional(),
  description: z.string().optional(),
})

export const fmuSetupSchema = z.object({
  id: z.string().min(1),
  fileName: z.string(),
  modelName: z.string(),
  fmiVersion: z.union([z.literal('2.0'), z.literal('3.0')]),
  modelIdentifier: z.string(),
  token: z.string(),
  interfaces: z.array(z.union([z.literal('ModelExchange'), z.literal('CoSimulation')])),
  stepSize: z.number().positive().optional(),
  platforms: z.array(z.string()),
  hasSources: z.boolean(),
  variables: z.array(variableSchema),
  links: z.array(z.object({ variable: z.string().min(1), signalId: z.string().min(1) })),
})

/**
 * Why a variable cannot link to a signal, or null when it can. An input reads a PLC output (Q),
 * and an output drives a PLC input (I). A Boolean links to BOOL, and a number to INT or REAL.
 */
export function fmuLinkProblem(v: FmuVariable, g: Signal): string | null {
  if (v.causality === 'parameter') return `${v.name} is a parameter. Only an input or an output links to a signal.`
  if (v.causality === 'input' && g.direction !== 'Q')
    return `${v.name} is an input of the FMU. It reads a PLC output, and ${g.name} is a PLC input.`
  if (v.causality === 'output' && g.direction !== 'I')
    return `${v.name} is an output of the FMU. It drives a PLC input, and ${g.name} is a PLC output.`
  if (v.kind === 'boolean' && g.dataType !== 'BOOL') return `${v.name} is a Boolean, and ${g.name} is not BOOL.`
  if ((v.kind === 'real' || v.kind === 'integer') && g.dataType === 'BOOL')
    return `${v.name} is a number, and ${g.name} is BOOL.`
  if (v.kind === 'string' || v.kind === 'other') return `IOloom cannot link ${v.name}: its type is ${v.type}.`
  return null
}

const replaceFmu = (s: Schematic, fmuId: string, f: (x: FmuSetup) => FmuSetup): Schematic => ({
  ...s,
  fmus: (s.fmus ?? []).map((x) => (x.id === fmuId ? f(x) : x)),
})

/** Adds an FMU to the project, or replaces the FMU with the same ID. */
export function addFmu(s: Schematic, fmu: FmuSetup): Schematic {
  const rest = (s.fmus ?? []).filter((x) => x.id !== fmu.id)
  return { ...s, fmus: [...rest, fmu] }
}

/** Removes an FMU and its links. */
export function removeFmu(s: Schematic, fmuId: string): Schematic {
  const fmus = (s.fmus ?? []).filter((x) => x.id !== fmuId)
  if (fmus.length > 0) return { ...s, fmus }
  const next = { ...s }
  delete next.fmus
  return next
}

/**
 * Links a variable of an FMU to a signal, or removes its link when signalId is null. A variable
 * has one link at most. Gives the schematic, or a message when the link is not possible.
 */
export function linkFmuVariable(
  s: Schematic,
  fmuId: string,
  variable: string,
  signalId: string | null,
): Schematic | string {
  const fmu = (s.fmus ?? []).find((x) => x.id === fmuId)
  const v = fmu?.variables.find((x) => x.name === variable)
  if (!fmu || !v) return `The FMU has no variable ${variable}.`
  const rest = fmu.links.filter((l) => l.variable !== variable)
  if (signalId === null) return replaceFmu(s, fmuId, (x) => ({ ...x, links: rest }))
  const g = s.signals.find((x) => x.id === signalId)
  if (!g) return 'The signal is not in the project.'
  const problem = fmuLinkProblem(v, g)
  if (problem) return problem
  return replaceFmu(s, fmuId, (x) => ({ ...x, links: [...rest, { variable, signalId }] }))
}

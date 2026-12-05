/**
 * Direct addresses in the code, for example `%QX0.0 := %IX0.0 AND %IX0.1;`.
 *
 * IEC 61131-3 permits a direct address in a body, and the class writes it so in CODESYS and Machine Expert. STruC++
 * reads a direct address only in a declaration (`AT %IX0.0`). This step changes the transpiler IR before the
 * emitters see it, so the compiler is not changed:
 *
 * - Each address that a body uses gets one hidden global variable `_IX0_0 AT %IX0.0 : BOOL`, for all the POUs.
 *   A global variable, because STruC++ refuses two variables at one address, and because a FUNCTION_BLOCK cannot
 *   declare a located variable.
 * - Each POU that uses the address gets a `VAR_EXTERNAL _IX0_0 : BOOL`.
 * - The body names the variable in place of the address. The name has the same length as the address, so the
 *   line and the column of a compile error do not move.
 *
 * A variable that the user declares at the address wins (see `directAddressTarget`). The step reads ST and IL text,
 * and the operands of the contacts, coils and variable boxes of LD and FBD.
 */

import {
  type DeclaredVariable,
  directAddressTarget,
  directAddressType,
  normalizeDirectAddress,
} from '../../../ioloom/program/direct-addresses'
import { directAddresses } from '../../../ioloom/program/st-lexer'
import type { TranspileBody, TranspilePou, TranspileProject, TranspileVariable } from './st-transpiler/types'
import type { RFNode } from './st-transpiler/walker/types'

/** Gives the name for an address in one POU, and records what the POU must declare to reach it. */
type NameFor = (address: string) => string

/** Writes the name of a variable in place of each direct address of an ST or IL text. */
export function rewriteDirectAddressesInText(text: string, nameFor: NameFor): string {
  const found = directAddresses(text)
  if (found.length === 0) return text
  let out = ''
  let at = 0
  for (const { address, offset } of found) {
    out += text.slice(at, offset) + nameFor(address)
    at = offset + address.length
  }
  return out + text.slice(at)
}

/** Declares the variables behind the direct addresses of all POUs, and names them in the bodies. */
export function withDirectAddressVariables(project: TranspileProject): TranspileProject {
  const globals = project.configuration.globalVariables
  const hidden = new Map<string, TranspileVariable>()

  const pous = project.pous.map((pou) => {
    const externals = new Map<string, TranspileVariable>()
    const nameFor: NameFor = (address) => {
      const target = directAddressTarget(address, pou.interface.variables as DeclaredVariable[], globals)
      if (target.kind === 'local') return target.name
      if (target.kind === 'global') {
        const global = globals.find((v) => v.name === target.name)
        if (global)
          externals.set(global.name.toUpperCase(), { name: global.name, type: global.type, class: 'external' })
        return target.name
      }
      const location = normalizeDirectAddress(address)
      const type: TranspileVariable['type'] = { definition: 'base-type', value: directAddressType(location) }
      hidden.set(location, { name: target.name, type, location })
      externals.set(target.name.toUpperCase(), { name: target.name, type, class: 'external' })
      return target.name
    }

    const body = rewriteBody(pou.body, nameFor)
    if (body === pou.body) return pou
    const declared = new Set(pou.interface.variables.map((v) => v.name.toUpperCase()))
    const added = [...externals.entries()].filter(([key]) => !declared.has(key)).map(([, v]) => v)
    return { ...pou, body, interface: { ...pou.interface, variables: [...pou.interface.variables, ...added] } }
  })

  if (pous.every((pou, index) => pou === project.pous[index])) return project
  return {
    ...project,
    pous,
    configuration: { ...project.configuration, globalVariables: [...globals, ...hidden.values()] },
  }
}

/** The body with the names in place of the addresses, or the same object when the body has no address. */
function rewriteBody(body: TranspilePou['body'], nameFor: NameFor): TranspileBody {
  switch (body.language) {
    case 'st':
    case 'il': {
      const value = rewriteDirectAddressesInText(body.value, nameFor)
      return value === body.value ? body : { ...body, value }
    }
    case 'ld': {
      let changed = false
      const rungs = body.value.rungs.map((rung) => {
        const nodes = rewriteNodes(rung.nodes, nameFor)
        if (nodes === rung.nodes) return rung
        changed = true
        return { ...rung, nodes }
      })
      return changed ? { ...body, value: { ...body.value, rungs } } : body
    }
    case 'fbd': {
      const nodes = rewriteNodes(body.value.rung.nodes, nameFor)
      return nodes === body.value.rung.nodes ? body : { ...body, value: { rung: { ...body.value.rung, nodes } } }
    }
    default:
      // Python and C/C++ bodies are not IEC text.
      return body
  }
}

/** The node types whose operand is the text of a variable or of an expression. */
const OPERAND_NODES = new Set(['contact', 'coil', 'variable', 'input-variable', 'output-variable', 'inout-variable'])

function rewriteNodes(nodes: RFNode[], nameFor: NameFor): RFNode[] {
  let changed = false
  const out = nodes.map((node) => {
    if (!OPERAND_NODES.has(node.type)) return node
    const data = rewriteNodeData(node.data, nameFor)
    if (data === node.data) return node
    changed = true
    return { ...node, data }
  })
  return changed ? out : nodes
}

function rewriteNodeData(data: Record<string, unknown>, nameFor: NameFor): Record<string, unknown> {
  let out = data
  const variable = data['variable']
  if (typeof variable === 'object' && variable !== null && 'name' in variable && typeof variable.name === 'string') {
    const name = rewriteDirectAddressesInText(variable.name, nameFor)
    if (name !== variable.name) out = { ...out, variable: { ...variable, name } }
  }
  const expression = data['expression']
  if (typeof expression === 'string') {
    const rewritten = rewriteDirectAddressesInText(expression, nameFor)
    if (rewritten !== expression) out = { ...out, expression: rewritten }
  }
  return out
}

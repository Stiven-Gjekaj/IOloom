// What CODESYS and the tools on it, such as EcoStruxure Machine Expert, add to a PLCopen XML export
// (roadmap P14). These are `addData` entries of 3S-Smart Software Solutions, and forms that the
// standard permits but the old editor does not write:
//   - the task interval as an XML duration ("PT0.02S"), and the task settings in `addData`;
//   - a program instance with an empty `typeName`, which calls the POU of the same name;
//   - the `EXTENDS` and `IMPLEMENTS` clauses of a function block in `addData`;
//   - methods, properties, and actions, which IOloom cannot hold. The import tells the user.
import type { PLCPou } from '../../../../middleware/shared/ports/types'
import { asArray, asRecord, asString } from './xml-node'

const NAMESPACE = 'http://www.3s-software.com/plcopenxml/'

/** The `data` entries of an `addData` element with the 3S name `kind`, for example "method". */
function addDataEntries(addData: unknown, kind: string): Record<string, unknown>[] {
  return asArray(asRecord(addData).data)
    .map(asRecord)
    .filter((data) => asString(data['@name']) === `${NAMESPACE}${kind}`)
}

/** An XML duration such as "PT0.02S" or "PT1M30S" as an IEC TIME literal, or null. */
export function iecTimeFromXmlDuration(text: string): string | null {
  const match = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(
    text.trim(),
  )
  if (!match || text.trim().toUpperCase() === 'P' || text.trim().toUpperCase() === 'PT') return null
  const [, days, hours, minutes, seconds] = match.map((part) => Number(part ?? 0))
  const ms = Math.round((((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000)
  return ms % 1000 === 0 ? `T#${ms / 1000}s` : `T#${ms}ms`
}

/**
 * The interval of a cyclic task as IEC TIME text. CODESYS writes an XML duration, and it repeats
 * the interval in its task settings. Text that is already IEC TIME stays as it is. Null for a
 * task with no interval (an event task).
 */
export function taskInterval(taskXml: Record<string, unknown>): string | null {
  const interval = taskXml['@interval']
  if (typeof interval === 'string' && interval.trim() !== '') return iecTimeFromXmlDuration(interval) ?? interval
  const settings = asRecord(addDataEntries(taskXml.addData, 'tasksettings')[0]?.TaskSettings)
  if (asString(settings['@KindOfTask']) !== 'Cyclic') return null
  const value = asString(settings['@Interval'])
  const unit = asString(settings['@IntervalUnit']) || 'ms'
  return /^\d+(\.\d+)?$/.test(value) ? `T#${value}${unit}` : null
}

/** The program of a task instance. CODESYS leaves `typeName` empty and names the instance after the POU. */
export function instanceProgram(pouInstanceXml: Record<string, unknown>): string {
  return asString(pouInstanceXml['@typeName']) || asString(pouInstanceXml['@name'])
}

const textOf = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : asString(asRecord(value)['#text']).trim()

/**
 * Adds the CODESYS parts of each POU of `pouXml` to the POU of the same name in `pous`: the
 * EXTENDS and IMPLEMENTS clauses. Adds a warning for each method, property, and action, because
 * IOloom does not import them.
 */
export function applyCodesysPouExtras(pouXml: unknown, pous: PLCPou[], warnings: string[]): void {
  for (const entryRaw of asArray(pouXml)) {
    const entry = asRecord(entryRaw)
    const name = asString(entry['@name'])
    const pou = pous.find((candidate) => candidate.name === name)
    if (!pou) continue

    const inheritance = asRecord(addDataEntries(entry.addData, 'pouinheritance')[0]?.Inheritance)
    const extendsName = asArray(inheritance.Extends).map(textOf).filter(Boolean)[0]
    const implementsNames = asArray(inheritance.Implements).map(textOf).filter(Boolean)
    const clauses = [
      ...(extendsName ? [`EXTENDS ${extendsName}`] : []),
      ...(implementsNames.length > 0 ? [`IMPLEMENTS ${implementsNames.join(', ')}`] : []),
    ].join(' ')
    if (clauses && !pou.declarationClauses && (pou.pouType === 'function-block' || pou.pouType === 'interface')) {
      pou.declarationClauses = clauses
    }

    const sfc = pou.body.language === 'sfc'
    const lost: Array<[string, string]> = [
      ...addDataEntries(entry.addData, 'method').flatMap((data) =>
        asArray(data.Method).map((m): [string, string] => ['method', asString(asRecord(m)['@name'])]),
      ),
      ...addDataEntries(entry.addData, 'property').flatMap((data) =>
        asArray(data.Property).map((p): [string, string] => ['property', asString(asRecord(p)['@name'])]),
      ),
      // An SFC POU reads its actions and transitions into its chart (see language/sfc-xml.ts).
      ...(sfc
        ? []
        : asArray(asRecord(entry.actions).action).map((a): [string, string] => [
            'action',
            asString(asRecord(a)['@name']),
          ])),
      ...(sfc
        ? []
        : asArray(asRecord(entry.transitions).transition).map((t): [string, string] => [
            'transition',
            asString(asRecord(t)['@name']),
          ])),
    ]
    for (const [kind, member] of lost) {
      warnings.push(`POU "${name}": the ${kind} "${member}" was not imported, because IOloom has no ${kind}s`)
    }
  }
}

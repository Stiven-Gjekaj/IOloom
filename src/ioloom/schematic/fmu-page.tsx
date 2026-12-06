// The FMU page of the schematic editor: the FMUs of the project, their inputs, outputs, and
// parameters, the links of the variables to the signals, and the live values while a debug
// session runs. It uses only React and the stores.
import type { ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'

import { builtinModelName } from '../exchange/fmu-runner'
import { fmuLinkProblem, type FmuSetup, type FmuVariable, linkFmuVariable, removeFmu } from '../model/fmu'
import type { Schematic } from '../model/schematic'
import { fmuView, resetFmus } from './fmu-run'
import { schematicStore } from './store'

const button =
  'rounded px-2 py-1 font-caption text-xs font-medium text-neutral-1000 hover:bg-neutral-100 disabled:opacity-40 dark:text-neutral-50 dark:hover:bg-neutral-850'
const input =
  'h-6 rounded border border-neutral-300 bg-transparent px-1 font-caption text-xs text-neutral-1000 focus:border-brand focus:outline-none dark:border-neutral-700 dark:text-neutral-50'
const cell = 'border-b border-neutral-200 px-2 py-1 text-left font-caption text-xs dark:border-neutral-800'

/** Sets or removes the link of a variable, and shows why a link is not possible. */
function setLink(fmuId: string, variable: string, signalId: string | null): void {
  const st = schematicStore.getState()
  const r = linkFmuVariable(st.history.present, fmuId, variable, signalId)
  if (typeof r === 'string') st.setMessage(r)
  else st.apply(() => r)
}

const valueText = (v: number | boolean | string | undefined): string =>
  typeof v === 'number' ? String(Math.round(v * 1e6) / 1e6) : v === undefined ? '' : String(v)

function VariableRow({ fmu, v, schematic }: { fmu: FmuSetup; v: FmuVariable; schematic: Schematic }): ReactElement {
  const { t: tr } = useTranslation('ioloom')
  const value = useStore(fmuView, (x) => x.values.get(fmu.id)?.get(v.name))
  const link = fmu.links.find((l) => l.variable === v.name)
  const linkable = v.causality !== 'parameter'
  const signals = schematic.signals.filter((g) => fmuLinkProblem(v, g) === null || g.id === link?.signalId)
  return (
    <tr>
      <td className={cell}>{v.name}</td>
      <td className={cell}>{v.causality}</td>
      <td className={cell}>{v.type}</td>
      <td className={cell}>{v.start ?? ''}</td>
      <td className={cell}>{v.unit ?? ''}</td>
      <td className={cell}>{v.description ?? ''}</td>
      <td className={cell}>
        {linkable && (
          <select
            aria-label={tr('fmu.signalOf', { name: v.name })}
            className={`${input} w-36`}
            value={link?.signalId ?? ''}
            onChange={(e) => setLink(fmu.id, v.name, e.target.value === '' ? null : e.target.value)}
          >
            <option value=''>{tr('plant.none')}</option>
            {signals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.direction}, {g.dataType})
              </option>
            ))}
          </select>
        )}
      </td>
      <td className={cell}>{valueText(value)}</td>
    </tr>
  )
}

function FmuCard({ fmu, schematic }: { fmu: FmuSetup; schematic: Schematic }): ReactElement {
  const { t: tr } = useTranslation('ioloom')
  const problem = useStore(fmuView, (x) => x.problems.get(fmu.id))
  const time = useStore(fmuView, (x) => x.times.get(fmu.id))
  const model = builtinModelName(fmu)
  const mode = useStore(fmuView, (x) => x.modes.get(fmu.id))
  const note = useStore(fmuView, (x) => x.notes.get(fmu.id))
  return (
    <section aria-label={`FMU ${fmu.modelName}`} className='border-b border-neutral-200 p-2 dark:border-neutral-800'>
      <div className='flex items-center gap-2'>
        <h3 className='font-caption text-sm font-medium'>
          {fmu.modelName} <span className='text-neutral-500'>({fmu.fileName})</span>
        </h3>
        <span className='font-caption text-[10px] text-neutral-500'>
          FMI {fmu.fmiVersion}, {fmu.interfaces.join(' and ')}
          {fmu.platforms.length > 0 ? `, binaries for ${fmu.platforms.join(', ')}` : ''}
          {fmu.hasSources ? ', with sources' : ''}
        </span>
        <button
          type='button'
          className={`${button} ml-auto`}
          onClick={() => schematicStore.getState().apply((s) => removeFmu(s, fmu.id))}
        >
          {tr('fmu.remove')}
        </button>
      </div>
      <p className='font-caption text-[10px] text-neutral-500'>
        {mode === 'native'
          ? 'IOloom runs the binary of this FMU in its own helper process.'
          : mode === 'builtin'
            ? `IOloom runs this FMU with the built-in model of the Reference FMU ${model ?? ''}.${note ? ` ${note}` : ''}`
            : 'In a debug session, IOloom runs the binary of this FMU for this computer in its own helper process.' +
              (model ? ` With no such binary, it runs the built-in model of the Reference FMU ${model}.` : '')}
        {time !== undefined ? ` Time ${valueText(time)} s.` : ''}
        {problem ? ` ${problem}` : ''}
      </p>
      <table className='mt-1 w-full border-collapse'>
        <thead>
          <tr>
            {(['variable', 'causality', 'type', 'start', 'unit', 'description', 'signal', 'value'] as const).map(
              (h) => (
                <th key={h} className={`${cell} font-medium text-neutral-500`}>
                  {tr(`fmu.column.${h}`)}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {fmu.variables.map((v) => (
            <VariableRow key={v.name} fmu={fmu} v={v} schematic={schematic} />
          ))}
        </tbody>
      </table>
    </section>
  )
}

export function FmuPage({ onImport }: { onImport: () => void }): ReactElement {
  const { t: tr } = useTranslation('ioloom')
  const schematic = useStore(schematicStore, (x) => x.history.present)
  const view = useStore(fmuView)
  const fmus = schematic.fmus ?? []
  return (
    <div className='flex min-h-0 flex-1 flex-col text-neutral-1000 dark:text-neutral-50'>
      <div
        role='toolbar'
        aria-label='FMU tools'
        className='flex items-center gap-1 border-b border-neutral-200 px-2 py-1 dark:border-neutral-800'
      >
        <button type='button' className={button} onClick={onImport}>
          {tr('fmu.import')}
        </button>
        <button type='button' className={button} onClick={resetFmus}>
          {tr('fmu.restart')}
        </button>
        <span role='status' aria-label='FMU state' className='ml-auto font-caption text-[10px] text-neutral-500'>
          {view.running ? tr('fmu.running') : tr('fmu.idle')}
          {view.message ? ` ${view.message}` : ''}
        </span>
      </div>
      <div className='min-h-0 flex-1 overflow-auto'>
        {fmus.map((f) => (
          <FmuCard key={f.id} fmu={f} schematic={schematic} />
        ))}
        {fmus.length === 0 && <p className='p-4 font-caption text-xs text-neutral-500'>{tr('fmu.none')}</p>}
      </div>
    </div>
  )
}

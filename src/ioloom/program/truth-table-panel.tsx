// The truth table window of a ladder diagram or an FBD network (roadmap P14). It shows the table of
// the program, and the student can type the table of the exercise next to it. The window marks each
// row where the program does not agree with the typed table.
// The window gets the networks and the variable types from a seam, so it has no dependency on the
// upstream editor.
import { type ReactElement, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { buildLogic, differingRows, type LogicNetwork, type LogicRefusal, truthTable } from './truth-table'

export interface TruthTablePanelProps {
  pouName: string
  /** The rungs of the ladder diagram, or the one network of an FBD. */
  networks: LogicNetwork[]
  language: 'ld' | 'fbd'
  /** The type of each variable, with the name in lower case. */
  types: ReadonlyMap<string, string>
  onClose: () => void
}

/** A cell of the typed table: empty, 0, or 1. */
type Cell = boolean | null

const nextCell = (cell: Cell): Cell => (cell === null ? false : cell === false ? true : null)
const bit = (value: boolean) => (value ? '1' : '0')

const button =
  'rounded border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'

export function TruthTablePanel({ pouName, networks, language, types, onClose }: TruthTablePanelProps): ReactElement {
  const { t } = useTranslation('ioloom')
  // -1 is the whole diagram. A rung number is its index.
  const [scope, setScope] = useState(-1)
  const [typed, setTyped] = useState<Record<string, Cell[][]>>({})
  const [checked, setChecked] = useState(false)

  const selected = useMemo(() => (scope < 0 ? networks : networks.slice(scope, scope + 1)), [networks, scope])
  const result = useMemo(() => buildLogic(selected, types), [selected, types])
  const table = useMemo(() => (result.ok ? truthTable(result.logic) : null), [result])

  // The typed table belongs to the inputs and outputs, so a change of the program keeps it when it can.
  const key = table ? `${scope}|${table.inputs.join(',')}|${table.outputs.join(',')}` : ''
  const cells: Cell[][] = typed[key] ?? []
  const cell = (row: number, output: number): Cell => cells[row]?.[output] ?? null
  const setCell = (row: number, output: number) => {
    if (!table) return
    const copy = table.rows.map((_, r) => table.outputs.map((__, o) => cell(r, o)))
    copy[row][output] = nextCell(copy[row][output])
    setTyped({ ...typed, [key]: copy })
    setChecked(false)
  }
  // "0, 3, 5, 6" for an output sets those rows to 1 and the other rows to 0, as a seminar gives a table.
  const setOnRows = (output: number, text: string) => {
    if (!table) return
    const rows = new Set(
      text
        .split(/[\s,;]+/)
        .filter((part) => part !== '')
        .map(Number)
        .filter((n) => Number.isInteger(n)),
    )
    const copy = table.rows.map((_, r) => table.outputs.map((__, o) => (o === output ? rows.has(r) : cell(r, o))))
    setTyped({ ...typed, [key]: copy })
    setChecked(false)
  }
  const clearTyped = () => {
    setTyped({ ...typed, [key]: [] })
    setChecked(false)
  }

  const differing = table && checked ? differingRows(table, cells) : []
  const typedCount = cells.flat().filter((c) => c !== null).length

  const refusalText = (refusal: LogicRefusal) => t(`truthTable.refusal.${refusal.code}`, { subject: refusal.subject })

  return (
    <div
      className='fixed inset-0 z-50 flex items-center justify-center bg-black/30'
      role='dialog'
      aria-modal='true'
      aria-label={t('truthTable.title')}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className='flex max-h-[85vh] w-[min(56rem,95vw)] flex-col gap-2 rounded-md bg-white p-3 text-neutral-900 shadow-xl dark:bg-neutral-900 dark:text-neutral-100'>
        <div className='flex items-center gap-2'>
          <h2 className='font-caption text-sm font-medium'>
            {t('truthTable.title')}: {pouName}
          </h2>
          {language === 'ld' && networks.length > 1 && (
            <select
              aria-label={t('truthTable.scope')}
              className='rounded border border-neutral-300 bg-transparent px-1 text-xs dark:border-neutral-700'
              value={scope}
              onChange={(event) => {
                setScope(Number(event.target.value))
                setChecked(false)
              }}
            >
              <option value={-1}>{t('truthTable.allRungs')}</option>
              {networks.map((_, index) => (
                <option key={index} value={index}>
                  {t('truthTable.rung', { number: index + 1 })}
                </option>
              ))}
            </select>
          )}
          <button type='button' className={`${button} ml-auto`} onClick={onClose}>
            {t('truthTable.close')}
          </button>
        </div>

        {!result.ok && (
          <p role='status' className='text-xs text-red-600 dark:text-red-400'>
            {refusalText(result.refusal)}
          </p>
        )}

        {table && (
          <>
            <p className='text-xs text-neutral-500'>{t('truthTable.help')}</p>
            <div className='flex flex-wrap items-center gap-2'>
              <button type='button' className={button} disabled={typedCount === 0} onClick={() => setChecked(true)}>
                {t('truthTable.check')}
              </button>
              <button type='button' className={button} onClick={clearTyped}>
                {t('truthTable.clear')}
              </button>
              {checked && (
                <span
                  role='status'
                  data-truth-table-result
                  className={`text-xs ${differing.length === 0 ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}
                >
                  {differing.length === 0
                    ? t('truthTable.agrees')
                    : t('truthTable.differs', { rows: differing.join(', ') })}
                </span>
              )}
            </div>
            <div className='flex flex-wrap gap-3'>
              {table.outputs.map((name, output) => (
                <label key={name} className='flex items-center gap-1 text-xs'>
                  {t('truthTable.onRows', { name })}
                  <input
                    className='w-32 rounded border border-neutral-300 bg-transparent px-1 font-mono dark:border-neutral-700'
                    placeholder='0, 3, 5, 6'
                    onChange={(event) => setOnRows(output, event.target.value)}
                  />
                </label>
              ))}
            </div>
            <div className='overflow-auto'>
              <table className='border-collapse font-mono text-xs' data-truth-table>
                <thead>
                  <tr>
                    <th className='border border-neutral-300 px-2 dark:border-neutral-700'>{t('truthTable.row')}</th>
                    {[...table.inputs].reverse().map((name) => (
                      <th key={name} className='border border-neutral-300 px-2 dark:border-neutral-700'>
                        {name}
                      </th>
                    ))}
                    {table.outputs.map((name) => (
                      <th
                        key={name}
                        className='border border-neutral-300 bg-neutral-100 px-2 dark:border-neutral-700 dark:bg-neutral-800'
                      >
                        {name}
                      </th>
                    ))}
                    {table.outputs.map((name) => (
                      <th
                        key={`typed-${name}`}
                        className='border border-neutral-300 px-2 text-brand dark:border-neutral-700'
                        title={t('truthTable.typedHelp')}
                      >
                        {t('truthTable.expected', { name })}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row, index) => {
                    const wrong = differing.includes(index)
                    return (
                      <tr
                        key={index}
                        data-row={index}
                        data-differs={wrong ? 'true' : undefined}
                        className={wrong ? 'bg-red-100 dark:bg-red-950' : undefined}
                      >
                        <td className='border border-neutral-300 px-2 text-right dark:border-neutral-700'>{index}</td>
                        {[...row.inputs].reverse().map((value, i) => (
                          <td key={i} className='border border-neutral-300 px-2 text-center dark:border-neutral-700'>
                            {bit(value)}
                          </td>
                        ))}
                        {row.outputs.map((value, i) => (
                          <td
                            key={i}
                            className='border border-neutral-300 bg-neutral-50 px-2 text-center font-semibold dark:border-neutral-700 dark:bg-neutral-850'
                          >
                            {bit(value)}
                          </td>
                        ))}
                        {row.outputs.map((_, output) => {
                          const value = cell(index, output)
                          return (
                            <td
                              key={`typed-${output}`}
                              className='border border-neutral-300 p-0 dark:border-neutral-700'
                            >
                              <button
                                type='button'
                                aria-label={t('truthTable.cellLabel', { name: table.outputs[output], row: index })}
                                className='h-full w-full px-2 text-center hover:bg-neutral-100 dark:hover:bg-neutral-800'
                                onClick={() => setCell(index, output)}
                              >
                                {value === null ? ' ' : bit(value)}
                              </button>
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

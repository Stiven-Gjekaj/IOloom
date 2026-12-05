// The signal table: the shared tags between the schematic and the program. Each row links a
// signal to a channel of a PLC I/O card, to a device in the field, and to a global variable.
import { type ReactElement, useEffect, useMemo, useState } from 'react'
import { useStore } from 'zustand'

import { readXlsx, writeXlsx } from '../export/xlsx'
import { boardCheck, boardTerminalOf, setBoard } from '../hardware/board-link'
import { boardView } from '../hardware/board-view'
import type { BoardMap } from '../hardware/boards'
import { type Finding, signalFindings } from '../model/checks'
import { applyIoList, fromCsv, ioListRows, toCsv } from '../model/io-list'
import type { Schematic, Signal, SignalDirection, SignalType } from '../model/schematic'
import {
  addSignal,
  cardChannels,
  deleteSignals,
  freeSignalName,
  linkChannel,
  linkFieldDevice,
  signalNameProblem,
  updateSignal,
} from '../model/signals'
import { globalNamed, labelOfUse, type Program, usesOfGlobal } from '../program/program'
import { cardsForSignals, globalsForSignals, signalAddress, signalsFromCards } from './create'
import type { SchematicHost } from './host'
import { liveView } from './live'
import { LiveForce } from './live-force'
import { programView } from './program-view'
import { schematicStore } from './store'
import { signalDeviceId } from './xref'

const button =
  'rounded px-2 py-1 font-caption text-xs font-medium text-neutral-1000 hover:bg-neutral-100 disabled:opacity-40 dark:text-neutral-50 dark:hover:bg-neutral-850'
const cellInput =
  'h-6 w-full rounded border border-transparent bg-transparent px-1 font-caption text-xs text-neutral-1000 hover:border-neutral-300 focus:border-brand focus:outline-none disabled:opacity-50 dark:text-neutral-50 dark:hover:border-neutral-700'
const th = 'px-1 py-1 text-left font-caption text-[10px] font-medium uppercase text-neutral-500'

/** A text cell that writes its value on Enter or when it loses the focus. Escape restores the value. */
function TextCell({
  label,
  value,
  disabled,
  placeholder,
  onCommit,
}: {
  label: string
  value: string
  disabled?: boolean
  placeholder?: string
  onCommit: (v: string) => void
}): ReactElement {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const commit = () => {
    if (text !== value) onCommit(text)
  }
  return (
    <input
      aria-label={label}
      className={cellInput}
      value={text}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setText(value)
        e.stopPropagation()
      }}
    />
  )
}

// Applies an edit as one undo step, and shows the message of an edit that fails.
const edit = (f: (s: Schematic) => Schematic): void => {
  try {
    schematicStore.getState().apply(f)
  } catch (e) {
    schematicStore.getState().setMessage(e instanceof Error ? e.message : String(e))
  }
}

interface RowProps {
  signal: Signal
  schematic: Schematic
  program: Program | null
  host: SchematicHost
  findings: Finding[]
  /** The board that the cards link to, if there is one. */
  board?: BoardMap
  selected: boolean
  onSelect: () => void
}

function SignalRow({
  signal: g,
  schematic,
  program,
  host,
  findings,
  board,
  selected,
  onSelect,
}: RowProps): ReactElement {
  const global = program ? globalNamed(program, g.name) : undefined
  const uses = program && global ? usesOfGlobal(program, g.name) : []
  const online = useStore(liveView, (v) => v.online)
  const channels = cardChannels(schematic)
  const channelKey = g.channel ? `${g.channel.deviceId}|${g.channel.terminal}` : ''
  const typeMismatch = global && global.type.value.toUpperCase() !== g.dataType
  const rename = (name: string) => {
    const problem = signalNameProblem(schematic, name, g.id)
    const other = program && globalNamed(program, name)
    if (problem) schematicStore.getState().setMessage(problem)
    else if (other && global && other !== global)
      schematicStore.getState().setMessage(`The program has a global variable "${other.name}".`)
    else edit((s) => updateSignal(s, g.id, { name }))
  }
  return (
    <tr
      aria-selected={selected}
      onClick={onSelect}
      className={`border-b border-neutral-100 align-top dark:border-neutral-850 ${selected ? 'bg-neutral-100 dark:bg-neutral-850' : ''}`}
    >
      <td className='w-36 px-1'>
        <TextCell label={`Name of ${g.name}`} value={g.name} onCommit={rename} />
      </td>
      <td className='px-1'>
        <select
          aria-label={`Type of ${g.name}`}
          className={cellInput}
          value={g.dataType}
          onChange={(e) => edit((s) => updateSignal(s, g.id, { dataType: e.target.value as SignalType }))}
        >
          <option>BOOL</option>
          <option>INT</option>
          <option>REAL</option>
        </select>
      </td>
      <td className='px-1'>
        <select
          aria-label={`Direction of ${g.name}`}
          className={cellInput}
          value={g.direction}
          onChange={(e) => edit((s) => updateSignal(s, g.id, { direction: e.target.value as SignalDirection }))}
        >
          <option value='I'>I</option>
          <option value='Q'>Q</option>
        </select>
      </td>
      <td className='w-24 px-1'>
        <TextCell
          label={`Address of ${g.name}`}
          value={signalAddress(schematic, program, g)}
          disabled={!global || !host.program}
          onCommit={(location) => {
            const m = host.program?.setGlobal(g.name, { location: location.trim() })
            if (m) schematicStore.getState().setMessage(m)
          }}
        />
      </td>
      <td className='px-1'>
        <select
          aria-label={`Channel of ${g.name}`}
          className={cellInput}
          value={channelKey}
          onChange={(e) => {
            const [deviceId, terminal] = e.target.value.split('|')
            edit((s) => linkChannel(s, g.id, e.target.value ? { deviceId, terminal } : null))
          }}
        >
          <option value=''>None</option>
          {channels.map((c) => (
            <option key={`${c.deviceId}|${c.terminal}`} value={`${c.deviceId}|${c.terminal}`}>
              {c.designation} {c.terminal}
            </option>
          ))}
        </select>
      </td>
      {board && (
        <td className='px-1 font-caption text-xs' aria-label={`Terminal of ${g.name}`}>
          {(g.channel && boardTerminalOf(schematic, board, g.channel.deviceId, g.channel.terminal)?.terminal) ?? '-'}
        </td>
      )}
      <td className='px-1'>
        <select
          aria-label={`Field device of ${g.name}`}
          className={cellInput}
          value={g.fieldDevice?.deviceId ?? ''}
          onChange={(e) => edit((s) => linkFieldDevice(s, g.id, e.target.value || null))}
        >
          <option value=''>None</option>
          {[...schematic.devices]
            .sort((a, b) => a.designation.localeCompare(b.designation, undefined, { numeric: true }))
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.designation}
                {d.description ? ` ${d.description}` : ''}
              </option>
            ))}
        </select>
      </td>
      <td className='px-1'>
        <button
          type='button'
          className={button}
          disabled={!signalDeviceId(g)}
          title='Show the device on its sheet'
          aria-label={`Show the device of ${g.name}`}
          onClick={() => {
            const d = signalDeviceId(g)
            if (d) schematicStore.getState().showDevice(d)
          }}
        >
          Show
        </button>
      </td>
      <td className='px-1'>
        <TextCell
          label={`Comment of ${g.name}`}
          value={g.comment}
          onCommit={(comment) => edit((s) => updateSignal(s, g.id, { comment }))}
        />
      </td>
      <td className='px-1 font-caption text-xs'>
        {global ? (
          <span className={typeMismatch ? 'text-red-500' : 'text-neutral-500'}>
            {typeMismatch ? `${global.type.value.toUpperCase()} in the program` : 'Global'}
          </span>
        ) : (
          <button
            type='button'
            className={button}
            disabled={!host.program || !program}
            onClick={() => {
              const m = program && host.program?.addGlobals(globalsForSignals({ ...schematic, signals: [g] }, program))
              if (m) schematicStore.getState().setMessage(m)
            }}
          >
            Create variable
          </button>
        )}
      </td>
      <td className='px-1 font-caption text-xs'>
        <div className='flex flex-wrap gap-1'>
          {uses.length === 0 && global ? <span className='text-neutral-500'>Not used</span> : null}
          {uses.map((u, i) => (
            <button
              key={i}
              type='button'
              className={`${button} underline`}
              onClick={() => host.program?.openUse(u)}
              title='Open in the program'
            >
              {labelOfUse(u)}
            </button>
          ))}
        </div>
        {findings.map((f, i) => (
          <p key={i} role='note' className='text-[10px] text-red-500'>
            {f.message}
          </p>
        ))}
      </td>
      {online && (
        <td className='px-1'>
          <LiveForce signal={g} host={host.live} />
        </td>
      )}
    </tr>
  )
}

/** The signal table, with its tool bar and the checks. */
export function SignalTable({ host, projectName }: { host: SchematicHost; projectName: string }): ReactElement {
  const s = useStore(schematicStore)
  const program = useStore(programView, (v) => v.program)
  const schematic = s.history.present
  const sheet = schematic.sheets[s.sheetIndex]
  const [selected, setSelected] = useState<string | null>(null)
  const online = useStore(liveView, (v) => v.online)
  const boards = useStore(boardView, (v) => v.boards)
  const board = schematic.board ? boards.find((b) => b.id === schematic.board) : undefined
  const findings = useMemo(
    () => [
      ...signalFindings(schematic, program),
      ...(board ? boardCheck(schematic, board, (g) => signalAddress(schematic, program, g)) : []),
    ],
    [schematic, program, board],
  )
  const loose = findings.filter((f) => !f.signalId)
  const missing = program ? globalsForSignals(schematic, program) : []

  const message = (m: string | null) => schematicStore.getState().setMessage(m)
  const rows = () => ioListRows(schematic, (g) => signalAddress(schematic, program, g))
  const exportList = async (kind: 'csv' | 'xlsx') => {
    try {
      const data = kind === 'csv' ? new TextEncoder().encode(toCsv(rows())) : await writeXlsx(rows(), 'I/O list')
      const path = await host.saveExport(`${projectName || 'project'}-io-list.${kind}`, kind, data)
      if (path) message(`Exported the I/O list to ${path}.`)
    } catch (e) {
      message(`The export failed. ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const importList = async () => {
    try {
      const file = await host.openImport(['csv', 'xlsx'])
      if (!file) return
      const table = /\.xlsx$/i.test(file.name)
        ? await readXlsx(file.data)
        : fromCsv(new TextDecoder().decode(file.data))
      const r = applyIoList(schematicStore.getState().history.present, table)
      schematicStore.getState().apply(() => r.schematic)
      // The addresses go into the program after the renames, so they find the new names.
      const now = programView.getState().program
      let addresses = 0
      for (const { name, address } of r.addresses) {
        const global = now && globalNamed(now, name)
        if (!global || address === '' || global.location === address) continue
        const m = host.program?.setGlobal(name, { location: address })
        if (m) r.problems.push(`${name}: ${m}`)
        else addresses++
      }
      const changed = r.schematic === schematic ? 'No change.' : 'The signals changed.'
      message(
        `Imported ${file.name}. ${changed}${addresses ? ` ${addresses} addresses changed.` : ''}` +
          (r.problems.length ? ` ${r.problems.length} problems: ${r.problems.join(' ')}` : ''),
      )
    } catch (e) {
      message(`The import failed. ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  return (
    <div className='flex min-h-0 flex-1 flex-col overflow-hidden text-neutral-1000 dark:text-neutral-50'>
      <div
        role='toolbar'
        aria-label='Signal tools'
        className='flex flex-wrap items-center gap-1 border-b border-neutral-200 px-2 py-1 dark:border-neutral-800'
      >
        <button
          type='button'
          className={button}
          onClick={() =>
            edit((x) => {
              const r = addSignal(x, {
                name: freeSignalName(x, 'Signal'),
                dataType: 'BOOL',
                direction: 'I',
                comment: '',
              })
              setSelected(r.signalId)
              return r.schematic
            })
          }
        >
          Add signal
        </button>
        <button
          type='button'
          className={button}
          disabled={!selected}
          onClick={() => {
            if (selected) edit((x) => deleteSignals(x, [selected]))
            setSelected(null)
          }}
        >
          Delete signal
        </button>
        <span className='mx-1 h-4 w-px bg-neutral-300 dark:bg-neutral-700' />
        <button
          type='button'
          className={button}
          title='Add a signal for each channel of a card that has no signal'
          onClick={() => edit(signalsFromCards)}
        >
          Signals from cards
        </button>
        <button
          type='button'
          className={button}
          disabled={!sheet || !schematic.signals.some((g) => !g.channel)}
          title='Place PLC I/O cards for the signals with no channel'
          onClick={() => {
            if (!sheet) return
            edit((x) => cardsForSignals(x, sheet.id, { x: 200, y: 120 }).schematic)
            message('The cards are on the sheet that is open.')
          }}
        >
          Cards for signals
        </button>
        <button
          type='button'
          className={button}
          disabled={!host.program || missing.length === 0}
          title='Add a global variable for each signal that has none'
          onClick={() => {
            const m = host.program?.addGlobals(missing)
            message(m ?? `Added ${missing.length} global variables.`)
          }}
        >
          Create variables ({missing.length})
        </button>
        <span className='mx-1 h-4 w-px bg-neutral-300 dark:bg-neutral-700' />
        <select
          aria-label='Board'
          title='The real board that the PLC I/O cards link to'
          className={`${cellInput} w-auto`}
          value={schematic.board ?? ''}
          onChange={(e) => edit((x) => setBoard(x, e.target.value || null))}
        >
          <option value=''>No board</option>
          {boards.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
          {schematic.board && !board && <option value={schematic.board}>{schematic.board} (not known)</option>}
        </select>
        <span className='mx-1 h-4 w-px bg-neutral-300 dark:bg-neutral-700' />
        <button type='button' className={button} onClick={() => void exportList('csv')}>
          Export CSV
        </button>
        <button type='button' className={button} onClick={() => void exportList('xlsx')}>
          Export XLSX
        </button>
        <button type='button' className={button} onClick={() => void importList()}>
          Import I/O list
        </button>
        <span className='ml-auto font-caption text-[10px] text-neutral-500'>
          {schematic.signals.length} signals · {findings.length} findings
        </span>
      </div>
      <div className='min-h-0 flex-1 overflow-auto'>
        <table aria-label='Signals' className='w-full border-collapse'>
          <thead className='sticky top-0 bg-white dark:bg-neutral-950'>
            <tr className='border-b border-neutral-200 dark:border-neutral-800'>
              {[
                'Name',
                'Type',
                'Dir',
                'Address',
                'Channel',
                ...(board ? ['Terminal'] : []),
                'Field device',
                '',
                'Comment',
                'Variable',
                'Used in',
                ...(online ? ['Live'] : []),
              ].map((h, i) => (
                <th key={i} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {schematic.signals.map((g) => (
              <SignalRow
                key={g.id}
                signal={g}
                schematic={schematic}
                program={program}
                host={host}
                findings={findings.filter((f) => f.signalId === g.id)}
                board={board}
                selected={selected === g.id}
                onSelect={() => setSelected(g.id)}
              />
            ))}
          </tbody>
        </table>
        {schematic.signals.length === 0 && (
          <p className='p-4 font-caption text-xs text-neutral-500'>
            No signals. Add a signal, or place a PLC I/O card from the library and use Signals from cards.
          </p>
        )}
        {loose.length > 0 && (
          <div className='border-t border-neutral-200 p-2 dark:border-neutral-800'>
            <p className='font-caption text-xs font-medium'>Wires with no signal</p>
            {loose.map((f, i) => (
              <button
                key={i}
                type='button'
                className={`${button} block text-left text-red-500`}
                onClick={() => f.deviceId && schematicStore.getState().showDevice(f.deviceId)}
              >
                {f.message}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

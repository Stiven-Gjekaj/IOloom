// The schematic editor: the tool bar, the sheet tabs, the drawing area, and the properties of the
// selection. It uses only React and the store. The seam gives it the host.
import { type KeyboardEvent, type ReactElement, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'

import { schematicToAml } from '../exchange/aml-export'
import { amlToSchematic } from '../exchange/aml-import'
import { sheetToDxf } from '../exchange/dxf'
import { addDrawingSheet, readDxf } from '../exchange/dxf-import'
import { readFmu } from '../exchange/fmu-import'
import { appendSchematic, isEmptySchematic } from '../exchange/merge'
import { qetToSchematic } from '../exchange/qet-import'
import { schematicToQet } from '../exchange/qet-project'
import { schematicPdf } from '../export/pdf'
import { svgToPng } from '../export/png'
import { reportPdf } from '../export/report-pdf'
import { writeXlsx } from '../export/xlsx'
import { nameIn } from '../library/library-index'
import { addFmu } from '../model/fmu'
import { toCsv } from '../model/io-list'
import { findDevices, type Found } from '../model/ops'
import { type Fault, faultKey } from '../model/plant'
import { signalsOfDevice } from '../model/signals'
import { labelOfUse, usesOfGlobal } from '../program/program'
import { buildReport, REPORT_TITLES, type ReportKind, reportTable } from '../reports/reports'
import { SchematicCanvas, type View } from './canvas'
import { contentBox } from './content-box'
import { signalAddress } from './create'
import { FmuPage } from './fmu-page'
import { boundsOf, fitView, GRID, SHEET, symbolOf } from './geometry'
import type { ExportKind, SchematicHost } from './host'
import { LiveForce } from './live-force'
import { PlantPage } from './plant-page'
import { addFault, plantView, removeFault } from './plant-run'
import { programView } from './program-view'
import { renderSheetSvg } from './render-sheet'
import { TITLE_FIELDS } from './sheet-ops'
import { SignalTable } from './signal-table'
import { schematicStore } from './store'

const button =
  'rounded px-2 py-1 font-caption text-xs font-medium text-neutral-1000 hover:bg-neutral-100 disabled:opacity-40 dark:text-neutral-50 dark:hover:bg-neutral-850'
const active = 'bg-brand text-white hover:bg-brand dark:hover:bg-brand'
const input =
  'h-7 rounded border border-neutral-300 bg-white px-2 font-caption text-xs text-neutral-1000 focus:outline-none dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-50'

function Field({
  label,
  value,
  onCommit,
}: {
  label: string
  value: string
  onCommit: (v: string) => void
}): ReactElement {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <label className='flex flex-col gap-0.5 font-caption text-[10px] text-neutral-500'>
      {label}
      <input
        aria-label={label}
        className={input}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => onCommit(text)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onCommit(text)
          if (e.key === 'Escape') setText(value)
          e.stopPropagation()
        }}
      />
    </label>
  )
}

/** The signals of a device, and the places in the program that use each one. */
/** A button that puts a fault into the plant, or takes it out. */
function FaultButton({ fault, on, off }: { fault: Fault; on: string; off: string }): ReactElement {
  const active = useStore(plantView, (v) => v.faults.some((f) => faultKey(f) === faultKey(fault)))
  return (
    <button
      type='button'
      className={`${button} self-start ${active ? 'text-red-500' : ''}`}
      onClick={() => (active ? removeFault(fault) : addFault(fault))}
    >
      {active ? off : on}
    </button>
  )
}

/** The buttons that make an input signal stick at TRUE or FALSE, or free it. */
function StuckButtons({ signalId, name }: { signalId: string; name: string }): ReactElement {
  const { t } = useTranslation('ioloom')
  const stuck = useStore(plantView, (v) => v.faults.find((f) => f.kind === 'stuck' && f.signalId === signalId))
  return (
    <div className='flex flex-wrap items-center gap-1' aria-label={`Stuck sensor of ${name}`}>
      {stuck?.kind === 'stuck' && <span className='text-red-500'>stuck at {stuck.value ? 'TRUE' : 'FALSE'}</span>}
      <button type='button' className={button} onClick={() => addFault({ kind: 'stuck', signalId, value: true })}>
        {t('schematic.stuckTrue')}
      </button>
      <button type='button' className={button} onClick={() => addFault({ kind: 'stuck', signalId, value: false })}>
        {t('schematic.stuckFalse')}
      </button>
      {stuck && (
        <button type='button' className={button} onClick={() => removeFault(stuck)}>
          {t('schematic.notStuck')}
        </button>
      )}
    </div>
  )
}

/**
 * The faults of an analog input signal: a stuck value, and, for the signal of a transmitter, a value
 * above or below its range.
 */
function AnalogFaults({
  signalId,
  name,
  transmitter,
}: {
  signalId: string
  name: string
  transmitter: boolean
}): ReactElement {
  const { t } = useTranslation('ioloom')
  const fault = useStore(plantView, (v) =>
    v.faults.find((f) => (f.kind === 'stuck' || f.kind === 'range') && f.signalId === signalId),
  )
  const [text, setText] = useState('0')
  const value = Number(text)
  const valid = text.trim() !== '' && Number.isFinite(value)
  let state = ''
  if (fault?.kind === 'stuck') state = t('schematic.stuckAt', { value: String(fault.value) })
  if (fault?.kind === 'range') state = fault.high ? t('schematic.aboveItsRange') : t('schematic.belowItsRange')
  return (
    <div className='flex flex-wrap items-center gap-1' aria-label={t('schematic.analogFaultOf', { name })}>
      {state && <span className='text-red-500'>{state}</span>}
      <input
        aria-label={t('schematic.stuckValueOf', { name })}
        className='h-5 w-16 rounded border border-neutral-300 bg-transparent px-1 dark:border-neutral-700'
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
      />
      <button
        type='button'
        className={button}
        disabled={!valid}
        onClick={() => addFault({ kind: 'stuck', signalId, value })}
      >
        {t('schematic.stuckAtValue')}
      </button>
      {transmitter && (
        <>
          <button type='button' className={button} onClick={() => addFault({ kind: 'range', signalId, high: true })}>
            {t('schematic.aboveRange')}
          </button>
          <button type='button' className={button} onClick={() => addFault({ kind: 'range', signalId, high: false })}>
            {t('schematic.belowRange')}
          </button>
        </>
      )}
      {fault && (
        <button type='button' className={button} onClick={() => removeFault(fault)}>
          {t('schematic.noFault')}
        </button>
      )}
    </div>
  )
}

function DeviceSignals({ deviceId, host }: { deviceId: string; host: SchematicHost }): ReactElement | null {
  const { t } = useTranslation('ioloom')
  const schematic = useStore(schematicStore, (x) => x.history.present)
  const program = useStore(programView, (v) => v.program)
  const signals = signalsOfDevice(schematic, deviceId)
  if (signals.length === 0) return null
  return (
    <div aria-label='Signals of the device' className='flex flex-col gap-1'>
      <p className='font-caption text-xs font-medium'>Signals</p>
      {signals.map((g) => {
        const uses = program ? usesOfGlobal(program, g.name) : []
        return (
          <div key={g.id} className='font-caption text-[10px]'>
            <span className='font-medium'>{g.name}</span>
            {g.channel ? ` · ${g.channel.terminal}` : ''}
            {uses.length === 0 ? <span className='text-neutral-500'> · not used in the program</span> : null}
            <LiveForce signal={g} host={host.live} />
            {g.direction === 'I' && g.dataType === 'BOOL' && <StuckButtons signalId={g.id} name={g.name} />}
            {g.direction === 'I' && g.dataType !== 'BOOL' && (
              <AnalogFaults
                signalId={g.id}
                name={g.name}
                transmitter={schematic.tanks.some((t) => t.transmitter?.deviceId === g.fieldDevice?.deviceId)}
              />
            )}
            <div className='flex flex-wrap gap-1'>
              {uses.map((u, i) => (
                <button
                  key={i}
                  type='button'
                  className={`${button} underline`}
                  onClick={() => host.program?.openUse(u)}
                  title={t('schematic.openInProgram')}
                >
                  {labelOfUse(u)}
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Properties({ host }: { host: SchematicHost }): ReactElement {
  const { t, i18n } = useTranslation('ioloom')
  const s = useStore(schematicStore)
  const schematic = s.history.present
  const sheet = schematic.sheets[s.sheetIndex]
  if (!sheet) return <div />
  let body: ReactNode
  if (s.selection.placements.length === 1 && s.selection.wires.length === 0) {
    const p = sheet.placements.find((x) => x.id === s.selection.placements[0])
    const device = schematic.devices.find((d) => d.id === p?.deviceId)
    const symbol = p ? schematic.symbols[p.symbolId] : undefined
    const others = p
      ? schematic.sheets.flatMap((sh) => sh.placements).filter((x) => x.deviceId === p.deviceId).length - 1
      : 0
    body = p && device && (
      <>
        <p className='font-caption text-xs font-medium'>Device</p>
        <Field
          label={t('schematic.designation')}
          value={device.designation}
          onCommit={(v) => s.setDesignation(p.id, v)}
        />
        <Field
          label={t('schematic.description')}
          value={device.description}
          onCommit={(v) => s.setDescription(device.id, v)}
        />
        <p className='font-caption text-[10px] text-neutral-500'>
          {symbol ? nameIn(symbolOf(symbol).names, i18n.language || 'en') : ''}
          {others > 0 ? ` · ${t('schematic.moreSymbols', { count: others })}` : ''}
        </p>
        <p className='font-caption text-[10px] text-neutral-500'>{t('schematic.joinHelp')}</p>
        <FaultButton
          fault={{ kind: 'tripped', deviceId: device.id }}
          on={t('schematic.trip')}
          off={t('schematic.resetTrip')}
        />
        <DeviceSignals deviceId={device.id} host={host} />
      </>
    )
  } else if (s.selection.wires.length === 1 && s.selection.placements.length === 0) {
    const w = sheet.wires.find((x) => x.id === s.selection.wires[0])
    body = w && (
      <>
        <p className='font-caption text-xs font-medium'>Wire</p>
        <Field
          label={t('schematic.wireNumber')}
          value={w.wireNumber ?? ''}
          onCommit={(v) => s.setWireNumber(w.id, v)}
        />
        <p className='font-caption text-[10px] text-neutral-500'>Empty: an automatic number for the net.</p>
        <FaultButton
          fault={{ kind: 'broken-wire', wireId: w.id }}
          on={t('schematic.breakWire')}
          off={t('schematic.repairWire')}
        />
      </>
    )
  } else if (s.selection.placements.length + s.selection.wires.length > 1) {
    body = (
      <p className='font-caption text-xs'>
        {t('schematic.selected', { symbols: s.selection.placements.length, wires: s.selection.wires.length })}
      </p>
    )
  } else {
    body = (
      <>
        <p className='font-caption text-xs font-medium'>Title block</p>
        {TITLE_FIELDS.filter(([k]) => k !== 'sheet').map(([key, label]) => (
          <Field
            key={key}
            label={label}
            value={sheet.titleBlock[key as Exclude<typeof key, 'sheet'>]}
            onCommit={(v) => s.setTitleBlock({ [key]: v })}
          />
        ))}
      </>
    )
  }
  return (
    <aside
      aria-label={t('schematic.properties')}
      className='flex w-56 flex-shrink-0 flex-col gap-2 overflow-auto border-l border-neutral-200 p-2 text-neutral-1000 dark:border-neutral-800 dark:text-neutral-50'
    >
      {body}
    </aside>
  )
}

export interface SchematicEditorProps {
  host: SchematicHost
  /** The name of the project, for the names of the exported files. */
  projectName: string
}

export function SchematicEditor({ host, projectName }: SchematicEditorProps): ReactElement {
  const { t } = useTranslation('ioloom')
  const s = useStore(schematicStore)
  const faults = useStore(plantView, (v) => v.faults)
  const schematic = s.history.present
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 })
  const size = useRef({ width: 0, height: 0 })
  const fitted = useRef(false)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<{ list: Found[]; index: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [reportKind, setReportKind] = useState<ReportKind>('parts')
  const root = useRef<HTMLDivElement>(null)
  const findInput = useRef<HTMLInputElement>(null)

  useEffect(() => schematicStore.getState().ensureSheet(), [])

  const fit = useCallback(() => {
    if (size.current.width === 0) return
    setView(fitView(contentBox(), size.current))
  }, [])
  const fitPage = useCallback(() => {
    if (size.current.width === 0) return
    setView(fitView({ x: 0, y: 0, width: SHEET.width, height: SHEET.height }, size.current))
  }, [])
  const onSize = useCallback(
    (next: { width: number; height: number }) => {
      size.current = next
      if (!fitted.current && next.width > 0) {
        fitted.current = true
        fitPage()
      }
    },
    [fitPage],
  )

  // The Copy, Cut, and Paste of the Edit menu reach the page as clipboard events.
  useEffect(() => {
    const inEditor = () =>
      root.current?.contains(document.activeElement) && !(document.activeElement instanceof HTMLInputElement)
    const copy = (e: ClipboardEvent) => {
      if (!inEditor()) return
      e.preventDefault()
      schematicStore.getState().copySelection()
    }
    const cut = (e: ClipboardEvent) => {
      if (!inEditor()) return
      e.preventDefault()
      schematicStore.getState().copySelection()
      schematicStore.getState().deleteSelection()
    }
    const paste = (e: ClipboardEvent) => {
      if (!inEditor()) return
      e.preventDefault()
      schematicStore.getState().paste()
    }
    document.addEventListener('copy', copy)
    document.addEventListener('cut', cut)
    document.addEventListener('paste', paste)
    return () => {
      document.removeEventListener('copy', copy)
      document.removeEventListener('cut', cut)
      document.removeEventListener('paste', paste)
    }
  }, [])

  const showFound = (list: Found[], index: number) => {
    setFound({ list, index })
    const hit = list[index]
    if (!hit) return
    const st = schematicStore.getState()
    const sheetIndex = st.history.present.sheets.findIndex((sh) => sh.id === hit.sheetId)
    st.setSheet(sheetIndex)
    st.select({ placements: [hit.placementId], wires: [] })
    const p = st.history.present.sheets[sheetIndex]?.placements.find((x) => x.id === hit.placementId)
    const copy = p ? st.history.present.symbols[p.symbolId] : undefined
    if (p && copy && size.current.width > 0) {
      const b = boundsOf(p, symbolOf(copy))
      const pad = 12 * GRID
      setView(
        fitView({ x: b.x - pad, y: b.y - pad, width: b.width + 2 * pad, height: b.height + 2 * pad }, size.current),
      )
    }
  }
  // A request from elsewhere (the signal table, or a rung) to show a device.
  const focus = s.focus
  useEffect(() => {
    if (!focus || size.current.width === 0) return
    const st = schematicStore.getState()
    const sheet = st.history.present.sheets[st.sheetIndex]
    const p = sheet?.placements.find((x) => x.id === focus.placementId)
    const copy = p ? st.history.present.symbols[p.symbolId] : undefined
    if (!p || !copy) return
    const b = boundsOf(p, symbolOf(copy))
    const pad = 12 * GRID
    setView(fitView({ x: b.x - pad, y: b.y - pad, width: b.width + 2 * pad, height: b.height + 2 * pad }, size.current))
    root.current?.focus()
  }, [focus])

  const runFind = () => {
    const list = findDevices(schematicStore.getState().history.present, query)
    if (found && found.list.length > 0 && list.length === found.list.length)
      showFound(list, (found.index + 1) % list.length)
    else showFound(list, 0)
  }

  const runExport = async (kind: ExportKind) => {
    setBusy(true)
    try {
      const st = schematicStore.getState()
      const s0 = st.history.present
      const base = `${projectName || 'schematic'}`
      let data: Uint8Array
      let name: string
      if (kind === 'pdf') {
        const font = await host.pdfFont()
        data = await schematicPdf(s0, font ? { regular: font } : undefined, base)
        name = `${base}.pdf`
      } else if (kind === 'qet') {
        data = new TextEncoder().encode(schematicToQet(s0, base))
        name = `${base}.qet`
      } else if (kind === 'aml') {
        const program = programView.getState().program
        const aml = schematicToAml(s0, { title: base, addressOf: (g) => signalAddress(s0, program, g) || undefined })
        data = new TextEncoder().encode(aml)
        name = `${base}.aml`
      } else if (kind === 'dxf') {
        data = new TextEncoder().encode(sheetToDxf(s0, st.sheetIndex))
        name = `${base}-sheet-${st.sheetIndex + 1}.dxf`
      } else {
        const svg = renderSheetSvg(s0, st.sheetIndex)
        name = `${base}-sheet-${st.sheetIndex + 1}.${kind}`
        data = kind === 'svg' ? new TextEncoder().encode(svg) : await svgToPng(svg, SHEET.width, SHEET.height)
      }
      const path = await host.saveExport(name, kind, data)
      if (path) st.setMessage(`Exported to ${path}.`)
    } catch (e) {
      schematicStore.getState().setMessage(`The export failed. ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  /**
   * Reads a QElectroTech project or a DXF drawing, and adds its sheets at the end of the schematic.
   * Reads an AutomationML file into an empty schematic. Adds an FMU to the project and shows the
   * FMU page.
   */
  const runImport = async (kind: 'qet' | 'dxf' | 'aml' | 'fmu') => {
    setBusy(true)
    try {
      const file = await host.openImport([kind])
      if (!file) return
      if (kind === 'fmu') {
        const fmu = await readFmu(file.data, file.name)
        // The project keeps a copy of the FMU, so that the FMU helper can run its binary.
        await host.fmu?.store(fmu.id, file.data)
        const st = schematicStore.getState()
        st.apply((s) => addFmu(s, fmu))
        st.setPage('fmu')
        const count = (c: string) => fmu.variables.filter((v) => v.causality === c).length
        st.setMessage(
          `Imported ${file.name}: ${count('input')} inputs, ${count('output')} outputs, ${count('parameter')} parameters.`,
        )
        return
      }
      const text = new TextDecoder().decode(file.data)
      const st = schematicStore.getState()
      const before = st.history.present.sheets.length
      if (kind === 'qet') {
        const r = qetToSchematic(text)
        const merged = appendSchematic(st.history.present, r.schematic)
        st.apply(() => merged.schematic)
        const renamed = [...merged.renamed].map(([a, b]) => `${a} is ${b}`)
        st.setMessage(
          `Imported ${file.name}: ${r.schematic.sheets.length} sheet${r.schematic.sheets.length === 1 ? '' : 's'}.` +
            (renamed.length ? ` Designations in use changed: ${renamed.join(', ')}.` : '') +
            (r.warnings.length ? ` ${r.warnings.length} problems: ${r.warnings.join(' ')}` : ''),
        )
      } else if (kind === 'aml') {
        if (!isEmptySchematic(st.history.present)) {
          st.setMessage(
            'An AutomationML file opens only in an empty schematic. Make a new project, then import the file.',
          )
          return
        }
        const r = amlToSchematic(text)
        st.apply((s) => ({ ...r.schematic, ...(s.fmus ? { fmus: s.fmus } : {}) }))
        st.setMessage(
          `Imported ${file.name}: ${r.schematic.devices.length} devices, ${r.schematic.signals.length} signals, ` +
            `${r.schematic.tanks.length} tanks.` +
            (r.warnings.length ? ` ${r.warnings.length} problems: ${r.warnings.join(' ')}` : ''),
        )
        schematicStore.getState().setSheet(0)
        return
      } else {
        const d = readDxf(text)
        st.apply((s) => addDrawingSheet(s, file.name, d).schematic)
        const skipped = Object.entries(d.skipped).map(([type, n]) => `${n} ${type}`)
        st.setMessage(
          `Imported ${file.name} as a drawing.` + (skipped.length ? ` Not read: ${skipped.join(', ')}.` : ''),
        )
      }
      schematicStore.getState().setSheet(before)
    } catch (e) {
      schematicStore.getState().setMessage(`The import failed. ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  /** Writes a report of the schematic as PDF, CSV, or XLSX. */
  const runReport = async (format: 'pdf' | 'csv' | 'xlsx') => {
    setBusy(true)
    try {
      const st = schematicStore.getState()
      const s0 = st.history.present
      const program = programView.getState().program
      const r = buildReport(reportKind, s0, (g) => signalAddress(s0, program, g))
      const base = `${projectName || 'schematic'}-${reportKind}`
      let data: Uint8Array
      if (format === 'pdf') {
        const font = await host.pdfFont()
        data = await reportPdf(r, projectName || 'Schematic', font ? { regular: font } : undefined)
      } else if (format === 'csv') {
        data = new TextEncoder().encode(toCsv(reportTable(r)))
      } else {
        data = await writeXlsx(reportTable(r), r.title.slice(0, 31))
      }
      const path = await host.saveExport(`${base}.${format}`, format, data)
      if (path) st.setMessage(`Exported the ${r.title.toLowerCase()} to ${path}.`)
    } catch (e) {
      schematicStore.getState().setMessage(`The report failed. ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLInputElement) return
    const st = schematicStore.getState()
    const mod = e.metaKey || e.ctrlKey
    const step = e.shiftKey ? 10 * GRID : GRID
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    if (arrows[e.key] && st.selection.placements.length) {
      st.moveSelection(...arrows[e.key])
    } else if (e.key === 'Delete' || (e.key === 'Backspace' && !mod)) {
      st.deleteSelection()
    } else if (e.key === 'Escape') {
      st.cancel()
    } else if (!mod && (e.key === 'r' || e.key === 'R')) {
      st.rotateSelection()
    } else if (!mod && (e.key === 'w' || e.key === 'W')) {
      st.setTool('wire')
    } else if (!mod && (e.key === 'v' || e.key === 'V')) {
      st.setTool('select')
    } else if (!mod && (e.key === 'f' || e.key === 'F')) {
      fit()
    } else if (mod && e.key.toLowerCase() === 'f') {
      findInput.current?.focus()
    } else if (mod && e.key.toLowerCase() === 'a') {
      const sheet = st.history.present.sheets[st.sheetIndex]
      st.select({ placements: sheet?.placements.map((p) => p.id) ?? [], wires: sheet?.wires.map((w) => w.id) ?? [] })
    } else {
      return
    }
    e.preventDefault()
  }

  const n = s.selection.placements.length
  return (
    <div
      ref={root}
      tabIndex={0}
      onKeyDown={onKeyDown}
      aria-label={t('schematic.editor')}
      className='flex h-full w-full flex-col overflow-hidden bg-white outline-none dark:bg-neutral-950'
    >
      <div
        role='toolbar'
        aria-label={t('schematic.tools')}
        className='flex flex-wrap items-center gap-1 border-b border-neutral-200 px-2 py-1 dark:border-neutral-800'
      >
        <button
          type='button'
          className={`${button} ${s.tool === 'select' ? active : ''}`}
          onClick={() => s.setTool('select')}
          title={t('schematic.selectKey')}
        >
          {t('schematic.select')}
        </button>
        <button
          type='button'
          className={`${button} ${s.tool === 'wire' ? active : ''}`}
          onClick={() => s.setTool('wire')}
          title={t('schematic.wireKey')}
        >
          {t('schematic.wire')}
        </button>
        <span className='mx-1 h-4 w-px bg-neutral-300 dark:bg-neutral-700' />
        <button type='button' className={button} onClick={() => s.undo()} disabled={s.history.past.length === 0}>
          {t('schematic.undo')}
        </button>
        <button type='button' className={button} onClick={() => s.redo()} disabled={s.history.future.length === 0}>
          {t('schematic.redo')}
        </button>
        <button
          type='button'
          className={button}
          onClick={() => s.rotateSelection()}
          disabled={n === 0}
          title={t('schematic.rotateKey')}
        >
          {t('schematic.rotate')}
        </button>
        <button
          type='button'
          className={button}
          onClick={() => s.deleteSelection()}
          disabled={n + s.selection.wires.length === 0}
        >
          {t('schematic.delete')}
        </button>
        <button type='button' className={button} onClick={() => s.copySelection()} disabled={n === 0}>
          {t('schematic.copy')}
        </button>
        <button type='button' className={button} onClick={() => s.paste()} disabled={!s.clipboard}>
          {t('schematic.paste')}
        </button>
        <select
          aria-label={t('schematic.align')}
          className={input}
          value=''
          disabled={n < 2}
          onChange={(e) => {
            if (e.target.value) s.align(e.target.value as Parameters<typeof s.align>[0])
          }}
        >
          <option value=''>{t('schematic.alignMenu')}</option>
          <option value='left'>{t('schematic.alignLeft')}</option>
          <option value='center-x'>{t('schematic.alignCenterX')}</option>
          <option value='right'>{t('schematic.alignRight')}</option>
          <option value='top'>{t('schematic.alignTop')}</option>
          <option value='center-y'>{t('schematic.alignCenterY')}</option>
          <option value='bottom'>{t('schematic.alignBottom')}</option>
        </select>
        <span className='mx-1 h-4 w-px bg-neutral-300 dark:bg-neutral-700' />
        <button type='button' className={button} onClick={fit} title='Zoom to fit (F)'>
          {t('schematic.zoomToFit')}
        </button>
        <button type='button' className={button} onClick={fitPage}>
          {t('schematic.page')}
        </button>
        <span className='mx-1 h-4 w-px bg-neutral-300 dark:bg-neutral-700' />
        <input
          ref={findInput}
          type='search'
          aria-label={t('schematic.find')}
          placeholder={t('schematic.find')}
          className={`${input} w-32`}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setFound(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') runFind()
            e.stopPropagation()
          }}
        />
        {found && (
          <span className='font-caption text-[10px] text-neutral-500'>
            {found.list.length === 0
              ? t('schematic.notFound')
              : t('schematic.foundOf', { index: found.index + 1, count: found.list.length })}
          </span>
        )}
        <span className='mx-1 h-4 w-px bg-neutral-300 dark:bg-neutral-700' />
        {/* The exports, the imports, and the reports open as a panel, so the tool bar keeps one row. */}
        <details className='relative'>
          <summary className={`${button} cursor-pointer list-none`}>{t('schematic.exchange')}</summary>
          <div
            role='group'
            aria-label={t('schematic.exchangeAndReports')}
            className='absolute left-0 z-50 mt-1 flex w-56 flex-col gap-1 rounded border border-neutral-200 bg-white p-2 shadow-lg dark:border-neutral-800 dark:bg-neutral-950'
          >
            {(['pdf', 'svg', 'png', 'dxf', 'qet', 'aml'] as const).map((k) => (
              <button key={k} type='button' className={button} disabled={busy} onClick={() => void runExport(k)}>
                {t('schematic.export', { format: k.toUpperCase() })}
              </button>
            ))}
            {(['qet', 'dxf', 'aml', 'fmu'] as const).map((k) => (
              <button key={k} type='button' className={button} disabled={busy} onClick={() => void runImport(k)}>
                {t('schematic.import', { format: k.toUpperCase() })}
              </button>
            ))}
            <select
              aria-label={t('schematic.report')}
              className={input}
              value={reportKind}
              onChange={(e) => setReportKind(e.target.value as ReportKind)}
            >
              {(Object.keys(REPORT_TITLES) as ReportKind[]).map((k) => (
                <option key={k} value={k}>
                  {REPORT_TITLES[k]}
                </option>
              ))}
            </select>
            {(['pdf', 'csv', 'xlsx'] as const).map((f) => (
              <button key={f} type='button' className={button} disabled={busy} onClick={() => void runReport(f)}>
                {t('schematic.reportFormat', { format: f.toUpperCase() })}
              </button>
            ))}
          </div>
        </details>
      </div>

      <div
        role='tablist'
        aria-label={t('schematic.sheets')}
        className='flex items-center gap-1 border-b border-neutral-200 px-2 py-1 dark:border-neutral-800'
      >
        {schematic.sheets.map((sh, i) => (
          <button
            key={sh.id}
            type='button'
            role='tab'
            aria-selected={s.page === 'sheets' && i === s.sheetIndex}
            className={`${button} ${s.page === 'sheets' && i === s.sheetIndex ? active : ''}`}
            onClick={() => {
              s.setPage('sheets')
              s.setSheet(i)
            }}
          >
            {i + 1}
            {sh.titleBlock.title ? ` ${sh.titleBlock.title}` : ''}
          </button>
        ))}
        <button type='button' className={button} onClick={() => s.addSheet()} aria-label='Add a sheet'>
          {t('schematic.addSheet')}
        </button>
        <button type='button' className={button} onClick={() => s.deleteSheet()} disabled={schematic.sheets.length < 2}>
          {t('schematic.deleteSheet')}
        </button>
        <span className='mx-1 h-4 w-px bg-neutral-300 dark:bg-neutral-700' />
        <button
          type='button'
          role='tab'
          aria-selected={s.page === 'signals'}
          className={`${button} ${s.page === 'signals' ? active : ''}`}
          onClick={() => s.setPage('signals')}
        >
          {t('schematic.signalsTab', { count: schematic.signals.length })}
        </button>
        <button
          type='button'
          role='tab'
          aria-selected={s.page === 'plant'}
          className={`${button} ${s.page === 'plant' ? active : ''}`}
          onClick={() => s.setPage('plant')}
        >
          {t('schematic.plantTab')}
          {faults.length > 0 ? ` (${t('schematic.faultCount', { count: faults.length })})` : ''}
        </button>
        <button
          type='button'
          role='tab'
          aria-selected={s.page === 'fmu'}
          className={`${button} ${s.page === 'fmu' ? active : ''}`}
          onClick={() => s.setPage('fmu')}
        >
          {t('schematic.fmuTab', { count: schematic.fmus?.length ?? 0 })}
        </button>
        <span className='ml-auto font-caption text-[10px] text-neutral-500'>
          {s.tool === 'place'
            ? t('schematic.hintPlace')
            : s.tool === 'wire'
              ? s.wireStart
                ? t('schematic.hintWireBends')
                : t('schematic.hintWireStart')
              : t('schematic.hintSelect')}
        </span>
      </div>

      {s.message && (
        <div
          role='status'
          className='flex items-center gap-2 border-b border-neutral-200 bg-neutral-100 px-2 py-1 font-caption text-xs dark:border-neutral-800 dark:bg-neutral-850'
        >
          <span className='flex-1'>{s.message}</span>
          <button type='button' className={button} onClick={() => s.setMessage(null)}>
            {t('schematic.close')}
          </button>
        </div>
      )}

      {s.page === 'signals' ? (
        <SignalTable host={host} projectName={projectName} />
      ) : s.page === 'plant' ? (
        <PlantPage host={host} />
      ) : s.page === 'fmu' ? (
        <FmuPage onImport={() => void runImport('fmu')} />
      ) : (
        <div className='flex min-h-0 flex-1'>
          <SchematicCanvas view={view} onView={setView} onSize={onSize} />
          <Properties host={host} />
        </div>
      )}
    </div>
  )
}

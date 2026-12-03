// The drawing area of the schematic editor: the sheet, the symbols, the wires, and the mouse
// work (select, move, place, draw wires, pan, and zoom). It uses only React and the store.
import { type PointerEvent as ReactPointerEvent, type ReactElement, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from 'zustand'

import { wireNumbers } from '../model/nets'
import type { Placement, Point } from '../model/schematic'
import {
  boundsOf,
  GRID,
  intersects,
  type Rect,
  SHEET,
  snap,
  snapPoint,
  symbolOf,
  terminalsOf,
  wirePath,
} from './geometry'
import { type LiveMark, liveMarks, liveView } from './live'
import { plantView } from './plant-run'
import { opsToSvg } from './render-sheet'
import { designationAnchor, frameOps, sheetWirePaths, wireNumberAnchor } from './sheet-ops'
import { schematicStore } from './store'

export interface View {
  zoom: number
  x: number
  y: number
}

type Drag =
  | { kind: 'pan'; start: Point; view: View }
  | { kind: 'move'; start: Point; delta: Point }
  | { kind: 'box'; start: Point; end: Point; add: boolean }

const SELECTED = '#2563eb'

// The colours of the live state, as in the ladder editor: green is TRUE. A forced value has its own colour.
const LIVE_ON = '#16a34a'
const LIVE_FORCED_ON = '#80C000'
const LIVE_FORCED_OFF = '#4080FF'
const LIVE_TEXT = '#0369a1'
// The colour of a fault: a broken wire or a tripped device.
const FAULT = '#dc2626'

const liveState = (m: LiveMark | undefined): 'on' | 'off' | undefined =>
  m?.on === undefined ? undefined : m.on ? 'on' : 'off'

/** The colour of a live mark, or none for a value that is FALSE and not forced. */
function liveColour(m: LiveMark): string | undefined {
  if (m.forced) return m.on ? LIVE_FORCED_ON : LIVE_FORCED_OFF
  return m.on ? LIVE_ON : undefined
}

export interface CanvasProps {
  view: View
  onView: (v: View) => void
  /** The size of the drawing area, for zoom to fit. */
  onSize: (size: { width: number; height: number }) => void
}

export function SchematicCanvas({ view, onView, onSize }: CanvasProps): ReactElement {
  const s = useStore(schematicStore)
  const schematic = s.history.present
  const sheet = schematic.sheets[s.sheetIndex]
  const svgRef = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [mouse, setMouse] = useState<Point | null>(null)
  const [spaceDown, setSpaceDown] = useState(false)

  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const ro = new ResizeObserver(() => onSize({ width: el.clientWidth, height: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [onSize])

  useEffect(() => {
    const down = (e: KeyboardEvent) => e.code === 'Space' && setSpaceDown(true)
    const up = (e: KeyboardEvent) => e.code === 'Space' && setSpaceDown(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  // The wheel zooms about the mouse. React adds wheel handlers as passive, so this one is added here.
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const mx = e.clientX - r.left
      const my = e.clientY - r.top
      const zoom = Math.min(20, Math.max(0.1, view.zoom * Math.pow(1.0015, -e.deltaY)))
      onView({ zoom, x: mx - ((mx - view.x) * zoom) / view.zoom, y: my - ((my - view.y) * zoom) / view.zoom })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [view, onView])

  const frame = useMemo(
    () => (sheet ? opsToSvg(frameOps(sheet, s.sheetIndex, schematic.sheets.length)) : ''),
    [sheet, s.sheetIndex, schematic.sheets.length],
  )
  const designations = useMemo(() => new Map(schematic.devices.map((d) => [d.id, d.designation])), [schematic.devices])
  const paths = useMemo(
    () => (sheet ? sheetWirePaths(schematic, sheet) : new Map<string, Point[]>()),
    [schematic, sheet],
  )
  const numbers = useMemo(() => wireNumbers(schematic), [schematic])
  const faults = useStore(plantView, (v) => v.faults)
  const broken = useMemo(() => new Set(faults.flatMap((f) => (f.kind === 'broken-wire' ? [f.wireId] : []))), [faults])
  const tripped = useMemo(() => new Set(faults.flatMap((f) => (f.kind === 'tripped' ? [f.deviceId] : []))), [faults])
  const live = useStore(liveView)
  const marks = useMemo(() => (live.online ? liveMarks(schematic, live.values) : null), [live, schematic])

  if (!sheet) return <div className='flex-1' />

  const toSheet = (e: { clientX: number; clientY: number }): Point => {
    const r = svgRef.current?.getBoundingClientRect()
    return { x: (e.clientX - (r?.left ?? 0) - view.x) / view.zoom, y: (e.clientY - (r?.top ?? 0) - view.y) / view.zoom }
  }
  const selected = new Set(s.selection.placements)
  const selectedWires = new Set(s.selection.wires)
  const symbolFor = (p: Placement) => {
    const copy = schematic.symbols[p.symbolId]
    return copy ? symbolOf(copy) : null
  }

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const target = e.target as Element
    const at = toSheet(e)
    svgRef.current?.setPointerCapture?.(e.pointerId)
    if (e.button === 1 || spaceDown) {
      setDrag({ kind: 'pan', start: { x: e.clientX, y: e.clientY }, view })
      return
    }
    if (e.button !== 0) return
    const terminal = target.closest('[data-terminal]')?.getAttribute('data-terminal')
    if (s.tool === 'place') {
      s.placeAt(snapPoint(at))
      return
    }
    if (terminal) {
      const [placementId, terminalId] = terminal.split('|')
      s.wireTerminal({ placementId, terminalId })
      return
    }
    if (s.tool === 'wire') {
      if (s.wireStart) s.wireBend(snapPoint(at))
      return
    }
    const placementId = target.closest('[data-placement]')?.getAttribute('data-placement')
    const wireId = target.closest('[data-wire]')?.getAttribute('data-wire')
    if (placementId) {
      if (e.shiftKey) {
        const next = selected.has(placementId)
          ? s.selection.placements.filter((id) => id !== placementId)
          : [...s.selection.placements, placementId]
        s.select({ placements: next, wires: s.selection.wires })
        return
      }
      if (!selected.has(placementId)) s.select({ placements: [placementId], wires: [] })
      setDrag({ kind: 'move', start: at, delta: { x: 0, y: 0 } })
      return
    }
    if (wireId) {
      s.select(
        e.shiftKey
          ? { placements: s.selection.placements, wires: [...s.selection.wires, wireId] }
          : { placements: [], wires: [wireId] },
      )
      return
    }
    setDrag({ kind: 'box', start: at, end: at, add: e.shiftKey })
  }

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const at = toSheet(e)
    setMouse(at)
    if (!drag) return
    if (drag.kind === 'pan') {
      onView({ ...drag.view, x: drag.view.x + e.clientX - drag.start.x, y: drag.view.y + e.clientY - drag.start.y })
    } else if (drag.kind === 'move') {
      setDrag({ ...drag, delta: { x: snap(at.x - drag.start.x), y: snap(at.y - drag.start.y) } })
    } else {
      setDrag({ ...drag, end: at })
    }
  }

  const onPointerUp = () => {
    if (drag?.kind === 'move') s.moveSelection(drag.delta.x, drag.delta.y)
    if (drag?.kind === 'box') {
      const box: Rect = {
        x: Math.min(drag.start.x, drag.end.x),
        y: Math.min(drag.start.y, drag.end.y),
        width: Math.abs(drag.end.x - drag.start.x),
        height: Math.abs(drag.end.y - drag.start.y),
      }
      const inBox = sheet.placements.filter((p) => {
        const sym = symbolFor(p)
        return sym && intersects(box, boundsOf(p, sym))
      })
      const ids = new Set(inBox.map((p) => p.id))
      const wires = sheet.wires.filter((w) => ids.has(w.from.placementId) && ids.has(w.to.placementId)).map((w) => w.id)
      const base = drag.add ? s.selection : { placements: [], wires: [] }
      s.select({
        placements: [...new Set([...base.placements, ...ids])],
        wires: [...new Set([...base.wires, ...wires])],
      })
    }
    setDrag(null)
  }

  const moveDelta = drag?.kind === 'move' ? drag.delta : { x: 0, y: 0 }
  const shift = (p: Placement): Placement =>
    selected.has(p.id) ? { ...p, x: p.x + moveDelta.x, y: p.y + moveDelta.y } : p

  // The wire that the wire tool draws now, from its first terminal through its bends to the mouse.
  let preview: Point[] | null = null
  if (s.wireStart && mouse) {
    const p = sheet.placements.find((x) => x.id === s.wireStart?.placementId)
    const sym = p ? symbolFor(p) : null
    const t = p && sym ? terminalsOf(p, sym).find((x) => x.id === s.wireStart?.terminalId) : null
    if (t) {
      const m = snapPoint(mouse)
      preview = wirePath(
        t,
        { id: '', name: '', x: m.x, y: m.y, orientation: t.orientation === 'n' ? 's' : 'n' },
        s.wireBends,
      )
    }
  }

  const cursor = drag?.kind === 'pan' || spaceDown ? 'grab' : s.tool === 'select' ? 'default' : 'crosshair'
  const showTerminals = s.tool === 'wire' || s.tool === 'select'

  return (
    <svg
      ref={svgRef}
      role='application'
      aria-label='Schematic sheet'
      data-testid='schematic-canvas'
      className='h-full w-full flex-1 touch-none select-none bg-neutral-200 dark:bg-neutral-900'
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => setMouse(null)}
    >
      <defs>
        <pattern id='ioloom-grid' width={GRID} height={GRID} patternUnits='userSpaceOnUse'>
          <circle cx={0} cy={0} r={0.4} fill='#c7c7c7' />
        </pattern>
      </defs>
      <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`}>
        <rect width={SHEET.width} height={SHEET.height} fill='white' />
        <rect width={SHEET.width} height={SHEET.height} fill='url(#ioloom-grid)' />
        <g dangerouslySetInnerHTML={{ __html: frame }} />
        {[...paths].map(([id, path]) => {
          const pts = path.map((p) => `${p.x},${p.y}`).join(' ')
          const n = numbers.get(id)
          const a = n ? wireNumberAnchor(path) : null
          const on = selectedWires.has(id)
          const cut = broken.has(id)
          return (
            <g key={id} data-wire={id} data-broken={cut ? 'true' : undefined}>
              <polyline points={pts} fill='none' stroke='transparent' strokeWidth={8} />
              <polyline
                points={pts}
                fill='none'
                stroke={on ? SELECTED : cut ? FAULT : 'black'}
                strokeWidth={on ? 2 : 1}
                strokeDasharray={cut ? '6 3' : undefined}
              />
              {a && (
                <text
                  x={a.x}
                  y={a.y}
                  fontSize={7}
                  textAnchor={a.vertical ? 'start' : 'middle'}
                  fill={on ? SELECTED : 'black'}
                >
                  {n}
                </text>
              )}
            </g>
          )
        })}
        {sheet.placements.map((raw) => {
          const p = shift(raw)
          const sym = symbolFor(p)
          if (!sym) return null
          const b = boundsOf(p, sym)
          const a = designationAnchor(p, sym)
          const on = selected.has(p.id)
          const mark = marks?.devices.get(p.deviceId)
          const colour = mark ? liveColour(mark) : undefined
          const channels = marks?.channels.get(p.deviceId)
          return (
            <g
              key={p.id}
              data-placement={p.id}
              data-designation={designations.get(p.deviceId) ?? ''}
              data-live={liveState(mark)}
              data-forced={mark?.forced ? 'true' : undefined}
              data-tripped={tripped.has(p.deviceId) ? 'true' : undefined}
            >
              {tripped.has(p.deviceId) && (
                <rect
                  x={b.x - 5}
                  y={b.y - 5}
                  width={b.width + 10}
                  height={b.height + 10}
                  fill='none'
                  stroke={FAULT}
                  strokeWidth={1.5}
                  pointerEvents='none'
                />
              )}
              <rect x={b.x} y={b.y} width={b.width} height={b.height} fill='transparent' />
              {colour && (
                <rect
                  x={b.x - 3}
                  y={b.y - 3}
                  width={b.width + 6}
                  height={b.height + 6}
                  rx={2}
                  fill={colour}
                  fillOpacity={mark?.on ? 0.18 : 0}
                  stroke={colour}
                  strokeWidth={1.25}
                  strokeDasharray={mark?.forced ? '3 2' : undefined}
                  pointerEvents='none'
                />
              )}
              <g dangerouslySetInnerHTML={{ __html: opsToSvg([{ kind: 'symbol', placement: p, symbol: sym }]) }} />
              <text x={a.x} y={a.y} fontSize={9} fill={on ? SELECTED : 'black'}>
                {designations.get(p.deviceId)}
              </text>
              {mark?.text && (
                <text
                  x={b.x}
                  y={b.y + b.height + 10}
                  fontSize={8}
                  fill={mark.forced ? LIVE_FORCED_OFF : LIVE_TEXT}
                  data-live-text=''
                  pointerEvents='none'
                >
                  {mark.text}
                </text>
              )}
              {channels &&
                terminalsOf(p, sym).flatMap((t) => {
                  const m = channels.get(t.name)
                  if (!m) return []
                  const c = liveColour(m)
                  return [
                    <g key={`live-${t.id}`} data-live-channel={t.name} data-live={liveState(m)} pointerEvents='none'>
                      {m.on !== undefined && (
                        <circle
                          cx={t.x}
                          cy={t.y}
                          r={3}
                          fill={c ?? 'white'}
                          stroke={c ?? LIVE_TEXT}
                          strokeWidth={0.75}
                        />
                      )}
                      {m.text && (
                        <text x={t.x + 4} y={t.y - 4} fontSize={7} fill={LIVE_TEXT}>
                          {m.text}
                        </text>
                      )}
                    </g>,
                  ]
                })}
              {on && (
                <rect
                  x={b.x - 2}
                  y={b.y - 2}
                  width={b.width + 4}
                  height={b.height + 4}
                  fill='none'
                  stroke={SELECTED}
                  strokeDasharray='3 2'
                  strokeWidth={0.75}
                />
              )}
              {showTerminals &&
                terminalsOf(p, sym).map((t) => (
                  <circle
                    key={t.id}
                    data-terminal={`${p.id}|${t.id}`}
                    aria-label={`Terminal ${t.name || t.id} of ${designations.get(p.deviceId) ?? ''}`}
                    cx={t.x}
                    cy={t.y}
                    r={3}
                    fill={
                      s.wireStart?.placementId === p.id && s.wireStart.terminalId === t.id ? SELECTED : 'transparent'
                    }
                    stroke={s.tool === 'wire' ? SELECTED : 'transparent'}
                    strokeWidth={0.75}
                    className='hover:fill-blue-400'
                  />
                ))}
            </g>
          )
        })}
        {preview && (
          <polyline
            points={preview.map((p) => `${p.x},${p.y}`).join(' ')}
            fill='none'
            stroke={SELECTED}
            strokeDasharray='4 2'
          />
        )}
        {s.tool === 'place' &&
          s.placing &&
          mouse &&
          (() => {
            const at = snapPoint(mouse)
            const ghost: Placement = { id: 'ghost', deviceId: '', symbolId: '', x: at.x, y: at.y, rotation: 0 }
            return (
              <g
                opacity={0.5}
                pointerEvents='none'
                dangerouslySetInnerHTML={{
                  __html: opsToSvg([{ kind: 'symbol', placement: ghost, symbol: symbolOf(s.placing.symbol) }]),
                }}
              />
            )
          })()}
        {drag?.kind === 'box' && (
          <rect
            x={Math.min(drag.start.x, drag.end.x)}
            y={Math.min(drag.start.y, drag.end.y)}
            width={Math.abs(drag.end.x - drag.start.x)}
            height={Math.abs(drag.end.y - drag.start.y)}
            fill='rgba(37,99,235,0.08)'
            stroke={SELECTED}
            strokeWidth={0.5}
          />
        )}
      </g>
    </svg>
  )
}

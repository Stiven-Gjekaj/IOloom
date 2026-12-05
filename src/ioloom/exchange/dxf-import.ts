// Reads a DXF drawing as a drawing on a new sheet: a symbol with the lines, the circles, the arcs,
// the polylines, and the texts of the drawing, scaled to fit the drawing area of the sheet. The
// drawing has no terminals, so no wire joins it. This file has no dependency on Node, Electron, or
// React.
import { ids } from '../model/ops'
import type { Device, Schematic, Sheet, SymbolCopy } from '../model/schematic'
import { sheetFrame } from '../schematic/geometry'
import { xmlEscape } from './qet-project'

/** One entity of the drawing, in drawing units, with the y axis up. */
export type DrawingEntity =
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'circle'; x: number; y: number; r: number }
  | { kind: 'arc'; x: number; y: number; r: number; start: number; end: number }
  | { kind: 'polyline'; points: [number, number][]; closed: boolean }
  | { kind: 'text'; x: number; y: number; height: number; text: string }

export interface DxfDrawing {
  entities: DrawingEntity[]
  /** The types of entity that the reader skipped, with their count. */
  skipped: Record<string, number>
}

/** The group code and value pairs of a DXF text. */
function pairs(text: string): [number, string][] {
  const lines = text.split(/\r?\n/)
  const out: [number, string][] = []
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim())
    if (!Number.isFinite(code)) throw new Error(`The DXF file has no group code on line ${i + 1}.`)
    out.push([code, lines[i + 1].trim()])
  }
  return out
}

/** A DXF text with its control codes read: %%d is a degree sign, %%c a diameter sign, %%p a plus-minus sign. */
const readText = (s: string): string =>
  s
    .replace(/%%[dD]/g, '°')
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[pP]/g, '±')
    .replace(/%%%/g, '%')
    .replace(/\\P/g, ' ')
    .replace(/\\[A-Za-z][^;]*;/g, '')
    .replace(/[{}]/g, '')

/** Reads the entities of the ENTITIES section of a DXF text. */
export function readDxf(text: string): DxfDrawing {
  const p = pairs(text)
  const start = p.findIndex(
    ([c, v], i) => c === 0 && v === 'SECTION' && p[i + 1]?.[0] === 2 && p[i + 1][1] === 'ENTITIES',
  )
  if (start < 0) throw new Error('The file is not a DXF drawing: it has no ENTITIES section.')
  const entities: DrawingEntity[] = []
  const skipped: Record<string, number> = {}
  let i = start + 2
  let polyline: { points: [number, number][]; closed: boolean } | null = null
  while (i < p.length && !(p[i][0] === 0 && p[i][1] === 'ENDSEC')) {
    const type = p[i][1]
    const codes: [number, string][] = []
    for (i++; i < p.length && p[i][0] !== 0; i++) codes.push(p[i])
    const get = (code: number, d = 0): number => {
      const v = codes.find(([c]) => c === code)?.[1]
      const n = v === undefined ? NaN : Number(v)
      return Number.isFinite(n) ? n : d
    }
    const str = (code: number): string =>
      codes
        .filter(([c]) => c === code)
        .map(([, v]) => v)
        .join('')
    switch (type) {
      case 'LINE':
        entities.push({ kind: 'line', x1: get(10), y1: get(20), x2: get(11), y2: get(21) })
        break
      case 'CIRCLE':
        entities.push({ kind: 'circle', x: get(10), y: get(20), r: get(40) })
        break
      case 'ARC':
        entities.push({ kind: 'arc', x: get(10), y: get(20), r: get(40), start: get(50), end: get(51) })
        break
      case 'LWPOLYLINE': {
        const xs = codes.filter(([c]) => c === 10).map(([, v]) => Number(v))
        const ys = codes.filter(([c]) => c === 20).map(([, v]) => Number(v))
        const points = xs.map((x, k) => [x, ys[k] ?? 0] as [number, number])
        entities.push({ kind: 'polyline', points, closed: (get(70) & 1) === 1 })
        break
      }
      case 'POLYLINE':
        polyline = { points: [], closed: (get(70) & 1) === 1 }
        break
      case 'VERTEX':
        polyline?.points.push([get(10), get(20)])
        break
      case 'SEQEND':
        if (polyline) entities.push({ kind: 'polyline', ...polyline })
        polyline = null
        break
      case 'TEXT':
      case 'MTEXT': {
        const t = readText(type === 'MTEXT' ? str(3) + str(1) : str(1)).trim()
        if (t) entities.push({ kind: 'text', x: get(10), y: get(20), height: get(40, 2.5), text: t })
        break
      }
      default:
        skipped[type] = (skipped[type] ?? 0) + 1
    }
  }
  return { entities, skipped }
}

/** The box of the drawing, in drawing units. */
function boundsOf(entities: DrawingEntity[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const xs: number[] = []
  const ys: number[] = []
  const add = (x: number[], y: number[]) => {
    xs.push(...x)
    ys.push(...y)
  }
  for (const e of entities) {
    if (e.kind === 'line') add([e.x1, e.x2], [e.y1, e.y2])
    else if (e.kind === 'circle' || e.kind === 'arc') add([e.x - e.r, e.x + e.r], [e.y - e.r, e.y + e.r])
    else if (e.kind === 'polyline')
      add(
        e.points.map(([x]) => x),
        e.points.map(([, y]) => y),
      )
    else add([e.x], [e.y, e.y + e.height])
  }
  if (xs.length === 0) return null
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
}

const STYLE = 'line-style:normal;line-weight:thin;filling:none;color:black'
const r3 = (v: number): string => (Math.round(v * 1000) / 1000).toString()

/**
 * The drawing as the `.elmt` text of a symbol whose hotspot is the top left corner of the
 * drawing, scaled by the factor. The y axis goes down in the symbol.
 */
export function drawingToElmt(d: DxfDrawing, name: string, uuid: string, scale: number): string {
  const b = boundsOf(d.entities) ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 }
  const x = (v: number) => r3((v - b.minX) * scale)
  const y = (v: number) => r3((b.maxY - v) * scale)
  const parts = d.entities.map((e) => {
    switch (e.kind) {
      case 'line':
        return `<line x1="${x(e.x1)}" y1="${y(e.y1)}" x2="${x(e.x2)}" y2="${y(e.y2)}" style="${STYLE}"/>`
      case 'circle':
        return `<circle x="${x(e.x - e.r)}" y="${y(e.y + e.r)}" diameter="${r3(2 * e.r * scale)}" style="${STYLE}"/>`
      case 'arc': {
        // DXF and Qt both go counterclockwise from 3 o'clock, as the eye sees it.
        const sweep = (((e.end - e.start) % 360) + 360) % 360 || 360
        const size = r3(2 * e.r * scale)
        return `<arc x="${x(e.x - e.r)}" y="${y(e.y + e.r)}" width="${size}" height="${size}" start="${r3(e.start)}" angle="${r3(sweep)}" style="${STYLE}"/>`
      }
      case 'polyline': {
        const pts = e.points.map(([px, py], k) => `x${k + 1}="${x(px)}" y${k + 1}="${y(py)}"`).join(' ')
        return `<polygon ${pts} closed="${e.closed}" style="${STYLE}"/>`
      }
      case 'text':
        return `<text x="${x(e.x)}" y="${y(e.y)}" size="${r3(Math.max(1, e.height * scale * 1.4))}" text="${xmlEscape(e.text)}"/>`
    }
  })
  const w = Math.max(1, Math.ceil((b.maxX - b.minX) * scale))
  const h = Math.max(1, Math.ceil((b.maxY - b.minY) * scale))
  return [
    `<definition type="element" version="0.100" link_type="simple" width="${w}" height="${h}" hotspot_x="0" hotspot_y="0">`,
    `<uuid uuid="${uuid}"/>`,
    `<names><name lang="en">${xmlEscape(name)}</name></names>`,
    '<description>',
    ...parts,
    '</description>',
    '</definition>',
  ].join('')
}

/**
 * Adds a sheet with the drawing to the schematic. The drawing fits the drawing area of the sheet,
 * above the title block, and keeps its proportions.
 */
export function addDrawingSheet(
  s: Schematic,
  fileName: string,
  d: DxfDrawing,
): { schematic: Schematic; sheetId: string } {
  if (d.entities.length === 0) throw new Error(`The drawing ${fileName} has no line, circle, arc, polyline, or text.`)
  const b = boundsOf(d.entities)!
  const frame = sheetFrame()
  const pad = 20
  const areaW = frame.inner.width - 2 * pad
  const areaH = frame.inner.height - frame.titleBlock.height - 2 * pad
  const scale = Math.min(areaW / Math.max(b.maxX - b.minX, 1e-9), areaH / Math.max(b.maxY - b.minY, 1e-9))
  const title = fileName.replace(/\.dxf$/i, '')
  const symbol: SymbolCopy = {
    id: `dxf-${ids.next()}`,
    source: { library: `dxf/${fileName}`, uuid: '' },
    xml: '',
  }
  symbol.source.uuid = `{${symbol.id}}`
  symbol.xml = drawingToElmt(d, title, symbol.source.uuid, scale)
  const device: Device = { id: ids.next(), designation: '', description: `Drawing ${fileName}` }
  const last = s.sheets[s.sheets.length - 1]
  const sheet: Sheet = {
    id: ids.next(),
    titleBlock: { ...(last?.titleBlock ?? { project: '', drawnBy: '', date: '', revision: '' }), title },
    placements: [
      {
        id: ids.next(),
        deviceId: device.id,
        symbolId: symbol.id,
        x: frame.inner.x + pad,
        y: frame.inner.y + pad,
        rotation: 0,
      },
    ],
    wires: [],
  }
  return {
    schematic: {
      ...s,
      devices: [...s.devices, device],
      symbols: { ...s.symbols, [symbol.id]: symbol },
      sheets: [...s.sheets, sheet],
    },
    sheetId: sheet.id,
  }
}

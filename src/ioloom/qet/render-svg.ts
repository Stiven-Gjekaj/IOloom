// Draws the symbol model as an SVG document.
import { dynamicTextBox, PX_PER_PT } from './measure-text'
import type { ElementSymbol, Hatch, Primitive, StrokeStyle } from './model'

export interface RenderOptions {
  /** Draw a red dot on each terminal. The default is true. */
  showTerminals?: boolean
  /** The SVG width and height are the element size times this value. The default is 2. */
  scale?: number
  /**
   * The prefix of the pattern IDs. Give each SVG a different prefix if many SVGs go
   * inline into one HTML document. The default is "qet-".
   */
  idPrefix?: string
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const f = (n: number): string => (Math.round(n * 100) / 100).toString()

// A Qt hatch brush is a bitmap of 8 by 8 pixels. At a zoom of 100 %, one pixel is one element unit.
// Thus each pattern has a period of 8 units, and lines of 1 unit.
const HATCH_PATH: Record<Hatch, string> = {
  hor: 'M0 4H8',
  ver: 'M4 0V8',
  bdiag: 'M-1 1L1 -1M0 8L8 0M7 9L9 7',
  fdiag: 'M-1 7L1 9M0 0L8 8M7 -1L9 1',
}

const hatchPattern = (h: Hatch, prefix: string): string =>
  `<pattern id="${prefix}hatch-${h}" width="8" height="8" patternUnits="userSpaceOnUse">` +
  `<path d="${HATCH_PATH[h]}" stroke="black" stroke-width="1" fill="none"/></pattern>`

const rotate = (deg: number, x: number, y: number): string =>
  deg ? ` transform="rotate(${f(deg)} ${f(x)} ${f(y)})"` : ''
const font = (sizePt: number, color: string): string =>
  `font-size="${f(sizePt * PX_PER_PT)}" fill="${color}" font-family="Liberation Sans, Arial, sans-serif"`

type Paint = (s: StrokeStyle) => string
const painter =
  (prefix: string): Paint =>
  (s) => {
    const fill = s.hatch ? `url(#${prefix}hatch-${s.hatch})` : s.fill
    return `stroke="${s.stroke}" stroke-width="${s.width}" fill="${fill}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}`
  }
const noFill = (s: StrokeStyle): StrokeStyle => ({ ...s, fill: 'none', hatch: null })

// Qt angles go counterclockwise from 3 o'clock, in degrees, on a canvas where y goes down.
export function arcPath(p: Extract<Primitive, { kind: 'arc' }>): string {
  if (Math.abs(p.sweep) >= 360) {
    const r = `${f(p.rx)} ${f(p.ry)}`
    return `M${f(p.cx - p.rx)} ${f(p.cy)} a${r} 0 1 0 ${f(2 * p.rx)} 0 a${r} 0 1 0 ${f(-2 * p.rx)} 0`
  }
  const pt = (deg: number): [number, number] => {
    const rad = (deg * Math.PI) / 180
    return [p.cx + p.rx * Math.cos(rad), p.cy - p.ry * Math.sin(rad)]
  }
  const [x1, y1] = pt(p.start)
  const [x2, y2] = pt(p.start + p.sweep)
  const large = Math.abs(p.sweep) > 180 ? 1 : 0
  const sweepFlag = p.sweep > 0 ? 0 : 1
  return `M${f(x1)} ${f(y1)} A${f(p.rx)} ${f(p.ry)} 0 ${large} ${sweepFlag} ${f(x2)} ${f(y2)}`
}

function drawPrimitive(p: Primitive, paint: Paint): string {
  switch (p.kind) {
    case 'line':
      return `<line x1="${f(p.x1)}" y1="${f(p.y1)}" x2="${f(p.x2)}" y2="${f(p.y2)}" ${paint(p.style)}/>`
    case 'rect':
      return `<rect x="${f(p.x)}" y="${f(p.y)}" width="${f(p.w)}" height="${f(p.h)}" rx="${f(p.rx)}" ry="${f(p.ry)}" ${paint(p.style)}/>`
    case 'ellipse':
      return `<ellipse cx="${f(p.cx)}" cy="${f(p.cy)}" rx="${f(p.rx)}" ry="${f(p.ry)}" ${paint(p.style)}/>`
    case 'arc':
      return `<path d="${arcPath(p)}" ${paint(noFill(p.style))}/>`
    case 'polygon': {
      const pts = p.points.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')
      return p.closed
        ? `<polygon points="${pts}" ${paint(p.style)}/>`
        : `<polyline points="${pts}" ${paint(noFill(p.style))}/>`
    }
    case 'text': {
      // (x, y) is the left end of the baseline.
      const rot = rotate(p.rotation, p.x, p.y)
      return `<text x="${f(p.x)}" y="${f(p.y)}" ${font(p.size, p.color)}${rot}>${esc(p.text)}</text>`
    }
    case 'dynamic_text': {
      // (x, y) is the top left corner of the text box. Qt turns the box about this point.
      const box = dynamicTextBox(p)
      const frame = p.frame
        ? `<rect x="${f(box.x)}" y="${f(box.y)}" width="${f(box.width)}" height="${f(box.height)}" stroke="${p.color}" stroke-width="1" fill="none"/>`
        : ''
      const lines = box.lines
        .filter((l) => l.text !== '')
        .map((l) => `<text x="${f(l.x)}" y="${f(l.baseline)}" ${font(p.size, p.color)}>${esc(l.text)}</text>`)
      if (!frame && lines.length === 0) return ''
      return `<g${rotate(p.rotation, p.x, p.y)}>${frame}${lines.join('')}</g>`
    }
  }
}

/**
 * Draws the primitives of one element as SVG elements, in element units with the hotspot at the
 * origin. A hatch fill needs the patterns in `defs`. The result has no outer `<svg>`, so a sheet
 * can place many elements.
 */
export function renderSymbolBody(s: ElementSymbol, idPrefix = 'qet-'): { defs: string; body: string } {
  const paint = painter(idPrefix)
  const hatches = new Set<Hatch>()
  for (const p of s.primitives) {
    if (p.kind === 'line' || p.kind === 'rect' || p.kind === 'ellipse' || (p.kind === 'polygon' && p.closed)) {
      if (p.style.hatch) hatches.add(p.style.hatch)
    }
  }
  return {
    defs: [...hatches].map((h) => hatchPattern(h, idPrefix)).join(''),
    body: s.primitives.map((p) => drawPrimitive(p, paint)).join(''),
  }
}

/** Draws one element as an SVG document. The view box puts the hotspot at the origin. */
export function renderSvg(s: ElementSymbol, options: RenderOptions = {}): string {
  const { showTerminals = true, scale = 2, idPrefix = 'qet-' } = options
  const { defs, body } = renderSymbolBody(s, idPrefix)
  const out = defs ? [`<defs>${defs}</defs>`] : []
  out.push(body)
  if (showTerminals) {
    for (const t of s.terminals) out.push(`<circle cx="${f(t.x)}" cy="${f(t.y)}" r="1.5" fill="red"/>`)
  }
  const vb = `${f(-s.hotspotX)} ${f(-s.hotspotY)} ${f(s.width)} ${f(s.height)}`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${f(s.width * scale)}" height="${f(s.height * scale)}" stroke-linecap="square">${out.join('')}</svg>`
}

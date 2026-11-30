// The generic PLC I/O card symbols of IOloom.
// The QElectroTech collection has almost only cards from vendor catalogues. A course needs
// generic cards, with the channel on each terminal. P4 links each channel to a PLC variable.
// This file has no dependency on Node, Electron, or React.
import { readElmt } from '../qet/read-elmt'
import { renderSvg } from '../qet/render-svg'
import type { ListResult } from './api'
import { toEntry } from './library-index'

export type ChannelKind = 'DI' | 'DQ' | 'AI' | 'AQ'

export interface IoCard {
  /** The file name of the card in the library, with no extension. */
  key: string
  kind: ChannelKind
  channels: number
}

/** The folder of the cards in the IOloom library. */
export const IO_CARD_FOLDER = 'PLC cards'

export const IO_CARDS: readonly IoCard[] = [
  { key: 'digital-input-8', kind: 'DI', channels: 8 },
  { key: 'digital-input-16', kind: 'DI', channels: 16 },
  { key: 'digital-output-8', kind: 'DQ', channels: 8 },
  { key: 'digital-output-16', kind: 'DQ', channels: 16 },
  { key: 'analog-input-4', kind: 'AI', channels: 4 },
  { key: 'analog-output-2', kind: 'AQ', channels: 2 },
]

const KIND_NAMES: Record<ChannelKind, Record<string, string>> = {
  DI: { en: 'Digital input card', de: 'Digitale Eingabebaugruppe', fr: "Carte d'entrées TOR" },
  DQ: { en: 'Digital output card', de: 'Digitale Ausgabebaugruppe', fr: 'Carte de sorties TOR' },
  AI: { en: 'Analog input card', de: 'Analoge Eingabebaugruppe', fr: "Carte d'entrées analogiques" },
  AQ: { en: 'Analog output card', de: 'Analoge Ausgabebaugruppe', fr: 'Carte de sorties analogiques' },
}
const CHANNEL_WORD: Record<string, string> = { en: 'channels', de: 'Kanäle', fr: 'voies' }

/** The terminal name of a channel: the kind and the channel number from 0, for example "DI3". */
export const channelName = (kind: ChannelKind, n: number): string => `${kind}${n}`

/** The supply terminals of a card. A digital card has a supply and a common. An analog card has a common. */
export const supplyNames = (kind: ChannelKind): string[] => (kind === 'DI' || kind === 'DQ' ? ['L+', 'M'] : ['M'])

/** The terminal names of a card, from top to bottom. */
export const terminalNames = (card: IoCard): string[] => [
  ...Array.from({ length: card.channels }, (_, n) => channelName(card.kind, n)),
  ...supplyNames(card.kind),
]

// A fixed UUID from a text. The UUID of a card or a terminal must not change from one release
// to the next, because a schematic keeps it. FNV-1a of four texts gives the 128 bits.
export function stableUuid(text: string): string {
  const part = (seed: number): string => {
    const input = `${seed}:${text}`
    let h = 0x811c9dc5
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i)
      h = Math.imul(h, 0x01000193)
    }
    return (h >>> 0).toString(16).padStart(8, '0')
  }
  const hex = [1, 2, 3, 4].map(part).join('')
  return `{${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}}`
}

const PITCH = 20
const LEAD = 10
const BODY_WIDTH = 60
const HEADER = 20
// The space around the box, so that the box line is not cut at the edge of the element.
const MARGIN = 10

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * Gives the `.elmt` text of a card. The body is a box with a header. Each terminal is on the
 * left side, at the end of a short lead, with its name in the box. The hotspot is at the top
 * left corner of the box. All values are on the grid of 10 units of QElectroTech.
 */
export function ioCardXml(card: IoCard): string {
  const names = terminalNames(card)
  const height = HEADER + names.length * PITCH
  const style = 'line-style:normal;line-weight:normal;filling:none;color:black'
  const parts: string[] = [
    `<rect x="0" y="0" width="${BODY_WIDTH}" height="${height}" rx="0" ry="0" antialias="false" style="${style}"/>`,
    `<line x1="0" y1="${HEADER}" x2="${BODY_WIDTH}" y2="${HEADER}" antialias="false" style="${style}"/>`,
    `<text x="4" y="14" size="8" text="${esc(`${card.kind} ${card.channels}`)}" color="#000000" rotation="0"/>`,
  ]
  names.forEach((name, i) => {
    const y = HEADER + PITCH / 2 + i * PITCH
    parts.push(
      `<line x1="${-LEAD}" y1="${y}" x2="0" y2="${y}" antialias="false" style="${style}"/>`,
      `<text x="4" y="${y + 3}" size="7" text="${esc(name)}" color="#000000" rotation="0"/>`,
      `<terminal x="${-LEAD}" y="${y}" orientation="w" name="${esc(name)}" uuid="${stableUuid(`${card.key}/${name}`)}" type="Generic"/>`,
    )
  })
  const kindNames = KIND_NAMES[card.kind]
  const nameTags = Object.entries(kindNames)
    .map(([lang, n]) => `<name lang="${lang}">${esc(`${n}, ${card.channels} ${CHANNEL_WORD[lang]}`)}</name>`)
    .join('')
  return (
    `<definition version="0.100.0" type="element" link_type="simple" ` +
    `width="${BODY_WIDTH + LEAD + MARGIN}" height="${height + 2 * MARGIN}" hotspot_x="${LEAD}" hotspot_y="${MARGIN}">` +
    `<uuid uuid="${stableUuid(card.key)}"/><names>${nameTags}</names>` +
    `<informations>IOloom generic PLC I/O card. Terminal names: channel kind and number, from 0.</informations>` +
    `<description>${parts.join('')}</description></definition>`
  )
}

const cardId = (card: IoCard): string => `${IO_CARD_FOLDER}/${card.key}.elmt`

/** The IOloom symbol library. It holds the cards in memory, so it needs no files. */
export const ioloomLibrary = {
  list(): Promise<ListResult> {
    return Promise.resolve({ entries: IO_CARDS.map((c) => toEntry(cardId(c), readElmt(ioCardXml(c)))), errors: [] })
  },
  /** Gives the `.elmt` text of a symbol. */
  xml(id: string): Promise<string> {
    const card = IO_CARDS.find((c) => cardId(c) === id)
    if (!card) return Promise.reject(new Error(`"${id}" is not a symbol of the library.`))
    return Promise.resolve(ioCardXml(card))
  },
  async svg(id: string): Promise<string> {
    return renderSvg(readElmt(await ioloomLibrary.xml(id)), { showTerminals: false, scale: 1 })
  },
}

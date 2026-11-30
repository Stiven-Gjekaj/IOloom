import { readElmt } from '../../qet/read-elmt'
import { IO_CARD_FOLDER, IO_CARDS, ioCardXml, ioloomLibrary, stableUuid, terminalNames } from '../io-cards'

describe('the generic PLC I/O cards', () => {
  it.each(IO_CARDS.map((c) => [c.key, c] as const))(
    '%s reads as an element with one terminal for each channel and supply',
    (_k, card) => {
      const s = readElmt(ioCardXml(card))
      expect(s.unknown).toEqual([])
      expect(s.terminals.map((t) => t.name)).toEqual(terminalNames(card))
      expect(s.names.en).toContain(`${card.channels} channels`)
      // Each terminal is on the left edge of the element, inside its height.
      for (const t of s.terminals) {
        expect(t.x).toBe(-s.hotspotX)
        expect(t.orientation).toBe('w')
        expect(t.y).toBeGreaterThan(-s.hotspotY)
        expect(t.y).toBeLessThan(s.height - s.hotspotY)
      }
    },
  )

  it('gives the channel kind and number on each terminal', () => {
    const card = { key: 'x', kind: 'DQ' as const, channels: 3 }
    expect(terminalNames(card)).toEqual(['DQ0', 'DQ1', 'DQ2', 'L+', 'M'])
    expect(terminalNames({ key: 'y', kind: 'AI', channels: 2 })).toEqual(['AI0', 'AI1', 'M'])
  })

  it('gives a different UUID to each card and each terminal', () => {
    const uuids = IO_CARDS.flatMap((c) => {
      const s = readElmt(ioCardXml(c))
      return [s.uuid, ...s.terminals.map((t) => t.id)]
    })
    expect(new Set(uuids).size).toBe(uuids.length)
    for (const u of uuids) expect(u).toMatch(/^\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}$/)
  })

  it('keeps the same UUID for the same text', () => {
    // A schematic keeps these UUIDs, so a change of the function breaks old schematics.
    expect(stableUuid('digital-input-8')).toBe(stableUuid('digital-input-8'))
    expect(stableUuid('a')).toBe('{342479c9-8f00-9bd4-fa5e-85abfd3f960e}')
  })

  it('lists each card in its folder, and draws it', async () => {
    const r = await ioloomLibrary.list()
    expect(r.errors).toEqual([])
    expect(r.entries.map((e) => e.id)).toEqual(IO_CARDS.map((c) => `${IO_CARD_FOLDER}/${c.key}.elmt`))
    expect(await ioloomLibrary.svg(r.entries[0].id)).toMatch(/^<svg /)
    await expect(ioloomLibrary.svg('PLC cards/none.elmt')).rejects.toThrow('not a symbol')
  })
})

/**
 * The Albanian text must have the same keys as the English text, so that no
 * screen falls back to English without notice. A new English key fails this
 * test until it gets its Albanian text.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

import * as en from '../en'
import { LANGUAGES } from '../languages'
import * as sq from '../sq'

type Tree = { [key: string]: unknown }

/** Each leaf of a namespace, as a dotted path and its value. */
function leaves(tree: Tree, prefix = ''): Array<[string, unknown]> {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key
    return value !== null && typeof value === 'object' ? leaves(value as Tree, path) : [[path, value]]
  })
}

function leafMap(bundle: Record<string, unknown>): Map<string, unknown> {
  const map = new Map<string, unknown>()
  for (const [namespace, tree] of Object.entries(bundle)) {
    for (const [path, value] of leaves(tree as Tree)) map.set(`${namespace}:${path}`, value)
  }
  return map
}

/** The placeholders of a text, for example {{filePath}}, in sorted order. */
function placeholders(text: string): string[] {
  return (text.match(/\{\{\s*[\w.]+\s*\}\}/g) ?? []).map((p) => p.replace(/\s/g, '')).sort()
}

const enLeaves = leafMap(en)
const sqLeaves = leafMap(sq)

describe('the Albanian text', () => {
  it('is in the list of languages', () => {
    expect(LANGUAGES).toEqual(['en', 'sq'])
  })

  it('has the same namespaces as the English text', () => {
    expect(Object.keys(sq).sort()).toEqual(Object.keys(en).sort())
  })

  it('has each key of the English text', () => {
    const missing = [...enLeaves.keys()].filter((key) => !sqLeaves.has(key))
    expect(missing).toEqual([])
  })

  it('has no key that the English text does not have', () => {
    const extra = [...sqLeaves.keys()].filter((key) => !enLeaves.has(key))
    expect(extra).toEqual([])
  })

  it('keeps each value that is not a text, and gives each text a value', () => {
    const wrong: string[] = []
    for (const [key, enValue] of enLeaves) {
      const sqValue = sqLeaves.get(key)
      if (sqValue === undefined) continue
      if (typeof enValue === 'string') {
        if (typeof sqValue !== 'string' || sqValue.trim() === '') wrong.push(key)
      } else if (sqValue !== enValue) {
        wrong.push(key)
      }
    }
    expect(wrong).toEqual([])
  })

  it('keeps the placeholders of each text', () => {
    const wrong: string[] = []
    for (const [key, enValue] of enLeaves) {
      const sqValue = sqLeaves.get(key)
      if (typeof enValue !== 'string' || typeof sqValue !== 'string') continue
      if (placeholders(enValue).join() !== placeholders(sqValue).join()) wrong.push(key)
    }
    expect(wrong).toEqual([])
  })
})

describe('the Albanian term list', () => {
  const glossary = readFileSync(join(__dirname, '../../../../docs/glossary-sq.md'), 'utf8')
  // A table row: | English | Albanian | Note |. Any spaces around the cells.
  const rows = glossary
    .split('\n')
    .map((line) => line.match(/^\s*\|([^|]*)\|([^|]*)\|/))
    .filter((match): match is RegExpMatchArray => match !== null)
    .map((match) => [match[1].trim(), match[2].trim()] as const)
    .filter(([english, albanian]) => english !== '' && english !== 'English' && !/^-+$/.test(english) && albanian)
  const terms = new Map(rows.map(([english, albanian]) => [english.toLowerCase(), albanian]))

  it('has terms', () => {
    expect(terms.size).toBeGreaterThan(20)
    expect(terms.get('truth table')).toBe('Tabela e vërtetësisë')
  })

  it('is the translation of each text that is equal to a term', () => {
    const wrong: string[] = []
    for (const [key, enValue] of enLeaves) {
      if (typeof enValue !== 'string') continue
      const term = terms.get(enValue.trim().toLowerCase())
      const sqValue = sqLeaves.get(key)
      if (term === undefined || typeof sqValue !== 'string') continue
      if (sqValue.trim().toLowerCase() !== term.toLowerCase()) wrong.push(`${key}: "${sqValue}", term "${term}"`)
    }
    expect(wrong).toEqual([])
  })
})

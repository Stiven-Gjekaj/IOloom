import { beforeEach, describe, expect, it } from '@jest/globals'

import type { PLCDataType, PLCPou } from '../../../middleware/shared/ports/types'
import type { OpenPLCStore } from '../index'
import { createTestStore } from '../testing'

/** Adding a whole POU or data type from an exchange file (upstream issue 648). */
let store: OpenPLCStore

beforeEach(() => {
  store = createTestStore()
  store.getState().projectActions.setProject({
    meta: { name: 'test', type: 'plc-project', path: '' },
    data: {
      dataTypes: [],
      globalVariableLists: [],
      pous: [],
      configurations: { resource: { tasks: [], instances: [], globalVariables: [] } },
      servers: [],
      remoteDevices: [],
      libraries: [],
    },
  })
})

const scale: PLCPou = {
  name: 'DoubleIt',
  pouType: 'function',
  interface: {
    returnType: 'INT',
    variables: [
      { name: 'x', class: 'input', type: { definition: 'base-type', value: 'INT' }, location: '', documentation: '' },
    ],
  },
  body: { language: 'st', value: 'DoubleIt := x * 2;' },
  documentation: 'Doubles a value',
}

describe('pouActions.add', () => {
  it('adds the POU with its interface, its body, and its comment, as an unsaved file and a library block', () => {
    expect(store.getState().pouActions.add(scale)).toEqual({ ok: true })

    const pou = store.getState().project.data.pous.find((p) => p.name === 'DoubleIt')
    expect(pou).toMatchObject({ pouType: 'function', body: scale.body, documentation: 'Doubles a value' })
    expect(pou?.interface?.returnType).toBe('INT')
    expect(pou?.interface?.variables.map((v) => v.name)).toEqual(['x'])
    expect(store.getState().files['DoubleIt']).toBeDefined()
    expect(store.getState().libraries.user.some((l) => l.name === 'DoubleIt')).toBe(true)
  })

  it('adds the flow of a ladder POU, named after the POU', () => {
    const ladder: PLCPou = {
      name: 'Rungs',
      pouType: 'program',
      interface: { variables: [] },
      body: { language: 'ld', value: { name: 'other', rungs: [] } },
      documentation: '',
    }
    expect(store.getState().pouActions.add(ladder)).toEqual({ ok: true })
    expect(store.getState().ladderFlows.map((f) => f.name)).toContain('Rungs')
  })

  it('refuses a name that the project has', () => {
    store.getState().pouActions.add(scale)
    const second = store.getState().pouActions.add(scale)
    expect(second.ok).toBe(false)
    expect(store.getState().project.data.pous.filter((p) => p.name === 'DoubleIt')).toHaveLength(1)
  })
})

describe('datatypeActions.add', () => {
  it('adds the data type with its values', () => {
    const unit: PLCDataType = { name: 'Unit', derivation: 'enumerated', values: [{ description: 'Litre' }] }
    expect(store.getState().datatypeActions.add(unit)).toEqual({ ok: true })
    expect(store.getState().project.data.dataTypes).toEqual([unit])
    expect(store.getState().files['Unit']).toBeDefined()
  })
})

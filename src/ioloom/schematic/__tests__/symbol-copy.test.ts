import { isSchematicPath } from '../../project/schematic-folder'
import { symbolPath } from '../../model/schematic'
import { schematicCopyId } from '../symbol-copy'

describe('the ID of a symbol copy', () => {
  it('keeps the file name, and is a safe file name', () => {
    const id = schematicCopyId('qet/10_electric/01 coils/bobine (1).elmt')
    expect(id).toMatch(/^bobine__1_-[0-9a-f]{8}$/)
    expect(isSchematicPath(symbolPath(id))).toBe(true)
  })

  it('gives different IDs to two paths with the same file name', () => {
    expect(schematicCopyId('qet/a/coil.elmt')).not.toBe(schematicCopyId('user/coil.elmt'))
    expect(schematicCopyId('user/coil.elmt')).toBe(schematicCopyId('user/coil.elmt'))
  })
})

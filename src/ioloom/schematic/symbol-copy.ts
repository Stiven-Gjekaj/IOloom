// The ID of the project copy of a library symbol. This file has no dependency on Node, Electron, or React.

// FNV-1a, 32 bits, as hex. It keeps two library paths apart that give the same file name.
function hash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/**
 * Gives the ID of the project copy of a symbol from its ID in the library. The ID is also the
 * name of its file in `ioloom/symbols/`, so it has only letters, digits, "_", and "-".
 */
export function schematicCopyId(libraryId: string): string {
  const name = (libraryId.split('/').pop() ?? libraryId).replace(/\.elmt$/i, '').replace(/[^A-Za-z0-9_-]/g, '_')
  return `${name.slice(0, 60)}-${hash(libraryId)}`
}

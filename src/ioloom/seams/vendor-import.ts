/**
 * The import of vendor files (roadmap P16): a Rockwell L5X file or a Siemens SimaticML file
 * gives POUs and data types, as a PLCopen XML file does. File > Import POUs and Data Types
 * calls this seam first. For any other file it returns null, and the upstream reader runs.
 */
import type { PLCDataType, PLCPou } from '../../middleware/shared/ports/types'
import { l5xToElements } from './l5x-import'
import { isSimaticMl, simaticMlToElements } from './simaticml-import'

export type VendorElements = { pous: PLCPou[]; dataTypes: PLCDataType[]; warnings: string[] }

/** Reads an L5X or a SimaticML file. Returns null when the file is neither of the two. */
export function vendorElementsFromFile(fileName: string, content: string): VendorElements | null {
  if (/\.l5x$/i.test(fileName)) return l5xToElements(content)
  if (/\.xml$/i.test(fileName) && isSimaticMl(content)) return simaticMlToElements(content)
  return null
}

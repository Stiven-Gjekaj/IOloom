// Seam: the symbol library panel of the explorer. A pick places the symbol on the schematic.
import type { ReactElement } from 'react'
import { useTranslation } from 'react-i18next'

import { useOpenPLCStoreApi } from '../../frontend/store'
import type { SymbolEntry } from '../library/library-index'
import { SymbolLibrary } from '../library/symbol-library'
import { schematicStore } from '../schematic/store'
import { schematicCopyId } from '../schematic/symbol-copy'
import { openSchematicTab } from './schematic-project'
import type {} from './symbol-library-preload'

const button =
  'rounded-md px-2 py-1 font-caption text-xs font-medium text-brand hover:bg-neutral-100 dark:hover:bg-neutral-850'

/** Shows the library browser. It shows nothing if the IOloom API is not there. */
export function SymbolLibraryPanel(): ReactElement | null {
  const store = useOpenPLCStoreApi()
  const { t, i18n } = useTranslation('ioloom')
  const api = window.ioloom?.symbols
  if (!api) return null
  // The names of the symbols follow the language of the interface, and fall back to English.
  const lang = i18n.language || 'en'

  const pick = async (entry: SymbolEntry) => {
    try {
      const xml = await api.xml(entry.id)
      openSchematicTab(store)
      schematicStore.getState().ensureSheet()
      schematicStore.getState().startPlacing({
        symbol: { id: schematicCopyId(entry.id), source: { library: entry.id, uuid: entry.uuid }, xml },
        englishName: entry.names.en || Object.values(entry.names)[0] || entry.id,
      })
    } catch (e) {
      schematicStore.getState().setMessage(`The symbol did not load. ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  return (
    <div className='flex h-full w-full flex-col overflow-hidden'>
      <div className='px-1 pt-1'>
        <button type='button' className={button} onClick={() => openSchematicTab(store)}>
          {t('symbols.openSchematic')}
        </button>
      </div>
      <div className='min-h-0 flex-1'>
        <SymbolLibrary api={api} lang={lang} onPick={(e) => void pick(e)} />
      </div>
    </div>
  )
}

// Seam: the cross-reference under a contact or a coil of a ladder rung. It shows where the device
// of the variable is in the schematic, for example "-S1 /3.4". A click opens the schematic there.
import type { ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'

import { useOpenPLCStoreApi } from '../../frontend/store'
import { schematicStore } from '../schematic/store'
import { signalDeviceId, signalNamed, variableReference } from '../schematic/xref'
import { openSchematicTab } from './schematic-project'

export function SignalCrossReference({ name }: { name: string }): ReactElement | null {
  const store = useOpenPLCStoreApi()
  const { t } = useTranslation('ioloom')
  const text = useStore(schematicStore, (s) => (name ? variableReference(s.history.present, name) : null))
  if (!text) return null
  const show = () => {
    const g = signalNamed(schematicStore.getState().history.present, name)
    const deviceId = g && signalDeviceId(g)
    if (!deviceId) return
    openSchematicTab(store)
    schematicStore.getState().showDevice(deviceId)
  }
  return (
    <button
      type='button'
      data-cross-reference={name}
      title={t('xref.show')}
      className='nodrag nopan absolute left-1/2 top-full z-10 mt-0.5 -translate-x-1/2 whitespace-nowrap font-caption text-[9px] leading-3 text-brand hover:underline'
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        show()
      }}
    >
      {text}
    </button>
  )
}

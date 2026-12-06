// The live value of a signal and its force buttons, while a debug session runs. The device
// properties and the signal table show it. It uses only React and the stores.
import { type ReactElement, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'

import type { Signal } from '../model/schematic'
import { type LiveHost, liveKey, liveText, liveView } from './live'

const button =
  'rounded px-1.5 py-0.5 font-caption text-[10px] font-medium text-neutral-1000 hover:bg-neutral-100 disabled:opacity-40 dark:text-neutral-50 dark:hover:bg-neutral-850'
const input =
  'h-5 w-16 rounded border border-neutral-300 bg-transparent px-1 font-caption text-[10px] text-neutral-1000 focus:border-brand focus:outline-none dark:border-neutral-700 dark:text-neutral-50'

/** The live value of a signal and its force buttons. Shows nothing when no debug session runs. */
export function LiveForce({ signal, host }: { signal: Signal; host?: LiveHost }): ReactElement | null {
  const { t } = useTranslation('ioloom')
  const live = useStore(liveView)
  const [text, setText] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  if (!live.online) return null
  const value = live.values.get(liveKey(signal.name))
  const run = async (action: Promise<string | null> | undefined) => {
    if (!action) return
    setMessage(await action)
  }
  const force = (v: string) => void run(host?.force(signal.name, v))
  return (
    <div className='flex flex-wrap items-center gap-1 font-caption text-[10px]' data-live-signal={signal.name}>
      <span
        aria-label={t('live.valueOf', { name: signal.name })}
        className={value?.forced ? 'font-medium text-blue-500' : 'font-medium text-green-600'}
      >
        {value ? liveText(signal, value.value) : '?'}
        {value?.forced ? ` (${t('live.forced')})` : ''}
      </span>
      {host &&
        (signal.dataType === 'BOOL' ? (
          <>
            <button type='button' className={button} onClick={() => force('TRUE')}>
              {t('live.forceTrue')}
            </button>
            <button type='button' className={button} onClick={() => force('FALSE')}>
              {t('live.forceFalse')}
            </button>
          </>
        ) : (
          <>
            <input
              aria-label={t('live.forceValueOf', { name: signal.name })}
              className={input}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && text.trim() !== '' && force(text.trim())}
            />
            <button type='button' className={button} disabled={text.trim() === ''} onClick={() => force(text.trim())}>
              {t('live.force')}
            </button>
          </>
        ))}
      {host && (
        <button
          type='button'
          className={button}
          disabled={!value?.forced}
          onClick={() => void run(host.release(signal.name))}
        >
          {t('live.release')}
        </button>
      )}
      {message && (
        <span role='alert' className='text-red-500'>
          {message}
        </span>
      )}
    </div>
  )
}

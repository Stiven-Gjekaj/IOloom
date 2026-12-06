// The analog inputs window of a debug session (roadmap P14). Each variable at an input word such as
// %IW1 gets a slider. The slider forces the raw value through the debugger. When the user gives a
// range, the window shows the value of the process next to the raw value, for example
// 12000 raw = 8.00 barg. A seam gives the inputs and the force functions.
import { type ReactElement, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { type AnalogInput, type AnalogScale, clampRaw, parseScale, scaledText, sliderLimits } from './analog'

export interface AnalogScaleFields {
  rawLow: string
  rawHigh: string
  low: string
  high: string
  unit: string
}

export const EMPTY_SCALE: AnalogScaleFields = { rawLow: '', rawHigh: '', low: '', high: '', unit: '' }

export interface AnalogPanelProps {
  inputs: AnalogInput[]
  /** The value that the debugger reads now, by debug key, when the debugger watches the variable. */
  values: ReadonlyMap<string, string>
  /** The keys that the debugger forces now. */
  forced: ReadonlySet<string>
  /** Forces the raw value. Gives an error text, or null. */
  onForce: (input: AnalogInput, raw: number) => Promise<string | null>
  /** Ends the force. Gives an error text, or null. */
  onRelease: (input: AnalogInput) => Promise<string | null>
  /** The scale fields of each input, by debug key. */
  scales: Readonly<Record<string, AnalogScaleFields>>
  onScaleChange: (input: AnalogInput, fields: AnalogScaleFields) => void
}

const field =
  'h-5 w-16 rounded border border-neutral-300 bg-transparent px-1 font-caption text-[10px] focus:border-brand focus:outline-none dark:border-neutral-700'
const button =
  'rounded px-1.5 py-0.5 font-caption text-[10px] font-medium hover:bg-neutral-100 disabled:opacity-40 dark:hover:bg-neutral-850'

export function AnalogPanel(props: AnalogPanelProps): ReactElement | null {
  const { t } = useTranslation('ioloom')
  if (props.inputs.length === 0) return null
  return (
    <section
      aria-label={t('analog.title')}
      className='flex flex-col gap-1 rounded-lg border-[0.75px] border-neutral-200 p-2 text-neutral-1000 dark:border-neutral-800 dark:text-neutral-50'
    >
      <h3 className='font-caption text-xs font-medium'>{t('analog.title')}</h3>
      {props.inputs.map((input) => (
        <AnalogRow key={input.key} input={input} {...props} />
      ))}
    </section>
  )
}

function AnalogRow({
  input,
  values,
  forced,
  onForce,
  onRelease,
  scales,
  onScaleChange,
}: AnalogPanelProps & { input: AnalogInput }): ReactElement {
  const { t } = useTranslation('ioloom')
  const [low, high] = sliderLimits(input.type)
  const live = values.get(input.key)
  const liveNumber = live !== undefined && live.trim() !== '' ? Number(live) : NaN
  const [raw, setRaw] = useState<number>(Number.isFinite(liveNumber) ? clampRaw(liveNumber, input.type) : low)
  const [message, setMessage] = useState<string | null>(null)
  const fields = scales[input.key] ?? EMPTY_SCALE
  const scale: AnalogScale | null = parseScale(fields)
  const isForced = forced.has(input.key)

  // One force at a time: while one is on its way, a slider move keeps only the newest value.
  const busy = useRef(false)
  const pending = useRef<number | null>(null)
  const force = async (value: number) => {
    const next = clampRaw(value, input.type)
    setRaw(next)
    if (busy.current) {
      pending.current = next
      return
    }
    busy.current = true
    let send: number | null = next
    while (send !== null) {
      pending.current = null
      setMessage(await onForce(input, send))
      send = pending.current
    }
    busy.current = false
  }
  const setField = (name: keyof AnalogScaleFields, value: string) => onScaleChange(input, { ...fields, [name]: value })

  return (
    <div
      className='flex flex-col gap-1 border-t border-neutral-100 pt-1 first-of-type:border-t-0 dark:border-neutral-850'
      data-analog-input={input.name}
    >
      <div className='flex flex-wrap items-center gap-2 font-caption text-[10px]'>
        <span className='font-medium'>
          {input.name} ({input.location}, {input.type})
        </span>
        <input
          type='range'
          aria-label={t('analog.slider', { name: input.name })}
          min={low}
          max={high}
          step={1}
          value={raw}
          className='w-48 accent-brand'
          onChange={(event) => void force(Number(event.target.value))}
        />
        <input
          type='number'
          aria-label={t('analog.raw', { name: input.name })}
          className={field}
          min={low}
          max={high}
          value={raw}
          onChange={(event) => void force(Number(event.target.value))}
        />
        <span data-analog-scaled className='min-w-16 font-medium text-green-600'>
          {scale ? `= ${scaledText(raw, scale)}` : ''}
        </span>
        {isForced && <span className='text-blue-500'>{t('analog.forced')}</span>}
        <button
          type='button'
          className={button}
          disabled={!isForced}
          onClick={() => void onRelease(input).then(setMessage)}
        >
          {t('analog.release')}
        </button>
        {message && (
          <span role='alert' className='text-red-500'>
            {message}
          </span>
        )}
      </div>
      <div className='flex flex-wrap items-center gap-1 font-caption text-[10px] text-neutral-500'>
        <span>{t('analog.range')}</span>
        <input
          aria-label={t('analog.rawLow', { name: input.name })}
          className={field}
          placeholder='4000'
          value={fields.rawLow}
          onChange={(event) => setField('rawLow', event.target.value)}
        />
        <span>..</span>
        <input
          aria-label={t('analog.rawHigh', { name: input.name })}
          className={field}
          placeholder='20000'
          value={fields.rawHigh}
          onChange={(event) => setField('rawHigh', event.target.value)}
        />
        <span>=</span>
        <input
          aria-label={t('analog.low', { name: input.name })}
          className={field}
          placeholder='0'
          value={fields.low}
          onChange={(event) => setField('low', event.target.value)}
        />
        <span>..</span>
        <input
          aria-label={t('analog.high', { name: input.name })}
          className={field}
          placeholder='16'
          value={fields.high}
          onChange={(event) => setField('high', event.target.value)}
        />
        <input
          aria-label={t('analog.unit', { name: input.name })}
          className={field}
          placeholder='bar'
          value={fields.unit}
          onChange={(event) => setField('unit', event.target.value)}
        />
      </div>
    </div>
  )
}

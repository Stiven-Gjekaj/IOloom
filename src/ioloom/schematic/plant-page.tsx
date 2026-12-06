// The Plant page of the schematic editor: the tanks of the plant model, their links to devices,
// their live levels, and the faults of the exercise. It uses only React and the stores.
import { type ReactElement, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'

import { demandFlow, levelPercent, newTank } from '../model/plant'
import type { Demand, Schematic, Tank } from '../model/schematic'
import type { SchematicHost } from './host'
import { liveView } from './live'
import { clearFaults, faultText, plantView, powerCycle, removeFault, resetLevels } from './plant-run'
import { schematicStore } from './store'

const button =
  'rounded px-2 py-1 font-caption text-xs font-medium text-neutral-1000 hover:bg-neutral-100 disabled:opacity-40 dark:text-neutral-50 dark:hover:bg-neutral-850'
const input =
  'h-6 rounded border border-neutral-300 bg-transparent px-1 font-caption text-xs text-neutral-1000 focus:border-brand focus:outline-none dark:border-neutral-700 dark:text-neutral-50'
const labelText = 'flex flex-col gap-0.5 font-caption text-[10px] text-neutral-500'

const setTank = (id: string, f: (t: Tank) => Tank): void =>
  schematicStore.getState().apply((s) => ({ ...s, tanks: s.tanks.map((t) => (t.id === id ? f(t) : t)) }))

/**
 * A number field that commits a finite number on Enter or on blur, and goes back on a bad value.
 * The number is min or more, more than `above`, and less than `below`.
 */
function NumberField({
  label,
  value,
  min,
  above,
  below,
  onCommit,
}: {
  label: string
  value: number
  min: number
  above?: number
  below?: number
  onCommit: (v: number) => void
}): ReactElement {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = () => {
    const v = Number(text)
    const inRange = v >= min && (above === undefined || v > above) && (below === undefined || v < below)
    if (text.trim() !== '' && Number.isFinite(v) && inRange) onCommit(v)
    else setText(String(value))
  }
  return (
    <label className={labelText}>
      {label}
      <input
        aria-label={label}
        className={`${input} w-24`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          e.stopPropagation()
        }}
      />
    </label>
  )
}

function DeviceSelect({
  label,
  schematic,
  value,
  onChange,
}: {
  label: string
  schematic: Schematic
  value: string | undefined
  onChange: (deviceId: string | undefined) => void
}): ReactElement {
  const { t: tr } = useTranslation('ioloom')
  return (
    <label className={labelText}>
      {label}
      <select
        aria-label={label}
        className={`${input} w-40`}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
      >
        <option value=''>{tr('plant.none')}</option>
        {schematic.devices.map((d) => (
          <option key={d.id} value={d.id}>
            {d.designation}
            {d.description ? ` ${d.description}` : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * A list of devices: one select for each device, and an empty select that adds one more. None
 * removes the device from the list.
 */
function DeviceList({
  label,
  schematic,
  value,
  onChange,
}: {
  label: string
  schematic: Schematic
  value: string[]
  onChange: (deviceIds: string[]) => void
}): ReactElement {
  return (
    <>
      {[...value, undefined].map((deviceId, i) => (
        <DeviceSelect
          key={i}
          label={i === 0 ? label : `${label} ${i + 1}`}
          schematic={schematic}
          value={deviceId}
          onChange={(id) => {
            if (deviceId === undefined) {
              if (id) onChange([...value, id])
            } else onChange(id ? value.map((x, k) => (k === i ? id : x)) : value.filter((_, k) => k !== i))
          }}
        />
      ))}
    </>
  )
}

/**
 * The demand of a tank: steps of a flow out that no PLC output drives. The teacher can change it
 * while the plant runs, and the next step of the plant uses it.
 */
function DemandEditor({ tank: t, set }: { tank: Tank; set: (f: (x: Tank) => Tank) => void }): ReactElement {
  const { t: tr } = useTranslation('ioloom')
  const time = useStore(plantView, (v) => v.time)
  const steps = t.demand?.steps ?? []
  const setDemand = (f: (d: Demand) => Demand | undefined) =>
    set((x) => {
      const next = f(x.demand ?? { steps: [], repeat: 0 })
      const y = { ...x }
      if (next && next.steps.length > 0) y.demand = next
      else delete y.demand
      return y
    })
  return (
    <div className='flex w-full flex-col gap-1' aria-label={tr('plant.demandOf', { name: t.name })} role='group'>
      <p className='font-caption text-[10px] font-medium'>
        {tr('plant.demandNow')} <span data-testid={`demand-${t.name}`}>{demandFlow(t.demand, time)}</span> l/s
      </p>
      {steps.map((step, i) => (
        <div key={i} className='flex items-end gap-2'>
          <NumberField
            label={tr('plant.demandFrom', { number: i + 1 })}
            value={step.from}
            min={0}
            onCommit={(v) =>
              setDemand((d) => ({ ...d, steps: d.steps.map((y, k) => (k === i ? { ...y, from: v } : y)) }))
            }
          />
          <NumberField
            label={tr('plant.demandFlow', { number: i + 1 })}
            value={step.flow}
            min={0}
            onCommit={(v) =>
              setDemand((d) => ({ ...d, steps: d.steps.map((y, k) => (k === i ? { ...y, flow: v } : y)) }))
            }
          />
          <button
            type='button'
            className={button}
            onClick={() => setDemand((d) => ({ ...d, steps: d.steps.filter((_, k) => k !== i) }))}
          >
            {tr('plant.removeStep', { number: i + 1 })}
          </button>
        </div>
      ))}
      <div className='flex items-end gap-2'>
        <button
          type='button'
          className={button}
          onClick={() =>
            setDemand((d) => ({
              ...d,
              steps: [
                ...d.steps,
                { from: d.steps.length === 0 ? 0 : Math.max(...d.steps.map((x) => x.from)) + 60, flow: 0 },
              ],
            }))
          }
        >
          {tr('plant.addDemandStep')}
        </button>
        {steps.length > 0 && (
          <NumberField
            label={tr('plant.repeat')}
            value={t.demand?.repeat ?? 0}
            min={0}
            onCommit={(v) => setDemand((d) => ({ ...d, repeat: v }))}
          />
        )}
      </div>
    </div>
  )
}

/** The feedback signals of a tank: each input device gives TRUE while the plant runs its device. */
function FeedbackEditor({
  tank: t,
  schematic,
  set,
}: {
  tank: Tank
  schematic: Schematic
  set: (f: (x: Tank) => Tank) => void
}): ReactElement {
  const { t: tr } = useTranslation('ioloom')
  const feedbacks = t.feedbacks ?? []
  const setFeedbacks = (f: (list: NonNullable<Tank['feedbacks']>) => NonNullable<Tank['feedbacks']>) =>
    set((x) => {
      const list = f(x.feedbacks ?? [])
      const y: Tank = { ...x, feedbacks: list }
      if (list.length === 0) delete y.feedbacks
      return y
    })
  const devices = [...t.fillDeviceIds, ...t.drainDeviceIds]
  return (
    <div className='flex w-full flex-col gap-1'>
      <p className='font-caption text-[10px] font-medium'>Feedback signals (TRUE while the plant runs the device)</p>
      {feedbacks.map((fb, i) => (
        <div key={i} className='flex items-end gap-2'>
          <DeviceSelect
            label={tr('plant.feedback', { number: i + 1 })}
            schematic={schematic}
            value={fb.deviceId}
            onChange={(id) =>
              setFeedbacks((list) =>
                id ? list.map((y, k) => (k === i ? { ...y, deviceId: id } : y)) : list.filter((_, k) => k !== i),
              )
            }
          />
          <DeviceSelect
            label={tr('plant.feedbackOf', { number: i + 1 })}
            schematic={schematic}
            value={fb.of}
            onChange={(id) =>
              setFeedbacks((list) =>
                id ? list.map((y, k) => (k === i ? { ...y, of: id } : y)) : list.filter((_, k) => k !== i),
              )
            }
          />
        </div>
      ))}
      <button
        type='button'
        className={`${button} self-start`}
        disabled={schematic.devices.length === 0}
        onClick={() =>
          setFeedbacks((list) => [
            ...list,
            {
              deviceId: schematic.devices[0].id,
              of: devices[list.length % Math.max(1, devices.length)] ?? schematic.devices[0].id,
            },
          ])
        }
      >
        {tr('plant.addFeedback')}
      </button>
    </div>
  )
}

function TankCard({ tank: t, schematic }: { tank: Tank; schematic: Schematic }): ReactElement {
  const { t: tr } = useTranslation('ioloom')
  const level = useStore(plantView, (v) => v.levels.get(t.id))
  const litres = level ?? t.initial
  const percent = Math.round(levelPercent(t, litres))
  const set = (f: (x: Tank) => Tank) => setTank(t.id, f)
  // A default value stays out of the file, so the file of a plain switch does not change.
  const setSwitch = (i: number, change: { below?: boolean; contact?: 'NO' | 'NC' }) =>
    set((x) => ({
      ...x,
      switches: x.switches.map((y, k) => {
        if (k !== i) return y
        const next = { ...y, ...change }
        if (!next.below) delete next.below
        if (next.contact !== 'NC') delete next.contact
        return next
      }),
    }))
  return (
    <section
      aria-label={tr('plant.tankNamed', { name: t.name })}
      className='flex gap-4 border-b border-neutral-200 p-3 dark:border-neutral-800'
    >
      <div className='flex w-24 flex-col items-center gap-1'>
        <div
          role='meter'
          aria-label={tr('plant.levelOf', { name: t.name })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className='relative h-32 w-16 overflow-hidden rounded-b border-2 border-t-0 border-neutral-500'
        >
          <div className='absolute bottom-0 w-full bg-sky-500/70' style={{ height: `${percent}%` }} />
          {t.switches.map((sw, i) => (
            <div
              key={i}
              className='absolute w-full border-t border-dashed border-orange-500'
              style={{ bottom: `${Math.min(100, Math.max(0, sw.at))}%` }}
            />
          ))}
        </div>
        <span className='font-caption text-[10px]' data-testid={`level-${t.name}`}>
          {Math.round(litres)} l ({percent} %)
        </span>
      </div>
      <div className='flex flex-1 flex-wrap content-start gap-2'>
        <label className={labelText}>
          {tr('plant.name')}
          <input
            aria-label={tr('plant.tankName')}
            className={`${input} w-32`}
            defaultValue={t.name}
            onBlur={(e) => e.target.value.trim() !== '' && set((x) => ({ ...x, name: e.target.value.trim() }))}
          />
        </label>
        <NumberField
          label={tr('plant.capacity')}
          value={t.capacity}
          min={1}
          onCommit={(v) => set((x) => ({ ...x, capacity: v }))}
        />
        <NumberField
          label={tr('plant.initial')}
          value={t.initial}
          min={0}
          onCommit={(v) => set((x) => ({ ...x, initial: Math.min(v, x.capacity) }))}
        />
        <NumberField
          label={tr('plant.fillRate')}
          value={t.fillRate}
          min={0}
          onCommit={(v) => set((x) => ({ ...x, fillRate: v }))}
        />
        <NumberField
          label={tr('plant.drainRate')}
          value={t.drainRate}
          min={0}
          onCommit={(v) => set((x) => ({ ...x, drainRate: v }))}
        />
        <DeviceList
          label={tr('plant.fillDevice')}
          schematic={schematic}
          value={t.fillDeviceIds}
          onChange={(ids) => set((x) => ({ ...x, fillDeviceIds: ids }))}
        />
        <DeviceList
          label={tr('plant.drainDevice')}
          schematic={schematic}
          value={t.drainDeviceIds}
          onChange={(ids) => set((x) => ({ ...x, drainDeviceIds: ids }))}
        />
        <DemandEditor tank={t} set={set} />
        <DeviceList
          label={tr('plant.flowSwitch')}
          schematic={schematic}
          value={t.flowSwitchIds ?? []}
          onChange={(ids) =>
            set((x) => {
              const y: Tank = { ...x, flowSwitchIds: ids }
              if (ids.length === 0) delete y.flowSwitchIds
              return y
            })
          }
        />
        <FeedbackEditor tank={t} schematic={schematic} set={set} />
        <DeviceSelect
          label={tr('plant.transmitter')}
          schematic={schematic}
          value={t.transmitter?.deviceId}
          onChange={(id) =>
            set((x) => ({
              ...x,
              transmitter: id ? { ...x.transmitter, deviceId: id, max: x.transmitter?.max ?? 27648 } : undefined,
            }))
          }
        />
        {t.transmitter && (
          <NumberField
            label={tr('plant.transmitterMin')}
            value={t.transmitter.min ?? 0}
            min={0}
            below={t.transmitter.max}
            onCommit={(v) =>
              set((x) => {
                if (!x.transmitter) return x
                const { min: _old, ...rest } = x.transmitter
                // A value of 0 stays out of the file, so the file of a plain transmitter does not change.
                return { ...x, transmitter: v === 0 ? rest : { ...rest, min: v } }
              })
            }
          />
        )}
        {t.transmitter && (
          <NumberField
            label={tr('plant.transmitterMax')}
            value={t.transmitter.max}
            min={1}
            above={t.transmitter.min ?? 0}
            onCommit={(v) => set((x) => ({ ...x, transmitter: x.transmitter && { ...x.transmitter, max: v } }))}
          />
        )}
        <div className='flex w-full flex-col gap-1'>
          <p className='font-caption text-[10px] font-medium'>Level switches</p>
          {t.switches.map((sw, i) => (
            <div key={i} className='flex items-end gap-2'>
              <DeviceSelect
                label={tr('plant.switch', { number: i + 1 })}
                schematic={schematic}
                value={sw.deviceId}
                onChange={(id) =>
                  set((x) => ({
                    ...x,
                    switches: id
                      ? x.switches.map((y, k) => (k === i ? { ...y, deviceId: id } : y))
                      : x.switches.filter((_, k) => k !== i),
                  }))
                }
              />
              <NumberField
                label={tr('plant.switchLevel', { number: i + 1 })}
                value={sw.at}
                min={0}
                onCommit={(v) =>
                  set((x) => ({ ...x, switches: x.switches.map((y, k) => (k === i ? { ...y, at: v } : y)) }))
                }
              />
              <label className={labelText}>
                {tr('plant.switchOperates', { number: i + 1 })}
                <select
                  aria-label={tr('plant.switchOperates', { number: i + 1 })}
                  className={`${input} w-28`}
                  value={sw.below ? 'below' : 'above'}
                  onChange={(e) => setSwitch(i, { below: e.target.value === 'below' })}
                >
                  <option value='above'>{tr('plant.above')}</option>
                  <option value='below'>{tr('plant.below')}</option>
                </select>
              </label>
              <label className={labelText}>
                {tr('plant.switchContact', { number: i + 1 })}
                <select
                  aria-label={tr('plant.switchContact', { number: i + 1 })}
                  className={`${input} w-36`}
                  value={sw.contact ?? 'NO'}
                  onChange={(e) => setSwitch(i, { contact: e.target.value === 'NC' ? 'NC' : 'NO' })}
                >
                  <option value='NO'>{tr('plant.normallyOpen')}</option>
                  <option value='NC'>{tr('plant.normallyClosed')}</option>
                </select>
              </label>
            </div>
          ))}
          <div className='flex gap-1'>
            <button
              type='button'
              className={button}
              disabled={schematic.devices.length === 0}
              onClick={() =>
                set((x) => ({ ...x, switches: [...x.switches, { deviceId: schematic.devices[0].id, at: 50 }] }))
              }
            >
              {tr('plant.addSwitch')}
            </button>
            <button
              type='button'
              className={`${button} text-red-500`}
              onClick={() =>
                schematicStore.getState().apply((s) => ({ ...s, tanks: s.tanks.filter((x) => x.id !== t.id) }))
              }
            >
              {tr('plant.deleteTank')}
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}

/** The Plant page: the tanks and the faults. */
export function PlantPage({ host }: { host?: SchematicHost }): ReactElement {
  const { t: tr } = useTranslation('ioloom')
  const schematic = useStore(schematicStore, (x) => x.history.present)
  const plant = useStore(plantView)
  const online = useStore(liveView, (v) => v.online)
  const run = host?.powerCycle
  return (
    <div className='flex min-h-0 flex-1 flex-col text-neutral-1000 dark:text-neutral-50'>
      <div className='flex items-center gap-1 border-b border-neutral-200 px-2 py-1 dark:border-neutral-800'>
        <button
          type='button'
          className={button}
          onClick={() =>
            schematicStore
              .getState()
              .apply((s) => ({ ...s, tanks: [...s.tanks, newTank(`Tank ${s.tanks.length + 1}`)] }))
          }
        >
          {tr('plant.addTank')}
        </button>
        <button type='button' className={button} onClick={resetLevels}>
          {tr('plant.resetLevels')}
        </button>
        {run && (
          <button
            type='button'
            className={button}
            disabled={!online}
            title={tr('plant.powerCycleHelp')}
            onClick={() => void powerCycle(run)}
          >
            {tr('plant.powerCycle')}
          </button>
        )}
        <span
          role='status'
          aria-label={tr('plant.state')}
          className='ml-auto font-caption text-[10px] text-neutral-500'
        >
          {plant.running ? tr('plant.running') : tr('plant.idle')}
          {plant.message ? ` ${plant.message}` : ''}
        </span>
      </div>
      <div className='min-h-0 flex-1 overflow-auto'>
        {schematic.tanks.map((t) => (
          <TankCard key={t.id} tank={t} schematic={schematic} />
        ))}
        {schematic.tanks.length === 0 && (
          <p className='p-4 font-caption text-xs text-neutral-500'>{tr('plant.noTanks')}</p>
        )}
        <section aria-label={tr('plant.faults')} className='flex flex-col gap-1 p-3'>
          <div className='flex items-center gap-2'>
            <p className='font-caption text-xs font-medium'>{tr('plant.faults')}</p>
            <button type='button' className={button} disabled={plant.faults.length === 0} onClick={clearFaults}>
              {tr('plant.clearAll')}
            </button>
          </div>
          {plant.faults.length === 0 && (
            <p className='font-caption text-[10px] text-neutral-500'>{tr('plant.noFaults')}</p>
          )}
          {plant.faults.map((f, i) => (
            <div key={i} className='flex items-center gap-2 font-caption text-xs'>
              <span className='text-red-500'>{faultText(schematic, f)}</span>
              <button type='button' className={button} onClick={() => removeFault(f)}>
                {tr('plant.clear')}
              </button>
            </div>
          ))}
        </section>
      </div>
    </div>
  )
}

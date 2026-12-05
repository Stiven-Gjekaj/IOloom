import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { isSfcIdentifier } from '../../../../../../../middleware/shared/utils/sfc/analyze'
import {
  SFC_MAX_BRANCHES,
  SFC_MIN_BRANCHES,
  SFC_QUALIFIERS,
  SFC_TIMED_QUALIFIERS,
  type SfcActionAssociation,
  type SfcChart,
  type SfcElement,
  type SfcQualifier,
} from '../../../../../../../middleware/shared/utils/sfc/schema'
import { newUuid } from '../../../../../../utils/new-uuid'
import type { SfcElementPatch } from '../../../../../../utils/sfc/chart-edit'

const inputClass =
  'h-7 w-full rounded border border-neutral-300 bg-white px-2 text-xs text-neutral-900 outline-none focus:border-brand disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100'
const labelClass = 'text-[11px] font-medium text-neutral-700 dark:text-neutral-300'
const buttonClass =
  'h-7 rounded border border-neutral-300 px-2 text-xs text-neutral-800 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800'

/**
 * A text field that commits its value on Enter or when it loses the focus.
 * Each keystroke does not make an undo step.
 */
function CommitInput({
  value,
  onCommit,
  validate,
  multiline,
  ...rest
}: {
  value: string
  onCommit: (value: string) => void
  validate?: (value: string) => string | undefined
  multiline?: boolean
  disabled?: boolean
  'aria-label': string
  placeholder?: string
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const problem = validate?.(draft)
  const commit = () => {
    if (draft !== value && problem === undefined) onCommit(draft)
    else if (problem !== undefined) setDraft(value)
  }
  const common = {
    ...rest,
    value: draft,
    onChange: (event: { target: { value: string } }) => setDraft(event.target.value),
    onBlur: commit,
    title: problem,
  }
  return multiline ? (
    <textarea
      {...common}
      className={`${inputClass} h-20 py-1 font-mono`}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) commit()
        event.stopPropagation()
      }}
    />
  ) : (
    <input
      {...common}
      className={`${inputClass}${problem ? ' border-red-500' : ''}`}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit()
        if (event.key === 'Escape') setDraft(value)
        event.stopPropagation()
      }}
    />
  )
}

type PropertiesProps = {
  chart: SfcChart
  element: SfcElement | undefined
  readOnly: boolean
  onUpdate: (id: string, patch: SfcElementPatch) => void
  onActionsChange: (actions: SfcChart['actions']) => void
}

/** The panel that edits the selected element, or the named actions when nothing is selected. */
export function SfcProperties({ chart, element, readOnly, onUpdate, onActionsChange }: PropertiesProps) {
  const { t } = useTranslation('sfcEditor')

  if (!element) {
    return (
      <div className='flex flex-col gap-2' data-testid='sfc-named-actions'>
        <span className='text-xs font-semibold text-neutral-900 dark:text-neutral-100'>{t('namedActions.title')}</span>
        <span className='text-[11px] text-neutral-600 dark:text-neutral-400'>{t('namedActions.help')}</span>
        {chart.actions.map((action) => (
          <div
            key={action.id}
            className='flex flex-col gap-1 rounded border border-neutral-200 p-2 dark:border-neutral-800'
          >
            <CommitInput
              aria-label={t('namedActions.name')}
              value={action.name}
              disabled={readOnly}
              validate={(value) => (isSfcIdentifier(value) ? undefined : t('invalidIdentifier'))}
              onCommit={(name) => onActionsChange(chart.actions.map((a) => (a.id === action.id ? { ...a, name } : a)))}
            />
            <CommitInput
              aria-label={t('namedActions.body')}
              multiline
              value={action.body}
              disabled={readOnly}
              onCommit={(body) => onActionsChange(chart.actions.map((a) => (a.id === action.id ? { ...a, body } : a)))}
            />
            <button
              type='button'
              className={buttonClass}
              disabled={readOnly}
              onClick={() => onActionsChange(chart.actions.filter((a) => a.id !== action.id))}
            >
              {t('remove')}
            </button>
          </div>
        ))}
        <button
          type='button'
          className={buttonClass}
          disabled={readOnly}
          onClick={() =>
            onActionsChange([
              ...chart.actions,
              { id: `action-${newUuid()}`, name: `Action${chart.actions.length + 1}`, body: '' },
            ])
          }
        >
          {t('namedActions.add')}
        </button>
      </div>
    )
  }

  switch (element.type) {
    case 'step': {
      const otherNames = new Set(
        chart.elements
          .filter((e) => e.type === 'step' && e.id !== element.id)
          .map((e) => (e.type === 'step' ? e.name.toUpperCase() : '')),
      )
      const setActions = (actions: SfcActionAssociation[]) => onUpdate(element.id, { actions })
      return (
        <div className='flex flex-col gap-2' data-testid='sfc-step-properties'>
          <span className='text-xs font-semibold text-neutral-900 dark:text-neutral-100'>{t('step.title')}</span>
          <label className={labelClass}>
            {t('step.name')}
            <CommitInput
              aria-label={t('step.name')}
              value={element.name}
              disabled={readOnly}
              validate={(value) =>
                !isSfcIdentifier(value)
                  ? t('invalidIdentifier')
                  : otherNames.has(value.toUpperCase())
                    ? t('step.nameTaken')
                    : undefined
              }
              onCommit={(name) => onUpdate(element.id, { name })}
            />
          </label>
          <label className={`${labelClass} flex items-center gap-2`}>
            <input
              type='checkbox'
              checked={element.initial}
              disabled={readOnly}
              onChange={(event) => onUpdate(element.id, { initial: event.target.checked })}
            />
            {t('step.initial')}
          </label>
          <span className={labelClass}>{t('step.actions')}</span>
          {element.actions.map((action, index) => (
            <div
              key={action.id}
              className='flex flex-col gap-1 rounded border border-neutral-200 p-2 dark:border-neutral-800'
            >
              <div className='flex gap-1'>
                <select
                  aria-label={t('step.qualifier')}
                  className={`${inputClass} w-14`}
                  value={action.qualifier}
                  disabled={readOnly}
                  onChange={(event) => {
                    const qualifier = event.target.value as SfcQualifier
                    const duration = SFC_TIMED_QUALIFIERS.has(qualifier) ? action.duration || 'T#1s' : undefined
                    const next = { ...action, qualifier, duration }
                    if (duration === undefined) delete next.duration
                    setActions(element.actions.map((a, i) => (i === index ? next : a)))
                  }}
                >
                  {SFC_QUALIFIERS.map((qualifier) => (
                    <option key={qualifier} value={qualifier} title={t(`qualifiers.${qualifier}`)}>
                      {qualifier}
                    </option>
                  ))}
                </select>
                <CommitInput
                  aria-label={t('step.actionName')}
                  placeholder={t('step.actionNameHint')}
                  value={action.name}
                  disabled={readOnly}
                  onCommit={(name) => setActions(element.actions.map((a, i) => (i === index ? { ...a, name } : a)))}
                />
              </div>
              {SFC_TIMED_QUALIFIERS.has(action.qualifier) && (
                <CommitInput
                  aria-label={t('step.duration')}
                  value={action.duration ?? ''}
                  disabled={readOnly}
                  validate={(value) => (/^\s*(T|TIME)#/i.test(value) ? undefined : t('step.durationHint'))}
                  onCommit={(duration) =>
                    setActions(element.actions.map((a, i) => (i === index ? { ...a, duration } : a)))
                  }
                />
              )}
              <button
                type='button'
                className={buttonClass}
                disabled={readOnly}
                onClick={() => setActions(element.actions.filter((_, i) => i !== index))}
              >
                {t('remove')}
              </button>
            </div>
          ))}
          <button
            type='button'
            className={buttonClass}
            disabled={readOnly}
            onClick={() => setActions([...element.actions, { id: `action-${newUuid()}`, qualifier: 'N', name: '' }])}
          >
            {t('step.addAction')}
          </button>
        </div>
      )
    }
    case 'transition':
      return (
        <div className='flex flex-col gap-2' data-testid='sfc-transition-properties'>
          <span className='text-xs font-semibold text-neutral-900 dark:text-neutral-100'>{t('transition.title')}</span>
          <label className={labelClass}>
            {t('transition.condition')}
            <CommitInput
              aria-label={t('transition.condition')}
              value={element.condition}
              disabled={readOnly}
              validate={(value) => (value.trim() === '' ? t('transition.empty') : undefined)}
              onCommit={(condition) => onUpdate(element.id, { condition })}
            />
          </label>
          <span className='text-[11px] text-neutral-600 dark:text-neutral-400'>{t('transition.help')}</span>
        </div>
      )
    case 'jump': {
      const steps = chart.elements.filter((e) => e.type === 'step')
      return (
        <div className='flex flex-col gap-2' data-testid='sfc-jump-properties'>
          <span className='text-xs font-semibold text-neutral-900 dark:text-neutral-100'>{t('jump.title')}</span>
          <label className={labelClass}>
            {t('jump.target')}
            <select
              aria-label={t('jump.target')}
              className={inputClass}
              value={element.target}
              disabled={readOnly}
              onChange={(event) => onUpdate(element.id, { target: event.target.value })}
            >
              {!steps.some((s) => s.type === 'step' && s.name === element.target) && (
                <option value={element.target}>?</option>
              )}
              {steps.map((s) =>
                s.type === 'step' ? (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ) : null,
              )}
            </select>
          </label>
        </div>
      )
    }
    default:
      return (
        <div className='flex flex-col gap-2' data-testid='sfc-branch-properties'>
          <span className='text-xs font-semibold text-neutral-900 dark:text-neutral-100'>
            {t(`elements.${element.type}`)}
          </span>
          <label className={labelClass}>
            {t('branch.count')}
            <input
              type='number'
              aria-label={t('branch.count')}
              className={inputClass}
              min={SFC_MIN_BRANCHES}
              max={SFC_MAX_BRANCHES}
              value={element.branches}
              disabled={readOnly}
              onChange={(event) => onUpdate(element.id, { branches: Number(event.target.value) })}
            />
          </label>
        </div>
      )
  }
}

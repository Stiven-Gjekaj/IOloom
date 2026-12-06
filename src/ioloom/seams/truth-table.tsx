// Seam: the truth table button of a ladder or FBD editor (roadmap P14). It gives the IOloom truth
// table window the rungs of the diagram and the types of the variables, from the editor store.
import { type ReactElement, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useOpenPLCStore } from '../../frontend/store'
import type { LogicNetwork } from '../program/truth-table'
import { TruthTablePanel } from '../program/truth-table-panel'

export function TruthTableButton({ pouName, language }: { pouName: string; language: 'ld' | 'fbd' }): ReactElement {
  const { t } = useTranslation('ioloom')
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type='button'
        data-truth-table-button
        title={t('truthTable.buttonHelp')}
        className='absolute right-3 top-2 z-20 rounded border border-neutral-300 bg-white px-2 py-0.5 font-caption text-xs text-neutral-700 shadow-sm hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800'
        onClick={() => setOpen(true)}
      >
        {t('truthTable.button')}
      </button>
      {open && <TruthTableWindow pouName={pouName} language={language} onClose={() => setOpen(false)} />}
    </>
  )
}

function TruthTableWindow({
  pouName,
  language,
  onClose,
}: {
  pouName: string
  language: 'ld' | 'fbd'
  onClose: () => void
}): ReactElement {
  const ladder = useOpenPLCStore((s) => s.ladderFlows.find((flow) => flow.name === pouName))
  const fbd = useOpenPLCStore((s) => s.fbdFlows.find((flow) => flow.name === pouName))
  const pou = useOpenPLCStore((s) => s.project.data.pous.find((p) => p.name === pouName))
  const globals = useOpenPLCStore((s) => s.project.data.configurations.resource.globalVariables)

  const networks = useMemo<LogicNetwork[]>(() => {
    if (language === 'ld') return (ladder?.rungs ?? []).map((rung) => ({ nodes: rung.nodes, edges: rung.edges }))
    return fbd ? [{ nodes: fbd.rung.nodes, edges: fbd.rung.edges }] : []
  }, [language, ladder, fbd])

  const types = useMemo(() => {
    const map = new Map<string, string>()
    for (const variable of globals) map.set(variable.name.toLowerCase(), variable.type.value)
    // A local declaration hides a global of the same name.
    for (const variable of pou?.interface?.variables ?? []) map.set(variable.name.toLowerCase(), variable.type.value)
    return map
  }, [globals, pou])

  return <TruthTablePanel pouName={pouName} networks={networks} language={language} types={types} onClose={onClose} />
}

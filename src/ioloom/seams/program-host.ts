// Seam: the program side of the signal table. It adds and changes global variables and opens a
// use of a variable in its editor, with the actions of the upstream store.
import { type OpenPLCStore } from '../../frontend/store'
import { CreateEditorObjectFromTab } from '../../frontend/store/slices/tabs/utils'
import type { PLCVariable } from '../../middleware/shared/ports/types'
import type { ProgramHost } from '../schematic/host'

const resourceGlobals = (store: OpenPLCStore): PLCVariable[] =>
  store.getState().project.data.configurations.resource.globalVariables

export function createProgramHost(store: OpenPLCStore): ProgramHost {
  return {
    addGlobals(variables) {
      if (variables.length === 0) return null
      const st = store.getState()
      const r = st.projectActions.setGlobalVariables({
        variables: [...resourceGlobals(store), ...(variables as unknown as PLCVariable[])],
      })
      if (!r.ok) return r.title + (r.message ? `: ${r.message}` : '')
      st.sharedWorkspaceActions.handleFileAndWorkspaceSavedState('Resource')
      return null
    },

    setGlobal(name, fields) {
      const rowId = resourceGlobals(store).findIndex((v) => v.name.toLowerCase() === name.toLowerCase())
      if (rowId < 0) return `There is no global variable ${name}.`
      const r = store.getState().projectActions.updateVariable({ scope: 'global', rowId, data: fields })
      if (!r.ok) return r.title + (r.message ? `: ${r.message}` : '')
      store.getState().sharedWorkspaceActions.handleFileAndWorkspaceSavedState('Resource')
      return null
    },

    openUse(use) {
      const st = store.getState()
      const pou = st.project.data.pous.find((p) => p.name === use.pou)
      if (!pou) return
      const tab = {
        name: pou.name,
        path: `/data/pous/${pou.pouType}/${pou.name}`,
        elementType: { type: pou.pouType, language: pou.body.language },
      } as Parameters<typeof st.tabsActions.updateTabs>[0]
      st.tabsActions.updateTabs(tab)
      const model = st.editorActions.getEditorFromEditors(pou.name) ?? CreateEditorObjectFromTab(tab)
      st.editorActions.addModel(model)
      st.editorActions.setEditor(model)
      if ('line' in use) {
        st.editorActions.setEditorCursor(pou.name, {
          lineNumber: use.line,
          column: use.column,
          offset: 0,
          target: 'body',
        })
      } else if (use.language === 'ld') {
        st.editorActions.setEditorGraphicalFocus(pou.name, { nodeId: use.nodeId, rungId: use.rungId })
      } else {
        st.editorActions.setEditorGraphicalFocus(pou.name, { nodeId: use.nodeId })
      }
    },
  }
}

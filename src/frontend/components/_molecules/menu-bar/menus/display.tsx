import '../../../../locales/i18n'

import * as MenuPrimitive from '@radix-ui/react-menubar'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  useCapabilities,
  useCourseModePort,
  useLanguagePort,
  useTheme,
  useUiZoom,
  useWindow,
} from '../../../../../middleware/shared/providers'
import { isLanguage, LANGUAGE_NAMES, LANGUAGES } from '../../../../locales/languages'
import { DIAGNOSTICS_TAB_NAME, openDiagnosticsTab } from '../../../../services/io-diagnostics/open-tab'
import { requestAppRefresh } from '../../../../services/refresh-app'
import { useOpenPLCStore, useOpenPLCStoreApi } from '../../../../store'
import { MenuClasses } from '../constants'

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void>
  msRequestFullscreen?: () => Promise<void>
}

type ThemeChoice = 'light' | 'dark' | 'nineties'

// Cycle order for the Display ▸ Theme menu: Light → Dark → 90's → Light.
const THEME_ORDER: readonly ThemeChoice[] = ['light', 'dark', 'nineties']
const THEME_LABEL: Record<ThemeChoice, string> = { light: 'light', dark: 'dark', nineties: "90's" }

export const DisplayMenu = () => {
  // The hook draws the menu again when the language changes.
  const { i18n } = useTranslation()
  const languagePort = useLanguagePort()
  const language = isLanguage(i18n.language) ? i18n.language : 'en'
  const {
    workspace: { editingState },
    workspaceActions: { setSystemConfigs, toggleCollapse },
    modalActions: { openModal },
  } = useOpenPLCStore()
  const store = useOpenPLCStoreApi()
  const capabilities = useCapabilities()
  const windowPort = useWindow()
  const courseModePort = useCourseModePort()
  // Absent on web, where the browser has its own zoom.
  const uiZoomPort = useUiZoom()
  const courseMode = useOpenPLCStore((state) => state.workspace.courseMode)

  const { TRIGGER, CONTENT, ITEM, ACCELERATOR, SEPARATOR } = MenuClasses

  // The theme port owns persistence (localStorage, the cross-app cookie and
  // the backend preference) and the DOM class; this component only mirrors
  // the current value for the menu label and the Monaco light/dark flag.
  const themePort = useTheme()
  const [theme, setTheme] = useState<ThemeChoice>(themePort.getCurrentTheme())

  useEffect(() => themePort.onThemeChanged(setTheme), [themePort])

  useEffect(() => {
    setSystemConfigs({ shouldUseDarkMode: theme === 'dark' })
  }, [theme, setSystemConfigs])

  const cycleTheme = () => {
    const newTheme = THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length] ?? 'light'
    themePort.setTheme(newTheme)
    // The desktop bridge only understands the OS-level light/dark themes; the
    // retro skin is a web/UI-only flavour, so don't push it over IPC.
    if ((newTheme === 'light' || newTheme === 'dark') && 'bridge' in window) {
      ;(window as unknown as { bridge: { winHandleUpdateTheme: (t: string) => void } }).bridge.winHandleUpdateTheme(
        newTheme,
      )
    }
  }

  const switchPerspective = () => {
    toggleCollapse()
  }

  return (
    <MenuPrimitive.Menu>
      <MenuPrimitive.Trigger className={TRIGGER}>{i18n.t('menu:display.label')}</MenuPrimitive.Trigger>
      <MenuPrimitive.Portal>
        <MenuPrimitive.Content sideOffset={16} className={CONTENT}>
          <MenuPrimitive.Item className={ITEM} onClick={() => requestAppRefresh(editingState, openModal, windowPort)}>
            <span>{i18n.t('menu:display.submenu.refresh')}</span>
            <span className={ACCELERATOR}>{'Ctrl + R'}</span>
          </MenuPrimitive.Item>
          <MenuPrimitive.Item className={ITEM} disabled>
            <span>{i18n.t('menu:display.submenu.clearErrors')}</span>
          </MenuPrimitive.Item>
          <MenuPrimitive.Separator className={SEPARATOR} />
          <MenuPrimitive.Item
            className={ITEM}
            disabled={!uiZoomPort}
            onSelect={(event) => event.preventDefault()}
            onClick={() => uiZoomPort?.zoomIn()}
          >
            <span>{i18n.t('menu:display.submenu.zoomIn')}</span>
            <span className={ACCELERATOR}>{'Ctrl + ='}</span>
          </MenuPrimitive.Item>
          <MenuPrimitive.Item
            className={ITEM}
            disabled={!uiZoomPort}
            onSelect={(event) => event.preventDefault()}
            onClick={() => uiZoomPort?.zoomOut()}
          >
            <span>{i18n.t('menu:display.submenu.zoomOut')}</span>
            <span className={ACCELERATOR}>{'Ctrl + -'}</span>
          </MenuPrimitive.Item>
          <MenuPrimitive.Item className={ITEM} disabled={!uiZoomPort} onClick={() => uiZoomPort?.reset()}>
            <span>{i18n.t('ioloom:menu.resetZoom')}</span>
            <span className={ACCELERATOR}>{'Ctrl + 0'}</span>
          </MenuPrimitive.Item>
          <MenuPrimitive.Item className={ITEM} onClick={switchPerspective}>
            <span>{i18n.t('menu:display.submenu.switchPerspective')}</span>
            <span className={ACCELERATOR}>{'F12'}</span>
          </MenuPrimitive.Item>
          <MenuPrimitive.Separator className={SEPARATOR} />
          <MenuPrimitive.Item className={ITEM} disabled>
            <span>{i18n.t('menu:display.submenu.resetPerspective')}</span>
          </MenuPrimitive.Item>
          <MenuPrimitive.Item
            className={ITEM}
            onClick={() => {
              const elem = document.documentElement as FullscreenElement
              if (elem.requestFullscreen) {
                elem.requestFullscreen()
              } else if (elem.webkitRequestFullscreen) {
                elem.webkitRequestFullscreen()
              } else if (elem.msRequestFullscreen) {
                elem.msRequestFullscreen()
              }
            }}
          >
            <span>{i18n.t('menu:display.submenu.fullScreen')}</span>
            <span className={ACCELERATOR}>{'F11'}</span>
          </MenuPrimitive.Item>
          <MenuPrimitive.Item className={ITEM} disabled>
            <span>{i18n.t('menu:display.submenu.sortAlpha')}</span>
          </MenuPrimitive.Item>
          <div onClick={cycleTheme}>
            <MenuPrimitive.Item className={ITEM}>
              <span>{i18n.t('menu:display.submenu.theme')}</span>
              <span className={ACCELERATOR}>
                {THEME_LABEL[THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length] ?? 'light']}
              </span>
            </MenuPrimitive.Item>
          </div>
          {courseModePort && (
            <MenuPrimitive.CheckboxItem
              className={ITEM}
              checked={courseMode}
              onCheckedChange={(checked) => courseModePort.setEnabled(checked)}
              onSelect={(event) => event.preventDefault()}
            >
              <span>{i18n.t('ioloom:menu.courseMode')}</span>
              <MenuPrimitive.ItemIndicator className={ACCELERATOR}>✓</MenuPrimitive.ItemIndicator>
            </MenuPrimitive.CheckboxItem>
          )}
          {languagePort && (
            <>
              <MenuPrimitive.Separator className={SEPARATOR} />
              <MenuPrimitive.Label className={ITEM}>
                <span>{i18n.t('ioloom:menu.language')}</span>
              </MenuPrimitive.Label>
              <MenuPrimitive.RadioGroup value={language} onValueChange={(code) => languagePort.set(code)}>
                {LANGUAGES.map((code) => (
                  <MenuPrimitive.RadioItem key={code} className={ITEM} value={code}>
                    <span>{LANGUAGE_NAMES[code]}</span>
                    <MenuPrimitive.ItemIndicator className={ACCELERATOR}>✓</MenuPrimitive.ItemIndicator>
                  </MenuPrimitive.RadioItem>
                ))}
              </MenuPrimitive.RadioGroup>
            </>
          )}
          {capabilities.isDevMode && (
            <>
              <MenuPrimitive.Separator className={SEPARATOR} />
              <MenuPrimitive.Item className={ITEM} onClick={() => openDiagnosticsTab(store)}>
                <span>{DIAGNOSTICS_TAB_NAME}</span>
                <span className={ACCELERATOR}>{'dev'}</span>
              </MenuPrimitive.Item>
            </>
          )}
        </MenuPrimitive.Content>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Menu>
  )
}

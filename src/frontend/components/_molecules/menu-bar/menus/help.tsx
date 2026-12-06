import '../../../../locales/i18n'

import * as MenuPrimitive from '@radix-ui/react-menubar'
import { IOLOOM_DOCUMENTATION_URL, IOLOOM_SUPPORT_URL } from '@root/frontend/data/constants/help-links'
import { useTranslation } from 'react-i18next'

import { useCapabilities } from '../../../../../middleware/shared/providers'
import { useOpenPLCStore } from '../../../../store'
import { MenuClasses } from '../constants'

export const HelpMenu = () => {
  // The hook draws the menu again when the language changes.
  const { i18n } = useTranslation()
  const capabilities = useCapabilities()
  const {
    workspaceActions: { setModalOpen },
  } = useOpenPLCStore()
  const { TRIGGER, CONTENT, ITEM, ACCELERATOR } = MenuClasses

  const handleOpenCommunitySupport = () => {
    try {
      window.open(IOLOOM_SUPPORT_URL, '_blank')
    } catch (error) {
      console.error('Error opening link:', error)
    }
  }

  const handleOpenDocumentation = () => {
    try {
      window.open(IOLOOM_DOCUMENTATION_URL, '_blank')
    } catch (error) {
      console.error('Error opening link:', error)
    }
  }

  const handleOpenAboutModal = () => {
    setModalOpen('aboutOpenPlc', true)
  }

  return (
    <MenuPrimitive.Menu>
      <MenuPrimitive.Trigger className={TRIGGER}>{i18n.t('menu:help.label')}</MenuPrimitive.Trigger>
      <MenuPrimitive.Portal>
        <MenuPrimitive.Content sideOffset={16} className={CONTENT}>
          <MenuPrimitive.Item className={ITEM} onClick={handleOpenCommunitySupport}>
            <span>{i18n.t('menu:help.submenu.communitySupport')}</span>
          </MenuPrimitive.Item>
          <MenuPrimitive.Item className={ITEM} onClick={handleOpenDocumentation}>
            <span>{i18n.t('menu:help.submenu.documentation')}</span>
          </MenuPrimitive.Item>
          {capabilities.hasAboutDialog && (
            <MenuPrimitive.Item className={ITEM} onClick={handleOpenAboutModal}>
              <span>{i18n.t('menu:help.submenu.about')}</span>
              <span className={ACCELERATOR}>{'F1'}</span>
            </MenuPrimitive.Item>
          )}
        </MenuPrimitive.Content>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Menu>
  )
}

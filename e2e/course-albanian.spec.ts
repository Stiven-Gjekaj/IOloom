/**
 * The exit test of the course tools (roadmap P14): a student switches the interface to Albanian,
 * opens the example of seminar 7, exercise 1 from the start screen, and checks the truth table of
 * the program against the table of the seminar. The language stays after a restart.
 */
import { expect, type Page, test } from '@playwright/test'

import { closeApp } from './helpers/close-app'
import { launch } from './helpers/ethercat-project'
import { writeStProgramProject } from './helpers/st-program-project'

const setLanguage = (page: Page, language: string) =>
  page.evaluate((code) => {
    ;(window as unknown as { bridge: { languageSet: (c: string) => void } }).bridge.languageSet(code)
  }, language)

test('a student checks the truth table of seminar 7, exercise 1 in the Albanian interface', async () => {
  test.setTimeout(180000)
  const { userData } = writeStProgramProject('openplc-e2e-course-albanian', {
    name: 'some_project',
    program: 'PROGRAM main\nEND_PROGRAM\n',
    enums: [],
  })

  let { app, page } = await launch(userData)
  try {
    const examples = page.getByLabel('Example projects')
    await expect(examples.getByText('Seminar 7.1 Tunnel Fans', { exact: true })).toBeVisible({ timeout: 60000 })

    await setLanguage(page, 'sq')
    await expect(page.getByText('Projekt i ri')).toBeVisible({ timeout: 15000 })
    await expect(page.getByRole('heading', { name: 'Shembuj' })).toBeVisible()
    // The native menu follows the same setting.
    await expect
      .poll(() => app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map((item) => item.label) ?? []))
      .toContain('Skedari')

    await closeApp(app)
    ;({ app, page } = await launch(userData))
    // The language stays after a restart.
    await expect(page.getByText('Projekt i ri')).toBeVisible({ timeout: 60000 })

    await page.getByLabel('Example projects').getByText('Seminar 7.1 Tunnel Fans', { exact: true }).click()
    await page.getByText('main', { exact: true }).first().click({ timeout: 30000 })

    await page.getByRole('button', { name: 'Tabela e vërtetësisë' }).click({ timeout: 30000 })
    const dialog = page.getByRole('dialog', { name: 'Tabela e vërtetësisë' })
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('[data-truth-table] tbody tr')).toHaveCount(8)

    await dialog.getByLabel(/M1 = 1/).fill('0, 3, 5, 6')
    await dialog.getByLabel(/M2 = 1/).fill('0, 1, 2, 4')
    await dialog.getByRole('button', { name: 'Kontrollo' }).click()
    await expect(dialog.locator('[data-truth-table-result]')).toHaveText('Programi përputhet me tabelën.')

    // A wrong row in the typed table shows where the program does not agree.
    await dialog.getByLabel(/M1 = 1/).fill('0, 3, 5')
    await dialog.getByRole('button', { name: 'Kontrollo' }).click()
    await expect(dialog.locator('[data-truth-table-result]')).toHaveText(
      'Programi nuk përputhet me tabelën në rreshtat 6.',
    )
    await expect(dialog.locator('[data-differs]')).toHaveAttribute('data-row', '6')
  } finally {
    await closeApp(app)
  }
})

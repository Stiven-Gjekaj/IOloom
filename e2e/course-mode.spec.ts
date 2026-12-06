/**
 * Course mode (roadmap Q1): the editor hides the cloud account and the servers (Modbus,
 * OPC UA, S7) while it is on, and shows them again when it goes off. The setting goes from
 * the main process to the window, and the native Display menu follows it. The HMI stays:
 * project 1C of the course asks for an HMI.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { closeApp } from './helpers/close-app'
import { launch } from './helpers/ethercat-project'
import { writeStProgramProject } from './helpers/st-program-project'

type Bridge = {
  courseModeGetEnabled(): Promise<unknown>
  courseModeSetEnabled(enabled: boolean): void
}

test('course mode hides the servers, keeps the HMI, and shows them again; IOloom has no Edge account', async () => {
  test.setTimeout(120000)
  // A Runtime v4 board: it can host servers. IOloom never offers the Autonomy Edge account.
  const { project, userData } = writeStProgramProject('openplc-e2e-course-mode', {
    name: 'course_mode_project',
    program: 'PROGRAM main\n  VAR\n    x : INT;\n  END_VAR\n\nx := 1;\n\nEND_PROGRAM\n',
    enums: [],
  })
  // The project tree shows the HMI branch for a project with screens.
  mkdirSync(join(project, 'hmi'), { recursive: true })
  writeFileSync(join(project, 'hmi', 'Overview.st'), 'FUNCTION_BLOCK Overview EXTENDS HmiScreen\nEND_FUNCTION_BLOCK\n')
  writeFileSync(join(project, 'hmi', 'settings.json'), JSON.stringify({ startScreen: 'Overview' }))
  const { app, page } = await launch(userData)
  const setCourseMode = (enabled: boolean) =>
    page.evaluate((value) => (window as unknown as { bridge: Bridge }).bridge.courseModeSetEnabled(value), enabled)
  const nativeToggle = () =>
    app.evaluate(({ Menu }) => {
      const find = (items: Electron.MenuItem[]): Electron.MenuItem | undefined => {
        for (const item of items) {
          if (item.label === 'Course Mode') return item
          const inner = item.submenu ? find(item.submenu.items) : undefined
          if (inner) return inner
        }
        return undefined
      }
      return find(Menu.getApplicationMenu()?.items ?? [])?.checked
    })

  try {
    await page.getByText('course_mode_project', { exact: true }).first().click({ timeout: 30000 })
    const servers = page.getByText('Servers', { exact: true })
    const signIn = page.getByRole('button', { name: 'Sign in to Autonomy Edge' })
    const hmi = page.getByText('HMI', { exact: true })
    await expect(servers).toBeVisible({ timeout: 30000 })
    await expect(hmi).toBeVisible()
    await expect(signIn).toHaveCount(0)

    // Off by default.
    expect(await page.evaluate(() => (window as unknown as { bridge: Bridge }).bridge.courseModeGetEnabled())).toBe(
      false,
    )

    await setCourseMode(true)
    await expect(servers).toHaveCount(0)
    await expect(signIn).toHaveCount(0)
    await expect.poll(nativeToggle).toBe(true)
    await expect(hmi).toBeVisible()

    await setCourseMode(false)
    await expect(servers).toBeVisible()
    await expect(signIn).toHaveCount(0)
    await expect.poll(nativeToggle).toBe(false)
  } finally {
    await closeApp(app)
  }
})

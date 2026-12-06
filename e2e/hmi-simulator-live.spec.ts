/**
 * The HMI exit test of P11 (docs/roadmap.md): HMI screens run live on the OpenPLC Simulator.
 *
 * In a debug session on the simulator the HMI designer's preview reads and writes the PLC through the debug session.
 * The first test runs the course example Traffic Light HMI: the lamps follow the program, Start/Stop changes `run` in
 * the PLC, and the green time reaches `green_s` only within its limits. The second test runs the four screens of the
 * course's final project 1C: screen buttons, a tank in percent, a pump with its status, a setpoint with limits, and
 * five alarms (ALM_01 to ALM_05) in an alarm list that a RESET clears.
 *
 * The test reads the PLC through the debugger bridge (`window.bridge`), by the debug map of the build, and the screens
 * through the pixels of the preview. It needs a production build plus the preload at the path a NON-packaged app looks
 * for it; see "Electron e2e" in CLAUDE.md.
 */
import { cpSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import type { Page } from '@playwright/test'
import { test } from '@playwright/test'

import {
  hmiFixture,
  type HmiFixture,
  launchHmiApp,
  leaf,
  pickLayer,
  status,
  waitFor as waitForIn,
  writeHmiFixture,
} from './helpers/hmi-app'

const EXAMPLE = join(__dirname, '..', 'resources', 'examples', 'traffic_light_hmi')
const BOARD = 'OpenPLC Simulator'

/** An element's box as fractions of the preview canvas: the same at every zoom of the canvas. */
interface Box {
  x: number
  y: number
  w: number
  h: number
}

type Ink = 'red' | 'yellow' | 'green' | 'any'

/** Whether the preview is ready; fails at once with the designer's errors when its build failed. */
async function previewReady(page: Page): Promise<boolean> {
  const state = await status(page)
  if (state.startsWith('failed'))
    throw new Error(`the preview failed: ${(await page.getByTestId('hmi-errors').allInnerTexts()).join(' | ')}`)
  return state.startsWith('ready')
}

const canvas = (page: Page) => page.locator('[data-testid="hmi-canvas"] canvas:visible').first()

/** Opens a screen of the project in the designer and waits for its preview. */
async function openScreen(f: HmiFixture, page: Page, name: string): Promise<void> {
  await waitForIn(f, page, `the screen ${name} in the project`, async () => (await leaf(page, name).count()) > 0)
  await leaf(page, name).first().click()
  await waitForIn(f, page, `the preview of ${name}`, () => previewReady(page), 120000)
}

/** The boxes of elements of the open screen, picked one by one in the Layers tab. */
async function boxesOf(page: Page, names: readonly string[]): Promise<Record<string, Box>> {
  const boxes: Record<string, Box> = {}
  for (const name of names) {
    await pickLayer(page, name)
    const element = await page.getByTestId(`hmi-selected-${name}`).boundingBox()
    const area = await canvas(page).boundingBox()
    if (!element || !area) throw new Error(`${name} is not on the canvas`)
    boxes[name] = {
      x: (element.x - area.x) / area.width,
      y: (element.y - area.y) / area.height,
      w: element.width / area.width,
      h: element.height / area.height,
    }
  }
  return boxes
}

/** How many pixels of the preview in a box have the color `ink`; `any` counts every pixel that is not the background. */
async function inkIn(page: Page, box: Box, ink: Ink): Promise<number> {
  return page.evaluate(
    ({ box, ink }) => {
      const element = document.querySelectorAll<HTMLCanvasElement>('[data-testid="hmi-canvas"] canvas')
      const target = [...element].find((c) => c.getBoundingClientRect().width > 0)
      const context = target?.getContext('2d')
      if (!target || !context) throw new Error('no preview canvas')
      const x = Math.round(box.x * target.width)
      const y = Math.round(box.y * target.height)
      const w = Math.max(1, Math.round(box.w * target.width))
      const h = Math.max(1, Math.round(box.h * target.height))
      const data = context.getImageData(x, y, w, h).data
      const background = [data[0], data[1], data[2]]
      let count = 0
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
        const match =
          ink === 'red'
            ? r > 170 && g < 110 && b < 110
            : ink === 'yellow'
              ? r > 170 && g > 140 && b < 110
              : ink === 'green'
                ? g > 120 && g > r + 40 && g > b + 20
                : Math.abs(r - background[0]) + Math.abs(g - background[1]) + Math.abs(b - background[2]) > 60
        if (match) count++
      }
      return count
    },
    { box, ink },
  )
}

const lit = async (page: Page, box: Box, ink: Ink): Promise<boolean> => (await inkIn(page, box, ink)) > 12

/** Clicks the middle of a box on the preview. */
async function clickIn(page: Page, box: Box): Promise<void> {
  const area = await canvas(page).boundingBox()
  if (!area) throw new Error('no preview canvas')
  await page.mouse.click(area.x + (box.x + box.w / 2) * area.width, area.y + (box.y + box.h / 2) * area.height)
}

/** Types a value into the on-screen keyboard that a numeric input opened: clears it, types, and presses Enter. */
async function enter(page: Page, box: Box, value: string): Promise<void> {
  await clickIn(page, box)
  await page.waitForTimeout(300)
  for (let i = 0; i < 10; i++) await page.keyboard.press('Backspace')
  await page.keyboard.type(value)
  await page.keyboard.press('Enter')
}

/** Starts the simulator and the debug session from the program `program`, and waits until the PLC runs. */
async function startDebugger(f: HmiFixture, page: Page, program: string): Promise<void> {
  await leaf(page, program).first().click()
  await page.getByRole('button', { name: 'Debugger' }).click()
  await page.getByRole('button', { name: 'Yes' }).click({ timeout: 30000 })
  await waitForIn(f, page, 'the simulator', () => page.getByTestId('scan-step-pause').isVisible(), 480000)
}

/** Opens a screen in a debug session and waits until its preview runs live with the PLC's tags. */
async function openLive(f: HmiFixture, page: Page, name: string): Promise<void> {
  await leaf(page, name).first().click()
  const notice = page.getByTestId('hmi-live-notice')
  await waitForIn(
    f,
    page,
    `the live preview of ${name}`,
    async () =>
      (await notice.isVisible()) &&
      Number(await notice.getAttribute('data-tags')) > 0 &&
      (await notice.getAttribute('data-screen')) === name &&
      (await previewReady(page)),
    120000,
  )
}

/** The screen the live preview shows. */
const shownScreen = (page: Page) => page.getByTestId('hmi-live-notice').getAttribute('data-screen')

/** The raw bytes of a PLC variable, read through the debugger by its path in the debug map (`INSTANCE0.RUN`). */
async function plcBytes(f: HmiFixture, page: Page, path: string): Promise<number[]> {
  return page.evaluate(
    async ({ project, board, path }) => {
      const bridge = Reflect.get(window, 'bridge') as {
        readDebugFile: (p: string, b: string) => Promise<{ success: boolean; content?: string }>
        debuggerGetVariablesList: (i: number[]) => Promise<{ success: boolean; data?: number[] }>
      }
      const file = await bridge.readDebugFile(project, board)
      const map = JSON.parse(file.content ?? '{}') as {
        leaves?: Array<{ path: string; arrayIdx: number; elemIdx: number }>
      }
      const found = (map.leaves ?? []).find((l) => l.path.toUpperCase() === path.toUpperCase())
      if (!found) throw new Error(`${path} is not in the debug map`)
      const result = await bridge.debuggerGetVariablesList([(found.arrayIdx << 16) | found.elemIdx])
      if (!result.success || !result.data) throw new Error(`the debugger did not read ${path}`)
      return result.data
    },
    { project: f.project, board: BOARD, path },
  )
}

const plcInt = async (f: HmiFixture, page: Page, path: string): Promise<number> => {
  const [lo, hi] = await plcBytes(f, page, path)
  return (((hi << 8) | lo) << 16) >> 16
}
const plcDint = async (f: HmiFixture, page: Page, path: string): Promise<number> =>
  new DataView(Uint8Array.from((await plcBytes(f, page, path)).slice(0, 4)).buffer).getInt32(0, true)
const plcReal = async (f: HmiFixture, page: Page, path: string): Promise<number> =>
  new DataView(Uint8Array.from((await plcBytes(f, page, path)).slice(0, 4)).buffer).getFloat32(0, true)
const plcBool = async (f: HmiFixture, page: Page, path: string): Promise<boolean> =>
  (await plcBytes(f, page, path))[0] !== 0

test.describe('HMI screens live on the simulator', () => {
  test.setTimeout(900000)

  test('runs Traffic Light HMI: lamps follow the program, Start/Stop and the green time reach the PLC', async () => {
    const F = hmiFixture('traffic_light_hmi')
    writeHmiFixture(F, { main: '', screens: {}, startScreen: 'Overview', deviceBoard: BOARD })
    rmSync(F.project, { recursive: true, force: true })
    cpSync(EXAMPLE, F.project, { recursive: true })
    const waitFor = (page: Page, what: string, check: () => Promise<boolean>, timeoutMs?: number) =>
      waitForIn(F, page, what, check, timeoutMs)
    const { app, page } = await launchHmiApp(F)
    try {
      await page.getByText(F.name, { exact: true }).first().click({ timeout: 30000 })
      await openScreen(F, page, 'Overview')
      const overview = await boxesOf(page, ['Red', 'Yellow', 'Green', 'Run'])
      await openScreen(F, page, 'Timing')
      const timing = await boxesOf(page, ['GreenTime'])

      await startDebugger(F, page, 'main')
      await openLive(F, page, 'Overview')
      const lamps = async () => ({
        red: await lit(page, overview.Red, 'red'),
        yellow: await lit(page, overview.Yellow, 'yellow'),
        green: await lit(page, overview.Green, 'green'),
      })
      const showing = (want: { red: boolean; yellow: boolean; green: boolean }) => async () => {
        const now = await lamps()
        return now.red === want.red && now.yellow === want.yellow && now.green === want.green
      }

      // 1. The lamps step with the program: red, red and yellow, green.
      await waitFor(page, 'red alone', showing({ red: true, yellow: false, green: false }), 30000)
      await page.screenshot({ path: join(F.shots, 'red.png') })
      await waitFor(page, 'red and yellow', showing({ red: true, yellow: true, green: false }), 30000)
      await waitFor(page, 'green', showing({ red: false, yellow: false, green: true }), 30000)
      await page.screenshot({ path: join(F.shots, 'green.png') })

      // 2. Start/Stop writes run in the PLC, and the lamps stop on red.
      if (!(await plcBool(F, page, 'INSTANCE0.RUN'))) throw new Error('run is FALSE before the click')
      await clickIn(page, overview.Run)
      await waitFor(page, 'run FALSE in the PLC', async () => !(await plcBool(F, page, 'INSTANCE0.RUN')))
      await waitFor(page, 'red after the stop', showing({ red: true, yellow: false, green: false }))
      await page.waitForTimeout(7000)
      if (!(await showing({ red: true, yellow: false, green: false })()))
        throw new Error('the lamps did not stay on red after the stop')
      await page.screenshot({ path: join(F.shots, 'stopped.png') })

      // 3. The green time: an entry above the limit does not reach the PLC as 99; one within the limits arrives.
      await openLive(F, page, 'Timing')
      if ((await plcInt(F, page, 'INSTANCE0.GREEN_S')) !== 5) throw new Error('green_s is not 5 at the start')
      await enter(page, timing.GreenTime, '99')
      await page.waitForTimeout(2000)
      const afterLimit = await plcInt(F, page, 'INSTANCE0.GREEN_S')
      if (afterLimit !== 5 && afterLimit !== 30) throw new Error(`99 reached green_s as ${afterLimit}`)
      await enter(page, timing.GreenTime, '12')
      await waitFor(page, 'green_s 12 in the PLC', async () => (await plcInt(F, page, 'INSTANCE0.GREEN_S')) === 12)
      await page.screenshot({ path: join(F.shots, 'timing.png') })
    } finally {
      app.process().kill('SIGKILL')
    }
  })

  test('runs the four screens of project 1C with five alarms in the alarm list', async () => {
    const F = hmiFixture('hmi-project-1c')
    writeHmiFixture(F, {
      main: MAIN_1C,
      screens: { Home: HOME, Setpoints: SETPOINTS, Alarms: ALARMS, Pump: PUMP },
      startScreen: 'Home',
      deviceBoard: BOARD,
    })
    /** A wait that also reports the live notice, which names the shown screen and a refused write. */
    const waitFor = async (page: Page, what: string, check: () => Promise<boolean>, timeoutMs?: number) => {
      try {
        await waitForIn(F, page, what, check, timeoutMs)
      } catch (error) {
        const notice = await page
          .getByTestId('hmi-live-notice')
          .innerText()
          .catch(() => 'no live notice')
        throw new Error(`${error instanceof Error ? error.message : String(error)}; live notice: ${notice}`)
      }
    }
    const { app, page } = await launchHmiApp(F)
    try {
      await page.getByText(F.name, { exact: true }).first().click({ timeout: 30000 })
      await openScreen(F, page, 'Home')
      const home = await boxesOf(page, ['Level', 'ToSetpoints', 'ToAlarms', 'ToPump'])
      await openScreen(F, page, 'Setpoints')
      const setpoints = await boxesOf(page, ['Setpoint', 'Back'])
      await openScreen(F, page, 'Alarms')
      const alarms = await boxesOf(page, ['List', 'Demo', 'Reset', 'Back'])
      await openScreen(F, page, 'Pump')
      const pump = await boxesOf(page, ['Motor', 'Back'])

      await startDebugger(F, page, 'Main')
      await openLive(F, page, 'Home')
      const go = async (box: Box, screen: string) => {
        await clickIn(page, box)
        await waitFor(page, `the screen ${screen}`, async () => (await shownScreen(page)) === screen)
        await page.waitForTimeout(500)
      }

      // 5. The tank shows the level in percent.
      await waitFor(page, 'the tank drawn', async () => (await inkIn(page, home.Level, 'any')) > 50)
      await page.screenshot({ path: join(F.shots, 'home.png') })

      // 5. A setpoint within its limits arrives in the PLC; one outside them does not.
      await go(home.ToSetpoints, 'Setpoints')
      await enter(page, setpoints.Setpoint, '95')
      await page.waitForTimeout(2000)
      if ((await plcReal(F, page, 'INSTANCE0.SETPOINT')) !== 50) throw new Error('95 reached the setpoint')
      await enter(page, setpoints.Setpoint, '70')
      let setpoint = Number.NaN
      await waitFor(page, 'setpoint 70 in the PLC', async () => {
        setpoint = await plcReal(F, page, 'INSTANCE0.SETPOINT')
        return setpoint === 70
      }).catch((error: unknown) => {
        throw new Error(`${error instanceof Error ? error.message : String(error)}; setpoint ${setpoint}`)
      })
      await page.screenshot({ path: join(F.shots, 'setpoints.png') })
      await go(setpoints.Back, 'Home')

      // 4. Five active alarms are five rows; they stay when the alarms go off, and RESET clears them.
      await go(home.ToAlarms, 'Alarms')
      await waitFor(page, 'five alarm rows in the PLC', async () => (await plcDint(F, page, 'INSTANCE0.ROWS')) === 5)
      await page.waitForTimeout(1000)
      const fullList = await inkIn(page, alarms.List, 'any')
      await page.screenshot({ path: join(F.shots, 'alarms-active.png') })
      await clickIn(page, alarms.Demo)
      await waitFor(page, 'the alarms off in the PLC', async () => !(await plcBool(F, page, 'INSTANCE0.ALM_01')))
      await page.waitForTimeout(1000)
      if ((await plcDint(F, page, 'INSTANCE0.ROWS')) !== 5) throw new Error('rows left the table before the RESET')
      await clickIn(page, alarms.Reset)
      await waitFor(page, 'no alarm rows after RESET', async () => (await plcDint(F, page, 'INSTANCE0.ROWS')) === 0)
      // The list keeps its frame and headers when it is empty, so its ink drops clearly but not to nothing.
      let emptied = fullList
      await waitFor(page, `the alarm list emptied (ink ${fullList} with five rows)`, async () => {
        emptied = await inkIn(page, alarms.List, 'any')
        return emptied < fullList * 0.9
      }).catch((error: unknown) => {
        throw new Error(`${error instanceof Error ? error.message : String(error)}; ink after RESET ${emptied}`)
      })
      await page.screenshot({ path: join(F.shots, 'alarms-reset.png') })
      await go(alarms.Back, 'Home')

      // 5. The pump runs below the setpoint, and its screen shows it.
      await go(home.ToPump, 'Pump')
      if (!(await plcBool(F, page, 'INSTANCE0.PUMP'))) throw new Error('the pump does not run below the setpoint')
      await waitFor(page, 'the pump drawn', async () => (await inkIn(page, pump.Motor, 'any')) > 50)
      await page.screenshot({ path: join(F.shots, 'pump.png') })
      await go(pump.Back, 'Home')
    } finally {
      app.process().kill('SIGKILL')
    }
  })
})

/** The program of project 1C: a tank, a pump below the setpoint, five alarms in a table and a RESET. */
const MAIN_1C = `PROGRAM Main
  VAR
    level : REAL := 40.0;
    setpoint : REAL := 50.0;
    pump : BOOL;
    pump_fault : BOOL;
    demo : BOOL := TRUE;
    RESET : BOOL;
    ALM_01 : BOOL;
    ALM_02 : BOOL;
    ALM_03 : BOOL;
    ALM_04 : BOOL;
    ALM_05 : BOOL;
    Alarms : ARRAY[1..8] OF HMI_ALARM_ROW;
    Sys : HMI_ALARM_SUMMARY;
    rows : DINT;
    ok : BOOL;
  END_VAR
  ALM_01 := demo;
  ALM_02 := demo;
  ALM_03 := demo;
  ALM_04 := demo;
  ALM_05 := demo;
  ok := HMI_ALARM(IN := ALM_01, ID := 1, SEVERITY := 3, MESSAGE := 'Tank level low', TABLE := Alarms);
  ok := HMI_ALARM(IN := ALM_02, ID := 2, SEVERITY := 3, MESSAGE := 'Tank level high', TABLE := Alarms);
  ok := HMI_ALARM(IN := ALM_03, ID := 3, SEVERITY := 2, MESSAGE := 'Pump fault', TABLE := Alarms);
  ok := HMI_ALARM(IN := ALM_04, ID := 4, SEVERITY := 2, MESSAGE := 'Setpoint out of range', TABLE := Alarms);
  ok := HMI_ALARM(IN := ALM_05, ID := 5, SEVERITY := 1, MESSAGE := 'Sensor check', TABLE := Alarms);
  IF RESET THEN
    Sys.AckAll := TRUE;
    RESET := FALSE;
  END_IF;
  HMI_ALARMS(Summary := Sys, Table := Alarms);
  rows := Sys.Count;
  pump := level < setpoint;
END_PROGRAM
`

const HOME = `FUNCTION_BLOCK Home EXTENDS HmiScreen
  VAR
    Body : HmiVerticalStack := (Gap := 12, Padding := 16);
    Title : HmiLabel := (Parent := 'Body', Text := 'Tank', Size := 20);
    Level : HmiTank := (Parent := 'Body', MinValue := 0, MaxValue := 100, Unit := '%', PrefHeight := 160, AutoSize := FALSE);
    ToSetpoints : HmiButton := (Parent := 'Body', Text := 'Setpoints');
    ToAlarms : HmiButton := (Parent := 'Body', Text := 'Alarms');
    ToPump : HmiButton := (Parent := 'Body', Text := 'Pump');
  END_VAR
  Level.Value := instance0.Main.level;
  IF ToSetpoints.Clicked THEN HMI_Show(HMI_SCREEN#Setpoints); END_IF;
  IF ToAlarms.Clicked THEN HMI_Show(HMI_SCREEN#Alarms); END_IF;
  IF ToPump.Clicked THEN HMI_Show(HMI_SCREEN#Pump); END_IF;
END_FUNCTION_BLOCK
`

const SETPOINTS = `FUNCTION_BLOCK Setpoints EXTENDS HmiScreen
  VAR
    Body : HmiVerticalStack := (Gap := 12, Padding := 16);
    Title : HmiLabel := (Parent := 'Body', Text := 'Setpoints', Size := 20);
    Setpoint : HmiNumericInput := (Parent := 'Body', Caption := 'Level setpoint', Unit := '%', MinValue := 10, MaxValue := 90);
    Back : HmiButton := (Parent := 'Body', Text := 'Back');
  END_VAR
  Setpoint.Value := instance0.Main.setpoint;
  IF Back.Clicked THEN HMI_Back(); END_IF;
END_FUNCTION_BLOCK
`

const ALARMS = `FUNCTION_BLOCK Alarms EXTENDS HmiScreen
  VAR
    Body : HmiVerticalStack := (Gap := 12, Padding := 16);
    List : HmiAlarmList := (Parent := 'Body', Source := 'instance0.Main.Alarms', PrefHeight := 220, AutoSize := FALSE);
    Demo : HmiToggleButton := (Parent := 'Body', OnText := 'Alarms on', OffText := 'Alarms off');
    Reset : HmiButton := (Parent := 'Body', Text := 'Reset');
    Back : HmiButton := (Parent := 'Body', Text := 'Back');
  END_VAR
  Demo.Value := instance0.Main.demo;
  IF Reset.Clicked THEN instance0.Main.RESET := TRUE; END_IF;
  IF Back.Clicked THEN HMI_Back(); END_IF;
END_FUNCTION_BLOCK
`

const PUMP = `FUNCTION_BLOCK Pump EXTENDS HmiScreen
  VAR
    Body : HmiVerticalStack := (Gap := 12, Padding := 16);
    Title : HmiLabel := (Parent := 'Body', Text := 'Pump', Size := 20);
    Motor : HmiPump := (Parent := 'Body', PrefWidth := 96, PrefHeight := 96, AutoSize := FALSE);
    Back : HmiButton := (Parent := 'Body', Text := 'Back');
  END_VAR
  Motor.Value := instance0.Main.pump;
  Motor.Fault := instance0.Main.pump_fault;
  IF Back.Clicked THEN HMI_Back(); END_IF;
END_FUNCTION_BLOCK
`

/**
 * Builds the course example "Traffic Light HMI" in resources/examples/traffic_light_hmi: the
 * program of the traffic light and an HMI with two screens. The screen Overview shows the three
 * lamps, starts and stops the cycle, and opens the screen Timing. The screen Timing sets the
 * green time between its limits, and goes back.
 *
 * Run it again after a change of the example:
 *
 *     npx tsx scripts/build-traffic-light-hmi-example.ts
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(__dirname, '..', 'resources', 'examples', 'traffic_light_hmi')

export const PROGRAM = `(* Traffic Light HMI: the traffic light with an operator screen. The screen Overview shows the lamps and starts or stops the cycle. The screen Timing sets the green time from 2 s to 30 s. *)

PROGRAM main
  VAR
    run : BOOL := TRUE;
    red AT %QX0.0 : BOOL;
    yellow AT %QX0.1 : BOOL;
    green AT %QX0.2 : BOOL;
    green_s : INT := 5;
    step : INT := 0;
    step_timer : TON;
    step_time : TIME := T#5s;
  END_VAR

(* The HMI keeps green_s between its limits. The program keeps it there too. *)
green_s := LIMIT(2, green_s, 30);

step_timer(IN := run, PT := step_time);

IF NOT run THEN
  step := 0;
ELSIF step_timer.Q THEN
  step := step + 1;
  IF step > 3 THEN
    step := 0;
  END_IF;
  step_timer(IN := FALSE);
END_IF;

CASE step OF
  0:
    red := TRUE; yellow := FALSE; green := FALSE;
    step_time := T#5s;
  1:
    red := TRUE; yellow := TRUE; green := FALSE;
    step_time := T#1s;
  2:
    red := FALSE; yellow := FALSE; green := TRUE;
    step_time := DINT_TO_TIME(INT_TO_DINT(green_s) * 1000);
  3:
    red := FALSE; yellow := TRUE; green := FALSE;
    step_time := T#2s;
END_CASE;

END_PROGRAM
`

export const OVERVIEW = `FUNCTION_BLOCK Overview EXTENDS HmiScreen
  VAR
    Body : HmiVerticalStack := (Gap := 16, Padding := 24);
    Title : HmiLabel := (Parent := 'Body', Text := 'Traffic light', Size := 24);
    Red : HmiLamp := (Parent := 'Body', Caption := 'Red', OnColor := COLOR.Red);
    Yellow : HmiLamp := (Parent := 'Body', Caption := 'Yellow', OnColor := COLOR.Yellow);
    Green : HmiLamp := (Parent := 'Body', Caption := 'Green', OnColor := COLOR.Green);
    Run : HmiToggleButton := (Parent := 'Body', OnText := 'Stop', OffText := 'Start');
    Timing : HmiButton := (Parent := 'Body', Text := 'Timing');
  END_VAR
  Red.Value := instance0.main.red;
  Yellow.Value := instance0.main.yellow;
  Green.Value := instance0.main.green;
  Run.Value := instance0.main.run;
  IF Timing.Clicked THEN HMI_Show(HMI_SCREEN#Timing); END_IF;
END_FUNCTION_BLOCK
`

export const TIMING = `FUNCTION_BLOCK Timing EXTENDS HmiScreen
  VAR
    Body : HmiVerticalStack := (Gap := 16, Padding := 24);
    Title : HmiLabel := (Parent := 'Body', Text := 'Timing', Size := 24);
    GreenTime : HmiNumericInput := (Parent := 'Body', Caption := 'Green time', Unit := 's', MinValue := 2, MaxValue := 30);
    Back : HmiButton := (Parent := 'Body', Text := 'Back');
  END_VAR
  GreenTime.Value := instance0.main.green_s;
  IF Back.Clicked THEN HMI_Back(); END_IF;
END_FUNCTION_BLOCK
`

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`

function build(): void {
  rmSync(ROOT, { recursive: true, force: true })
  mkdirSync(join(ROOT, 'pous', 'programs'), { recursive: true })
  mkdirSync(join(ROOT, 'devices'), { recursive: true })
  mkdirSync(join(ROOT, 'hmi'), { recursive: true })
  writeFileSync(
    join(ROOT, 'project.json'),
    json({
      meta: { name: 'Traffic Light HMI', type: 'plc-project' },
      data: {
        dataTypes: [],
        pous: [],
        configuration: {
          resource: {
            tasks: [{ name: 'task0', triggering: 'Cyclic', interval: 'T#20ms', priority: 1 }],
            instances: [{ name: 'instance0', program: 'main', task: 'task0' }],
            globalVariables: [],
          },
        },
        libraries: [],
        debugVariables: { global: [], pous: {} },
      },
    }),
  )
  writeFileSync(join(ROOT, 'pous', 'programs', 'main.st'), PROGRAM)
  writeFileSync(
    join(ROOT, 'devices', 'configuration.json'),
    json({
      deviceBoard: 'OpenPLC Simulator',
      communicationPort: '',
      runtimeIpAddress: '',
      selectedPlatformOptions: {},
    }),
  )
  writeFileSync(join(ROOT, 'devices', 'pin-mapping.json'), '{}\n')
  writeFileSync(join(ROOT, 'hmi', 'Overview.st'), OVERVIEW)
  writeFileSync(join(ROOT, 'hmi', 'Timing.st'), TIMING)
  writeFileSync(join(ROOT, 'hmi', 'settings.json'), json({ startScreen: 'Overview' }))
  console.log(`Wrote ${ROOT}`)
}

if (require.main === module) build()

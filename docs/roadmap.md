<div align="center">
  <a href="../README.md"><b>IOloom</b></a>
</div>

# The roadmap

[docs/milestones.md](milestones.md) holds each decision and the reason for
it. [docs/research.md](research.md) holds the facts and the risks behind the
plan. This file says in what order to build IOloom.

Each phase has a goal, the work in it, an exit test, and the release that
holds it. Do not start a phase until the phase it depends on passes its exit
test. The times are estimates for part-time work by one student. Each time
includes 20 percent for the faults that the phase finds.

P0 to P10 are complete, and 1.0.0 is out. [docs/spikes/p0.md](spikes/p0.md)
holds the results of P0. The phases after 1.0.0 close the gaps that the
course work found. 1.1.0 holds P11 (the HMI screens do not run on the
simulator yet), the plant model of P14, and P16 (only the Reference FMUs
run). 1.2.0 holds the rest of P11 to P14, the software part of P15, and the
FMU helper of P16, in one release instead of the four in the table. The exit
test of P15 on real hardware is still open, because no board is available.

---

## The order, and the reason for it

Three rules set the order.

**Risk first.** The simulator is the largest unknown, so P0 tests it before
any feature work.

**Class use early.** Each phase up to P5 adds a part that a student needs in
the automation course. P5 is the first phase where the schematic and the
program run together.

**A release at each phase.** Each phase ends with a minor release. A fault
gets a patch release at any time. [docs/releasing.md](releasing.md) gives the
rules.

---

## The four tracks

- **Integration (I):** close each gap between the schematic and the program.
- **Upstream fixes (F):** fix the open faults of OpenPLC Editor that affect
  IOloom work. Source: the 35 open issues on 2026-11-21. Issues about
  hardware, vendor protocols, and boards are out of scope.
- **Quality of life (Q):** features that make daily work faster.
- **Stability (S):** tests, fault fixes, and performance.

Imports, exports, and the builds for each operating system are part of the
phases. [Formats](#formats) and [Platforms](#platforms) list them in one place.

---

## The phases

| Phase | Goal | Exit test | Release | Weeks | Total |
|-------|------|-----------|---------|-------|-------|
| P0 | Spikes | Each spike has a written result. We choose the simulation path. | none | 2 | 2 |
| P1 | Course base and builds | An installer for each operating system installs, and it simulates a sample LD program with no network. | 0.1.0 | 3 | 5 |
| P2 | Symbols | Each of the 9028 elements loads, or gives a clear error. | 0.2.0 | 3 | 8 |
| P3 | Schematic | You draw a motor start circuit, save it, open it again, and export it to PDF. | 0.3.0 | 6 | 14 |
| P4 | Signals and links | A rename in the schematic changes the LD program. A contact in a rung jumps to its device. An I/O list goes out to Excel and back with no change. | 0.4.0 | 6 | 20 |
| P5 | Live schematic | A start-stop circuit runs in the schematic. | 0.5.0 | 4 | 24 |
| P6 | Plant and faults | A tank fill exercise runs with no hardware. A broken wire shows in the program. | 0.6.0 | 5 | 29 |
| P7 | PLC exchange | A project goes out as PLCopen XML, into a CODESYS-based tool, and back, with no lost POU. | 0.7.0 | 4 | 33 |
| P8 | Language fixes and quality of life | Each listed issue has a test that passes. | 0.8.0 | 3 | 36 |
| P9 | Schematic exchange and reports | A `.qet` project opens in IOloom and in QElectroTech after an export. A DXF export opens in LibreCAD. | 0.9.0 | 5 | 41 |
| P10 | Stability and packages | No fault of high severity is open. A release candidate holds for two weeks of real course work. | 1.0.0 | 4 | 45 |
| P11 | Upstream 4.4.0 | Each CI job passes on the merge. An HMI screen with a button and a lamp runs on the simulator. The four screens of project 1C run on the simulator, with the alarms of the program in the alarm list. | 1.1.0 | 4 | 49 |
| P12 | Language gaps for class | The ST program POU_2 of the class compiles with no change. A ladder contact on `%IX0.0` runs on the simulator. | 1.2.0 | 2 | 51 |
| P13 | SFC | The door exercise of the class (SFC_Ushtrimi1) is drawn as SFC, runs on the simulator with the active step shown, and goes through PLCopen XML and back as SFC. | 1.3.0 | 8 | 59 |
| P14 | Course tools | A student does seminars 5 to 8 and the traffic light in the Albanian interface. The truth table of seminar 7, exercise 1 agrees with the program. The pump station of project 1C runs on the plant model with two pumps, a varying demand, feedback, and each fault of its alarm list, and its counters keep their values after a power cycle of the simulator. | 1.4.0 | 8 | 67 |
| P15 | Real hardware for courses | The traffic light runs on a real board and reads an input of the class M251 over Modbus TCP. | 1.5.0 | 4 | 71 |
| P16 | Engineering exchange | Each format has a round-trip test. | 1.x | open | |

### P0: spikes

- Merge OpenPLC Editor v4.3.5 into this repository, with its history.
- Build on macOS with Apple Silicon.
- Run a sample project in the simulator.
- Test the WebAssembly path for the simulation.
- Read all 9028 `.elmt` files with a TypeScript reader, and draw them as SVG.
- Run the upstream build workflow for Windows and Linux in this repository.

### P1: course base and builds

- F1 and Q1 (see [the work items](#the-work-items)).
- Work offline. Hide the features that are out of scope.
- Builds for six targets: see [Platforms](#platforms).
- A release workflow that builds, hashes, and attests each file, and opens a
  draft release.

### P2: symbols

- `.elmt` reader, symbol model, SVG renderer.
- Library browser with search, in the languages of the element names.
- Import: one `.elmt` file, or a folder of them, into the user library.

### P3: schematic

- Q2 (see [the work items](#the-work-items)).
- Sheets, symbols, orthogonal wires, designations, title block.
- Save and load. Undo and redo.
- Export: SVG and PNG of one sheet, PDF of all sheets.

### P4: signals and links

- I1 (see [the work items](#the-work-items)).
- Import and export of the I/O list as CSV and XLSX.

### P5: live schematic

- I2 and F2 (see [the work items](#the-work-items)).

### P6: plant and faults

- I3 (see [the work items](#the-work-items)).
- Course exercises as example projects.

### P7: PLC exchange

- PLCopen XML (TC6) import and export. CODESYS, Machine Expert, TwinCAT, and
  Beremiz read this format.
- Import of OpenPLC Editor v3 projects.
- Import and export of one POU as a plain `.st` file.
- Export of single POUs, functions, function blocks, and UDTs (#648).
- I4 (see [the work items](#the-work-items)).

### P8: language fixes and quality of life

- F3 and Q3 (see [the work items](#the-work-items)).
- The test of each issue. The unit tests run in the unit test job of CI.
  The e2e tests run in the issue e2e job (`ci-e2e-issues.yml`), except
  `npm audit`, which the dependency audit job checks.

| Issue | Upstream | Test |
|---|---|---|
| #12 EXTENDS lost on compile | #1264 | `pou-header-clauses.test.ts`, `empty-pou-emission.test.ts` |
| #13 METHOD with its own VAR | #1265 | `pou-text-parser.test.ts` |
| #14 ABSTRACT and INTERFACE | #1266 | `pou-interface.test.ts`, `interface-emission.test.ts`, `e2e/interface-pou.spec.ts` |
| #15 Characters outside the Latin set | #1171 | `font-fallback.test.ts`, `system-fallback.test.ts`, `e2e/export-pdf-non-latin.spec.ts` |
| #16 C block with an installed library | #1107 | `arduino-cli-config.test.ts` |
| #17 Python block instances | #1131 | `generateSTCode.test.ts` |
| #18 A POU service for each window | #326 | `src/main/__tests__/pou-service-once.test.ts`, `window-reopen.handler.test.ts` |
| #19 `npm audit` fails | #946 | the dependency audit job of CI |
| #20 Parameters of a block call | #576 | `fb-call-parameters.test.ts`, `e2e/fb-call-parameters.spec.ts` |
| #21 Auto-connect in FBD | #539 | `auto-connect.test.ts`, `e2e/fbd-auto-connect.spec.ts` |
| #22 Delete unused elements | #552 | `find-unused.test.ts`, `e2e/find-unused.spec.ts` |
| #23 Initial value dialog | #1184 | `structured-initial-value.test.ts`, `initial-value-dialog.test.tsx`, `e2e/initial-value-dialog.spec.ts` |
| #24 Filter of the basic types | #620 | `variables-filter.test.tsx` |
| #25 Comments column for a UDT | #450 | `documentation-column.test.tsx` |
| #26 Examples on the start screen | #245 | `example-projects.test.ts`, `e2e/example-projects.spec.ts` |

### P9: schematic exchange and reports

- `.qet` project import and export.
- DXF import as a drawing, and DXF export of each sheet.
- PDF of all sheets with title blocks and a table of contents.
- Reports as PDF, CSV, and XLSX: parts list, terminal plan, wire list, cable
  list, I/O cross-reference.

### P10: stability and packages

- S1 (see [the work items](#the-work-items)).
- Release candidates `1.0.0-rc.N` before 1.0.0. The tag `v1.0.0-rc.1` built
  no release, because the build tools did not work with `tar` 8. The owner
  decided on 2026-12-05 to release 1.0.0 with no two-week hold of a release
  candidate. The upstream faults 1335, 1338, 1340, 1342, 1345, and 1347 are
  fixed in 1.0.0.
- Packages: a Homebrew cask in `Stiven-Gjekaj/homebrew-tap`, a Scoop
  manifest in `Stiven-Gjekaj/scoop-bucket`, and a winget manifest.
  The cask and the Scoop manifest are in their repositories from 0.9.0. The
  winget manifest waits: the owner decided on 2026-12-05 not to submit it
  yet.

The test of each item of S1:

| Item | Test |
|---|---|
| Read each of the 9028 elements | the symbols job of CI (`ci-symbols.yml`) |
| Round trip of each file in `ioloom/` | `schematic.test.ts`, `schematic-folder.test.ts`, and `example-files.test.ts` (the Tank Fill example saves byte for byte as it loads) |
| I/O list, CSV and XLSX | `io-list.test.ts`, `xlsx.test.ts`, `e2e/schematic-signals.spec.ts` |
| PLCopen XML | `parse-plcopen-xml.test.ts`, `e2e/plcopen-exchange.spec.ts` (with the TC6 schema) |
| One POU or data type as XML or ST | `element-exchange.test.ts`, `element-exchange-actions.test.ts` |
| QElectroTech project | `qet-import.test.ts`, and the exchange job of CI, through QElectroTech and back |
| DXF | `dxf-import.test.ts` (reads what the export writes), and the exchange job of CI, through LibreCAD |
| A schematic of 50 sheets | `src/ioloom/__tests__/performance-50-sheets.test.ts` |

The fault review of 2026-12-05:

- Issues: no issue of this repository is open.
- Code scanning: no alert is open.
- Dependabot: version overrides close the one critical alert and the high
  alerts of `ws` and `socket.io-parser` in the packaged app, and of
  `cross-spawn` in the build tools. `tar` stays on its last 7.x release,
  because node-gyp and electron-builder do not work with `tar` 8. So the
  high alerts that only `tar` 8 fixes stay open. They are in build tools
  only, and the installers do not hold `tar`. The audit job of CI now also checks the
  packages of `release/app`. Moderate and low alerts stay open in build
  tools only (`glob`, `minimatch`), and `elliptic`, which has no fix.

## After 1.0.0: the gaps for class and general use

The owner compared IOloom with the seminars of the automation course and
with the Machine Expert (SoMachine) project of the class on 2026-12-05. The
class uses a Schneider M251 (TM251MESE) with a TM3DM24R digital module, a
TM3AM6 analog module, and an HMISTO531 panel. About two thirds of the class
programs work in IOloom 1.0.0: logic, TON, TOF, TP, CTU, CTD, CTUD, retained
variables, traffic lights, analog scaling, IL, and ST. Each seminar exercise
of seminars 1 and 3 to 8 passed as a test on the IOloom compiler. These
phases close the rest.

The final project of the course has three levels, each a pump station with
the tank TK-101: 1A (basic, one pump, level switches, a 60 s alarm), 1B
(medium, two pumps that change after 10 starts, the transmitter LT-101 at
4 to 20 mA, three alarms with a reset, start and hour counters), and 1C
(advanced, as 1B with LSHH, a flow switch, pump feedback, five alarms, a
FAULT state, and an HMI with four screens). The control logic of all three
levels passed as tests on the IOloom compiler on 2026-12-05. The gaps are in
the HMI (P11) and in the plant model and the simulator (P14). Each item that
a project needs names the project.

### P11: upstream 4.4.0

OpenPLC Editor 4.4.0 adds operator screens (HMI) that are designed in the
editor, with buttons, lamps, numeric displays, and text inputs. The class
uses an HMI panel, so IOloom takes this release first. Each later phase then
builds on the new code.

- Merge the tag `v4.4.0` (489 commits after the last merge, about 1200
  files). Keep each IOloom seam, and follow the rules for upstream fixes.
- Run the full CI and each IOloom e2e test on the merge.
- Check course mode against the new screens: it hides only what a course
  does not use.
- A course example: the traffic light with an HMI screen.
- Check the widgets that project 1C needs on the simulator: a tank with the
  level in percent, a pump with its status, a numeric input that keeps a
  value between its limits (SP_LOW from 10 % to 70 %, SP_HIGH from 20 % to
  95 %, FLOW_VERIFICATION_TIME), a button for RESET, and buttons that go
  from one screen to another.
- The alarm list of 4.4.0 reads its alarms from a source and a service.
  Make sure that it shows the alarms of the program (BOOL variables such as
  ALM_01 to ALM_05) and their status on the simulator, and not only on
  Runtime v4. If it cannot, add a way to do this. Project 1C needs it.
- The course mode keeps the HMI designer visible, because project 1C asks
  for an HMI.

### P12: language gaps for class

- Direct addresses in the code, as the class writes them:
  `%QX0.0 := (%IX0.0 AND %IX0.1) OR (%IX0.2 AND %IX0.3);`. IEC 61131-3
  permits this, and CODESYS and Machine Expert accept it. The IOloom compiler
  refuses it today.
- Direct addresses as the operands of ladder contacts and coils, and of FBD
  boxes.
- BCD conversion. The compiler accepts `INT_TO_BCD`, but no library holds it,
  so the build fails late with a C++ error. Add the BCD functions, and report
  the late error to STruC++.

### P13: SFC

The class uses SFC for sequences. The SFC editor of OpenPLC Editor is an
empty stub, also in 4.4.0, and the compiler does not read the text form of
SFC. So IOloom draws SFC, and turns each chart into ST before it compiles.

- The SFC editor: steps, the initial step, transitions with a condition in ST
  or as a ladder rung, actions with the IEC qualifiers N, S, R, P, L, and D,
  alternative and parallel branches, and jumps.
- The step from a chart to ST, in the JSON to ST transpiler of the editor.
  Each step gets a flag `<step>.X` and a time `<step>.T`, as in IEC 61131-3.
- In a debug session, the chart shows the active steps and the condition of
  each transition.
- PLCopen XML: import and export SFC as SFC. Today an import keeps the SFC
  as an ST comment.
- Tests: the door exercise of the class (two steps, Hap and Mbyll, limit
  switches LS1 and LS2, a 60 s timer), a parallel branch, and each qualifier.

### P14: course tools

- The Albanian interface. IOloom has only English text today. Each text of
  the interface goes through i18n, so this adds a language file and a choice
  in the settings. A person who speaks Albanian checks the terms.
- A truth table: show the table of a rung or of a logic network, and check a
  program against a table that the student types. Seminars 5 to 7 start each
  exercise from a table.
- Analog inputs on the simulator: a slider sets the raw value of an input
  such as `%IW1`, and shows the scaled value next to it.
- Course examples from the seminars and from the class project: the
  exercises of seminars 5 to 8, the traffic light, the pressure sensor, and
  the SFC door (after P13). Each example has a short sheet that maps the
  addresses of the slides (`E 0.1`, `A 4.0`, `I:1/0`) to IEC addresses.
- The import of a real PLCopen XML export from Machine Expert, with a test
  file from the class.

The plant model and the simulator, for the pump station of the final
project (1A, 1B, 1C):

- More than one fill device on a tank. Projects 1B and 1C fill TK-101 with
  the pumps P-101A and P-101B. Today a tank has one fill device and one
  drain device.
- A demand that no PLC output drives. In 1B and 1C other processes take
  water, and the flow changes with time. Let the teacher set a drain flow,
  or a profile of drain flows, that runs while the plant runs, and change
  it in a debug session.
- A level switch that is TRUE below its level, and a switch with a
  normally closed contact. LSL of 1A, 1B, and 1C operates below its level.
  Today each switch is TRUE at or above its level.
- A transmitter with a live zero: a raw value at 0 % and a raw value at
  100 %, for example 4 mA and 20 mA. Today the raw value starts at 0, so a
  broken wire looks like an empty tank. Projects 1A, 1B, and 1C scale
  LT-101, and the sensor fault ALM-03 of 1B finds a value below 4 mA.
- Faults of analog signals: a value that is stuck, and a value out of the
  range. Today the stuck fault takes only BOOL signals. Project 1B needs
  this for ALM-03.
- Feedback signals: an input that is TRUE while the plant runs a device,
  such as PUMP_FEEDBACK of a pump, and a flow switch that is TRUE while a
  fill device runs, such as FS-101 (FLOW_OK). A tripped pump then gives no
  feedback and no flow. Project 1C needs this for ALM-04 and ALM-05. Today
  the plant gives only the switches and the transmitter of a tank.
- A power cycle of the simulator: a command that stops and starts the
  simulated PLC. The variables that are not retained go back to their
  initial values, and the RETAIN variables keep their values. Projects 1A,
  1B, and 1C must start in STOPPED after a power loss, and 1C must keep its
  start counters and run hours. Today the simulator uses the weak retain
  fallback, so a RETAIN variable starts at its initial value.

### P15: real hardware for courses

Each item needs the boards first. The owner chooses them with the school.

- Build, upload, and debug on two or three boards that run OpenPLC, for
  example an Arduino Opta and a Raspberry Pi with the OpenPLC Runtime. Write
  down what works.
- A link from the PLC I/O cards of the schematic to the terminals of the real
  board, so the drawing agrees with the wiring.
- Use the class M251 as remote I/O over Modbus TCP, with IOloom as the
  controller. The M251 has Modbus TCP, and IOloom has a Modbus master.
- A course example for each board.

Out of scope: a download into Siemens, Schneider, or Rockwell PLCs. Their
firmware and download protocols are closed. The way to them is the PLCopen
XML export (P7) and Modbus or OPC UA.

### Items with no phase

- Code signing for macOS and Windows. It costs money each year, so it waits
  for the owner.
- winget. It waits for the owner.
- The OPC UA picker does not show the STRUCT types of an installed library.
  Course mode hides OPC UA.
- Some high advisories of `tar` stay open in the build tools until node-gyp
  and electron-builder accept `tar` 8.

### P16: engineering exchange

Each item needs a decision before work starts.

- AutomationML (IEC 62714) import and export. This standard holds the plant,
  the devices, and the PLC links in one file.
- FMU import (FMI 2.0 and 3.0), for plant models from Modelica tools such as
  OpenModelica.
- Candidates that touch vendor formats: Rockwell L5X and Siemens SimaticML.
  These are formats and not protocols, but they map vendor instructions.

---

## Formats

| Format | Import | Export | Phase |
|--------|--------|--------|-------|
| QElectroTech element (`.elmt`) | yes | no | P2 |
| SVG and PNG, one sheet | no | yes | P3 |
| PDF, all sheets | no | yes | P3, title blocks in P9 |
| I/O list (CSV, XLSX) | yes | yes | P4 |
| PLCopen XML (TC6) | yes | yes | P7, SFC as SFC in P13 |
| OpenPLC Editor v3 project | yes | no | P7 |
| Structured Text (`.st`), one POU | yes | yes | P7 |
| QElectroTech project (`.qet`) | yes | yes | P9 |
| DXF | yes, as a drawing | yes | P9 |
| Reports (PDF, CSV, XLSX) | no | yes | P9 |
| AutomationML (`.aml`) | yes | yes | P16 |
| FMU (FMI 2.0, 3.0) | yes | no | P16 |
| DWG | no | no | out of scope |

---

## Platforms

Builds start in P1. Each release holds all six.

| Operating system | Architectures | Files |
|------------------|---------------|-------|
| macOS 12 and later | arm64, x64 | `.dmg`, `.zip` |
| Windows 10 and 11 | x64, arm64 | `.exe` installer |
| Linux (glibc 2.31 and later) | x64, arm64 | `.AppImage`, `.deb` |

- Each release has `SHA256SUMS` and an attestation of build provenance for
  each file.
- The builds carry no code signing certificate yet. macOS shows a Gatekeeper
  warning, and Windows shows a SmartScreen warning.
  [docs/releasing.md](releasing.md) says how to pass them.
- Homebrew and Scoop install each stable release from 1.0.0. winget waits
  for the owner.

---

## The work items

**I1: integration in P4**

- Signal table, PLC I/O card, link from a signal to a global variable.
- Rename in both directions, with undo, through a parser and not a text
  search.
- Wire check: compare the hand links with the wires. Report each difference.
- Cross-references: a contact in a rung shows the sheet and position of its
  device (for example `-S1 /3.4`). A device lists the rungs that use it. A
  click jumps between the two.
- Polarity check: warn when a normally closed contact in the field and the
  contact type in the program do not agree.
- Create from either side: draw a PLC I/O card from the signal table, or
  create the variable list from the schematic.
- Where-used list for each signal.

**I2: integration in P5**

- Live state on symbols: lamps, coils, contacts.
- Live analog values on the schematic.
- Force a signal from the schematic.

**I3: integration in P6**

- The plant connects to devices in the schematic, not to bare addresses.
- Fault injection: a broken wire, a stuck sensor, a tripped overload.

**I4: integration in P7**

- PLCopen XML export with the signal comments.

**F1: upstream fixes in P1 (course critical)**

The numbers in F1, F2, F3, Q1, and Q3 are upstream issues. Each one has an
issue in this repository that names the upstream number.

- #1172: a library that you remove stays in `project.json`, and the compiler still asks for it.
- #1202: the ladder editor cannot make nested parallel branches.
- #1232: local constants are not in the auto-completion list.
- #553: rising or falling edge on a negated contact.
- #1189: the serial port stays busy after the debugger disconnects.
- #1188: the CLI debug daemon fails on Windows with "Malformed daemon config".

**F2: upstream fixes in P5 (simulation and debug)**

- #585: an array is not green in the debugger.
- #536: online view of the program.
- #557: step through the program.

**F3: upstream fixes in P8 (language)**

- #1264: `EXTENDS` on a project function block is lost when compiling.
- #1265: a `METHOD` with its own `VAR` block breaks the POU parser.
- #1266: the editor refuses `FUNCTION_BLOCK ABSTRACT` and `INTERFACE`.
- #1171: print and export drop characters outside the Latin set (for
  example the degree sign in `℃`).
- #1107: a C function block fails to compile with an installed library.
- #1131: many instances of one Python function block are not independent.
- #326: each window creates a new POU service.
- #946: `npm audit` fails.

**Q1: quality of life in P1**

- #443: autosave, default 10 minutes.
- #496: keyboard shortcuts.
- A course mode that hides cloud, Modbus, EtherCAT, OPC UA, and board
  features.

**Q2: quality of life in P3**

- Grid snap, copy and paste, multi-select, align, zoom to fit.
- Automatic wire numbers and device designations.
- Find a device by name.

**Q3: quality of life in P8**

- #576: auto-completion of function block parameters.
- #539: auto-connect in FBD.
- #552: delete unused variables, functions, and function blocks.
- #1184: a dialog for initial values of function block and struct
  variables.
- #620: filter for basic data types in the FBD view.
- #450: a comments column in the UDT structure editor.
- #245: example projects on the start screen.

**S1: stability in P10**

- Read each of the 9028 elements in a test.
- Save and load round-trip tests for each file in the `ioloom/` folder.
- Round-trip tests for each format that IOloom imports and exports.
- Performance test with a schematic of 50 sheets.
- A fault review of all open issues in this repository.

---

## Rules for upstream fixes

- Fix the fault in IOloom first. Add a test.
- Each fix is a separate commit, so it can go to upstream as a pull request.
- A pull request to upstream needs the Autonomy CLA. The human decides for
  each pull request.
- Before work on an issue, check that upstream did not fix it in a newer
  release tag.
- Do not do the work in an issue that upstream marks for a person who helps
  for the first time.

## Upstream releases

- IOloom merges a new upstream release tag, not the upstream `main` branch.
- The merge goes into the next minor release of IOloom.
- An upstream security fix gets a patch release of IOloom at once.
- Each release note names the upstream tag that it holds.

---

## Open questions for the human

1. Must the sample projects follow the exercises of your course? If yes, send
   one exercise for P6.
2. Code signing costs money: an Apple Developer ID is 99 USD each year, and a
   Windows certificate costs more. Do the releases stay unsigned?
3. Which boards can the school buy or lend for P15? Open on 2026-12-05: the
   owner asks the teacher. The fallback is a Raspberry Pi with the OpenPLC
   Runtime.
4. The Albanian terms of the interface in P14: the owner reads the word list
   and uses the terms of the course.
5. A PLCopen XML export of the class project from Machine Expert (Project,
   Export PLCopenXML) for P14. Machine Expert runs only on Windows, so the
   export comes from a lab PC when one is free. It is optional: without it,
   the import test uses the CODESYS dialect that P7 already tests.

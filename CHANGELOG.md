# Changelog

Each release of IOloom. [docs/releasing.md](docs/releasing.md) gives the rules
of the versions and the codenames.

## Unreleased

## 1.5.1 "Ohm" (2027-01-01)

This release corrects the update check after the move of the repository.

### Fixed

- The update check accepts a release file from `ZeroWarnings/IOloom` and from
  `Stiven-Gjekaj/IOloom`, because the repository moved to the ZeroWarnings
  organization. Version 1.5.0 and earlier versions accept the old owner only.
  They say "IOloom is up to date" when there is a new version. Download this
  version from the
  [releases page](https://github.com/ZeroWarnings/IOloom/releases/latest).

### Security

- The update check refuses a download address with a path that leaves the
  IOloom repository.
- ws, js-yaml, axios, semver, tar, css-select and htmlparser2 are at versions
  that fix the open advisories.

## 1.5.0 "Ohm" (2026-12-12)

This release imports Rockwell L5X and Siemens SimaticML files. It finishes
roadmap P16.

### New

- File > Import POUs and Data Types reads Rockwell L5X files and Siemens
  SimaticML files. The import changes the blocks and data types to IEC
  Structured Text, and it gives a warning for each part that it cannot
  change. [docs/vendor-import.md](docs/vendor-import.md) says what it reads.

### Security

- postcss-selector-parser, @humanfs/node, @babel/core and css-what are at
  versions with no open advisory. These packages are build tools only.

## 1.4.0 "Neutral" (2026-12-11)

This release holds OpenPLC Editor 4.4.1, the upstream tag `v4.4.1`.

### New

- The OPC UA picker and the debugger show the STRUCT types of an installed
  library. The debugger also shows and forces the enumerated types of a
  library.
- An upload to a target that is not connected offers to connect first.

### Fixed

- The remote device form showed EtherCAT in course mode. Course mode hides it
  again.
- A table of many variables read the library list once for each row. A row
  now reads it only for a type that can have members.
- A ladder project saved the rung view in a form that marked the project as
  changed when it opened. It now opens clean.
- PLCopen XML keeps the Python and C++ body languages through an export and
  an import, and warns about a body language that it does not know.
- A library archive with a bad field or with no chunks no longer stops the
  load of the other libraries.
- A dialog that opens while another dialog is on screen waits behind it.
- On macOS, Delete POU is now Cmd+Shift+Backspace.

### Security

- The package manager reads a package with yauzl. It refuses a symbolic link,
  a backslash in a name, and a package with too many entries.
- fast-xml-parser, ajv and pbkdf2 are at versions with no known moderate
  fault. minimatch and glob are at versions with no open advisory.
- The release build checks the Electron fuses of each installer.

## 1.3.0 "Megger" (2026-12-06)

This release removes the Autonomy Edge features and fixes four faults that the
final projects of the course found.

### Changed

- IOloom has no Autonomy Edge account. The sign-in, the cloud projects, version
  control (which works on cloud projects only) and the AI assistant (which runs
  through the account) are gone from the interface. Local projects do not
  change.
- Help > Documentation and Help > Community support open the IOloom repository.

### Fixed

- The faults and the tank levels of the plant model went on to the next
  project that opened. They now start again with each project.
- Release in the live view of a signal kept the last forced value of an input
  on the simulator. A released input now goes back to FALSE or 0, as an open
  contact gives.
- The symbol name under the properties of a device showed the first name in
  the symbol file, which is Arabic for most QElectroTech symbols. It now shows
  the name in the language of the interface, else in English.
- The HMI designer opened each screen on the Browser device of 640 x 400. It
  now opens each screen on the device that you chose last, also after a
  restart.

## 1.2.0 "Latch" (2026-12-06)

This release closes the gaps for class work: direct addresses, SFC, the
Albanian interface, the course tools, live HMI screens on the simulator, board
maps with Modbus TCP remote I/O, and real FMUs.

### New

- Direct addresses: ST, IL, ladder and FBD can use `%IX0.0`, `%QX0.1`,
  `%IW0` and the other direct addresses with no variable. A debug session
  shows the value of each direct address in the editor and in the debug tree.
- The IEC BCD conversion functions, as a library that IOloom installs.
- SFC: the SFC editor draws steps, transitions, actions, branches and jumps.
  The program compiles through readable ST, and a debug session shows the
  active steps. SFC charts go through PLCopen XML and back as SFC.
- The interface in Albanian. Display > Language selects English or Albanian.
  [docs/glossary-sq.md](docs/glossary-sq.md) holds the terms.
- The truth table of BOOL ladder and FBD logic, with a check against a table
  that the student types.
- Sliders for the analog inputs of the simulator, with a scaled value.
- The course examples of seminars 5 to 8 and a pressure sensor example.
- The import of a Machine Expert PLCopen export reads its CODESYS parts.
- The HMI screens run live on the simulator during a debug session, with the
  alarm list. The simulator program has a real-time clock.
- Board maps: the signal table selects a board and shows the board terminal
  of each signal.
- Remote I/O over Modbus TCP: during a debug session, the simulator reads and
  writes the I/O of a remote device. A course example shows a traffic light
  with remote I/O.
- Each FMU runs in its own helper process. An FMU with a binary for the
  computer runs, not only the Reference FMUs. A fault of an FMU stops only
  that FMU.
- AutomationML carries the pump station fields of a tank.

### Known limits

- Remote I/O and the board maps are not tested on real hardware yet.
- Some messages of the signal checks are still in English.

## 1.1.0 "Kelvin" (2026-12-06)

IOloom now holds OpenPLC Editor 4.4.0. This release also adds the plant model
of the pump station projects, and the AutomationML and FMU exchange.

### New

- OpenPLC Editor 4.4.0: the HMI designer, for operator screens with buttons,
  lamps, numeric displays and inputs, tanks, pumps, and an alarm list. The
  screens run on the OpenPLC Runtime v4 and on boards with a local panel.
  Course mode keeps the designer. A course example shows a traffic light with
  an HMI screen.
- The simulator runs as WebAssembly in its own thread. It needs no Arduino
  core.
- The plant model: a tank can have more than one fill device and drain
  device, for example two pumps. A demand takes water from a tank with no PLC
  output, and the teacher can change it during a debug session. A level
  switch can operate below its level and can have a normally closed contact.
  A level transmitter can have a live zero, for example 4 mA, so a broken
  wire does not read as an empty tank.
- Faults of analog signals: a stuck value and a value out of range.
- Feedback signals and flow switches: an input is TRUE while the plant runs a
  device, for example the feedback of a pump. A tripped pump gives no
  feedback and no flow.
- A power cycle of the simulator, on the Plant page. RETAIN variables keep
  their values, and each other variable starts again from its initial value.
- AutomationML (CAEX 3.0): the schematic editor exports the devices, the
  signals and their PLC links, the wires, and the tanks as one `.aml` file,
  and imports such a file into an empty schematic.
- FMU (FMI 2.0 and 3.0): the schematic editor imports an FMU, lists its
  inputs, outputs, and parameters, and links them to signals. During a debug
  session, the FMU drives the inputs of the program and reads its outputs.

### Fixed

- Find Unused did not open the results panel.

### Known limits

- The HMI screens do not run on the simulator yet. A later release adds
  this.
- IOloom runs only the Reference FMUs (BouncingBall, Dahlquist, VanDerPol,
  Stair, and Feedthrough) for now. Another FMU links to signals and saves
  with the project, but does not run yet.

## 1.0.0 "Jumper" (2026-12-05)

The first stable release of IOloom. From this release, a minor release opens
each project of an older 1.x release. Report each fault as an issue.

### New

- Display > Zoom makes the whole window larger or smaller, from 50 % to
  200 % (upstream issue 1335). The keys are Ctrl or Cmd with `=`, `-`, and
  `0`. IOloom keeps the zoom after a restart.
- Install IOloom with Homebrew on macOS (`brew install --cask
  stiven-gjekaj/tap/ioloom`) or with Scoop on Windows (`scoop install
  stiven-gjekaj/ioloom`). The packages follow the stable releases.
- Tests for the stability of 1.0.0: the files of a real project load and save
  byte for byte, and a schematic of 50 sheets saves, draws, exports, and
  builds its reports in a short time.

### Fixed

- In a ladder or FBD debug session, an element on a member of a Global
  Variable List or of a global struct always showed FALSE (upstream issue
  1340). It now shows the live value.
- In a ladder debug session, the live value of a block pin variable covered
  the name of the variable, or was cut off (upstream issue 1338). The value
  now goes on a line above the name.
- The debugger did not expand a variable whose STRUCT type comes from an
  installed library (upstream issue 1347).
- Save As refused a folder that holds a project, so a project retrieved from
  a PLC could not replace an existing project (upstream issue 1342). Save As
  now replaces the project after you confirm. It still refuses a folder with
  other files.
- A test shows that a user library with a TON block builds into the firmware
  (upstream issue 1345). The fault of OpenPLC Editor does not occur in
  IOloom.
- The packaged app had `ws` and `socket.io-parser` versions with open
  advisories of high severity. CI now audits the packages of the installers
  too.
- The build tools had `cross-spawn` and `tar` versions with open advisories of
  critical severity. Some high advisories of `tar` stay open, because the
  build tools do not work with the `tar` release that fixes them. The
  installers do not hold `tar`.

## 0.9.0 "Interlock" (2026-12-05)

### New

- QElectroTech projects: the schematic editor exports the schematic as a
  `.qet` project, and imports a `.qet` project as new sheets. The import
  reads the projects of QElectroTech 0.80 and later.
- DXF: the schematic editor exports the sheet as a DXF drawing for LibreCAD
  and other CAD tools, and imports a DXF drawing onto a new sheet.
- The PDF of the schematic starts with a table of contents.
- Reports of the schematic as PDF, CSV, or XLSX: the parts list, the terminal
  plan, the wire list, the cable list, and the I/O cross-reference.

## 0.8.0 "Hysteresis" (2026-12-05)

The language fixes and the quality of life items of phase P8 (issues #12 to
#26) came in earlier releases. This release closes the phase: each issue has
a test, and CI runs it.

### New

- CI runs the e2e test of each issue of phase P8 in a new job, Issue E2E.
- A test keeps one POU service for the main process (issue #18). Before, no
  test held this fix.
- The roadmap lists the test of each issue of phase P8.

## 0.7.0 "Galvanometer" (2026-12-04)

### New

- PLC exchange with PLCopen XML. An export names the project, carries the
  global variable lists in the form that CODESYS reads, and gives each global
  variable of a signal the comment and the place of the signal in the
  schematic. The file holds to the TC6 schema.
- The importer reads the PLCopen XML that CODESYS writes, and the
  configuration that OpenPLC Editor v3 writes. An import loses no POU: an SFC body
  comes in as an ST comment with the original XML, and a warning names it.
- Open an OpenPLC Editor v3 project: File, Open accepts its folder and
  imports its `plc.xml`.
- Export one POU or data type from the project tree, as PLCopen XML with the
  elements that it uses, or as Structured Text. File, Import POUs and Data
  Types adds the elements of such a file to the open project.

### Fixed

- A PLCopen export and import lost an FBD in/out variable box.

## 0.6.0 "Fuse" (2026-12-03)

### New

- The plant model: the Plant page of the schematic editor has tanks. A tank
  links to devices of the schematic: the device that fills it, the device
  that empties it, level switches, and a level transmitter. While a debug
  session runs, the tank fills and empties with the outputs of the program,
  and its switches and transmitter give their values to the inputs.
- Faults for the exercises: break a wire (select it on the sheet), trip a
  device (select it), or make an input sensor stick at TRUE or FALSE. The
  program sees the fault: a broken wire to a sensor reads FALSE. The sheet
  shows a broken wire and a tripped device in red, and the Plant page lists
  the faults.
- The course example Tank Fill on the start screen: a program, a schematic
  with its I/O cards, signals and wires, and a tank. It runs on the
  simulator with no hardware.

## 0.5.0 "Encoder" (2026-12-03)

### New

- The live schematic. While a debug session runs, the schematic shows the
  state of each signal on its devices: a lamp, a coil, or a contact is green
  when its signal is TRUE. Each channel of a PLC I/O card shows the state of
  its signal at its terminal.
- Live analog values: the value of an INT or REAL signal shows as text next
  to its device and its card channel.
- Force a signal from the schematic: the properties of a device and the
  signal table have Force TRUE, Force FALSE, and Release buttons, and a value
  field for an INT or REAL signal. A forced value has its own colour.

## 0.4.0 "Diode" (2026-12-01)

### New

- The signal table: the "Signals" tab of the schematic editor. A signal is
  the shared tag of the schematic and the program. It has a name, a type
  (BOOL, INT, REAL), a direction (I or Q), a comment, a channel of a PLC I/O
  card, and a device in the field.
- A signal and its global variable have the same name. A rename on one side
  renames the other side, the VAR_EXTERNAL declarations, and each use in the
  ladder, FBD, ST, and IL code. The rename reads the ST and IL text with a
  lexer, so it does not change a comment, a string, or the member of a
  structure. An undo in the schematic takes the program back too.
- Cross-references: each ladder contact and coil of a signal shows the sheet
  and the column of its device, for example `-S1 /3.4`. A click opens the
  schematic at the device. A selected device lists the rungs that use its
  signals, and a click opens the rung.
- A where-used list for each signal in the signal table.
- Create from either side: "Signals from cards" adds a signal for each free
  channel of a card, "Cards for signals" places the PLC I/O cards for the
  signals with no channel, and "Create variables" adds a global variable for
  each signal, with the address of its channel.
- The wire check compares the links of the signal table with the wires, and
  reports each difference.
- The polarity check warns when the program reads a normally closed field
  contact with a negated contact.
- Export of the I/O list as CSV or XLSX, and import of it. An export and an
  import with no edit give no change.

## 0.3.0 "Contactor" (2026-11-30)

### New

- The schematic editor. "Open schematic" in the symbol library opens it in a
  tab. Pick a symbol in the library, then click on the sheet to place it.
- Sheets of A3 landscape with a frame of columns and rows, and a title block
  with the title, the project, the author, the date, the revision, and the
  sheet number. Add and delete sheets in the sheet tabs.
- Wires with only horizontal and vertical segments. Click a terminal, click
  points for the bends, then click the other terminal.
- Device designations such as `-K1`. A new device gets the letter of its
  symbol (IEC 81346-2) and the next free number. Type the designation of
  another device to join it, for example the contact of a relay to its coil.
- Wire numbers: each net gets a number. A number that you set is used for the
  whole net.
- Grid snap, multi-select with Shift and with a box, move with the mouse or
  the arrow keys, rotate (R), delete, copy and paste, align, zoom to fit (F),
  undo and redo, and find a device by its designation or description.
- Export of one sheet as SVG or PNG, and of all sheets as one PDF.
- The schematic is saved with the project, in the `ioloom/` folder: one file
  for each sheet, and a copy of each symbol, so a project opens with no
  library.

## 0.2.0 "Busbar" (2026-11-30)

### New

- The symbol library, in the explorer. It shows the symbols of three
  libraries: the IOloom PLC cards, the QElectroTech collection, and your own
  library. The search finds a symbol by its name in any language, by its
  folder, or by its file name.
- The installers hold the QElectroTech element collection: 9028 symbols at a
  pinned commit, with its license and credit files. It works with no network.
- Generic PLC I/O cards: digital inputs and outputs with 8 or 16 channels,
  analog inputs with 4 channels, and analog outputs with 2 channels. The name
  of each terminal is its channel, such as `DI3`.
- Import of one `.elmt` file, or of a folder of them, into your own library.
  A file that does not load gives a clear error and stays out.
- CI reads and draws each element of the QElectroTech collection.

## 0.1.0 "Ampere" (2026-11-29)

### New

- The plan: research, architecture, data model, and roadmap.
- Course mode, in the Display menu. It hides the cloud account, version
  control, the AI assistant, board packages, Modbus, EtherCAT, OPC UA, and S7.
  It hides screens only: a project keeps its settings and builds the same way.
- Single stepping on the simulator and on Arduino boards. In a debug session,
  Pause holds the PLC between two scans, Step runs one scan, and Resume lets
  it run again. Build and upload the program again to use it on a board.
- The online view: during a debug session, the editor panel has a green
  border and an "Online" badge.
- A release workflow. A tag builds the six installers, writes `SHA256SUMS`,
  attests the build provenance of each file, and opens a draft release. The
  installers hold the arduino:avr core, so the simulator works with no
  network.

### Changed

- The app is IOloom: its own name in the window, the menus, and the messages,
  its own app ID and Linux package name, and its own settings folder. It
  installs next to OpenPLC Editor and does not replace it or read its settings.
- The update check reads the IOloom releases, not the OpenPLC Editor releases.

### Fixed

- The Windows installer did not build: the check for an open editor read a
  flag that no step set.

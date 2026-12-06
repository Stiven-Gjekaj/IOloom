<div align="center">
  <a href="../README.md"><b>IOloom</b></a>
</div>

# Architecture and data model

## 3. Architecture

### 3.1 Principle

The fork stays close to upstream. All new code is in new folders. Upstream
files change only at a small number of "seams".

    src/ioloom/
      model/        signal list, schematic model, schemas (no React, no Electron)
      qet/          .elmt reader, later .qet reader
      schematic/    schematic editor (React, @xyflow/react or SVG)
      sim-bridge/   link from the simulation I/O image to the schematic and plant
      plant/        tank and conveyor models
      export/       PDF, DXF, reports, PLCopen
      seams/        the only code that imports upstream modules

Seams (upstream files that change):

1. Navigation: add a "Schematic" tab and a "Signals" table.
2. Address registry: IOloom registers a PLC module as a consumer with its
   channels.
3. Variables: create and rename global variables from signals.
4. Simulation: read and write the I/O image of the running program.
5. Project files: add `ioloom/` to the list of project folders.

The `model/` folder has no dependency on upstream. Tests for it run with no
Electron.

### 3.2 Simulation

Target design: STruC++ output compiled to WebAssembly, run in a worker. One
scan cycle is: copy inputs into the I/O image, run the program, copy the
outputs. The plant model steps in the same loop with the same time step. The
schematic shows the outputs (lamps, coils) and lets you click inputs (push
buttons, limit switches).

Fallback: keep the Arduino Mega emulator and map signals to emulated pins.

The milestone M0 decides between the two.

## 4. Data model

### 4.1 Files

IOloom adds one folder to the OpenPLC project folder. The upstream files do
not change format. IOloom also adds `pous/interfaces/`: one `.st` file for each
INTERFACE POU (upstream issue 1266). The upstream editor does not read that
folder.

    project.json, devices/, pous/, datatypes/     upstream, unchanged
    pous/interfaces/                              INTERFACE POUs, IOloom only
    ioloom/
      ioloom.json        format version, settings
      signals.json         the shared signal list
      devices.json         schematic devices (designations, properties)
      sheets/<id>.json     one file for each sheet: symbol placements, wires
      symbols/<id>.json    project copy of each symbol that the project uses
      plant/<id>.json      plant models and their links to signals

JSON with one file for each sheet gives small git diffs. Each file has a
`formatVersion`. Each entity has a UUID.

### 4.2 Entities

    Symbol        a drawing and its terminals. Comes from a .elmt file.
                  Fields: id, source (path and UUID of the .elmt), graphics,
                  terminals[{id, name, position, orientation}], ioRole?

    Device        one real item, for example -S1 (push button) or -K1 (relay).
                  Fields: id, designation, description, properties.
                  A device can have many symbols on many sheets (a coil and its
                  contacts).

    Placement     one symbol of one device on one sheet.
                  Fields: id, deviceId, symbolId, sheetId, position, rotation.

    Wire          a connection between two terminals.
                  Fields: id, from{placementId, terminalId}, to{...},
                  wireNumber, points[].

    PlcModule     a device that is a PLC I/O card. Its channels are the
                  terminals of its symbols with a channel name: DI0, DQ0,
                  AI0, AQ0, and so on. IOloom finds them in the symbols, so
                  the model has no separate record.

    Signal        the shared tag. This is the link.
                  Fields: id (UUID, never changes), name (IEC identifier),
                  dataType (BOOL, INT, REAL), direction (I, Q), comment,
                  channel {deviceId, terminal}?, fieldDevice {deviceId}?.
                  The global variable of the signal is the one with the
                  same name.

### 4.3 Rules

- The link key of a signal is its UUID. The schematic links a channel and a
  field device to the signal by UUID, never by name.
- The name of the signal and the name of the global variable are the same.
  A rename changes both in one operation. The seam
  `src/ioloom/seams/signal-program.ts` watches the two stores. When a signal
  gets a new name, it renames the global variable, the VAR_EXTERNAL
  declarations, and each use. When the global table renames the variable of
  a signal, the signal follows. An undo of either side goes back the same way.
- A POU uses a global variable when it declares it as VAR_EXTERNAL. A POU
  with a local variable of the same name does not change.
- The rename reads ST and IL text with a lexer
  (`src/ioloom/program/st-lexer.ts`). It does not change a comment, a string,
  a pragma, a typed literal, or the member of a structure.
- The IEC address (`%IX0.0`) is the location of the global variable. IOloom
  does not store it in the signal. "Create variables" gives each new
  variable the address of its channel: the cards of one kind fill one address
  space in device order, 8 bits for each byte of a digital card and one word
  for each analog channel.
- The signal table links a signal to a channel by hand. The wire check
  compares the hand links with the wires and reports each difference.
- Limits: the rename does not change a global variable list (GVL), the debug
  variable list, or a server configuration that names the variable.

### 4.4 The live schematic

- The live schematic uses the debugger of the editor. It does not read the
  I/O image directly. The seam `src/ioloom/seams/schematic-live.ts` gives the
  debug polling the key of the global variable of each signal
  (`Config0:<name>`) while the schematic tab is the active editor. The
  polling hook (`useDebugPolling.ts`) adds these keys to the variables that
  it polls.
- The same seam copies the polled values into the live view of the schematic
  (`src/ioloom/schematic/live.ts`). A device in the field of a signal shows
  the state of the signal: green when a BOOL value is TRUE. A card channel
  shows the state of its signal at its terminal. An INT or REAL value shows
  as text next to the device. A forced value has its own colour, as in the
  ladder editor.
- The force buttons of the device properties and of the signal table force
  the global variable through the debug protocol, with the force function of
  the editor. A release gives the variable back to the program.
- Limits: a signal with no global variable has no live state. The schematic
  does not lock its editing during a debug session.

### 4.5 The plant model and the faults

- A tank of the plant model is in `ioloom/plant/<id>.json`. It links to
  devices of the schematic, not to addresses: a fill device, a drain device,
  level switches, and a level transmitter. The signals of these devices carry
  the values to the program.
- The plant runs in the renderer while a debug session runs
  (`src/ioloom/seams/plant-run.ts`, every 200 ms). Each step reads the
  outputs of the PLC from the live view, steps the tanks
  (`src/ioloom/model/plant.ts`), and forces the input signals that change.
  While the plant has a tank or a fault, the debugger polls the signals on
  each tab, not only on the schematic tab.
- The faults are part of an exercise, not of the project. They stay in the
  memory of the app (`src/ioloom/schematic/plant-run.ts`):
  - A broken wire cuts each signal whose channel and field device the wires
    no longer join. A cut input reads FALSE (or 0). A cut output does not
    drive its device.
  - A stuck sensor gives its stuck value to its input signal.
  - A tripped device does not run, and its input signals read FALSE (or 0).
- Limits: the plant writes its values with the force of the debugger, so a
  forced input of the plant shows as forced. The plant has tanks only. A
  conveyor comes later.

### 4.6 PLC exchange

- A project goes out as PLCopen XML (TC6 2.01) and comes back in. The file
  holds to the TC6 schema, which CODESYS, Machine Expert, TwinCAT, and
  Beremiz read. The schematic e2e job of CI validates an export against the
  schema from Beremiz at a fixed commit.
- What goes out besides the POUs, the data types, and the configuration:
  - The headers name the project and IOloom.
  - The global variable lists go into an `addData` entry with the name
    `http://www.3s-software.com/plcopenxml/globalvars`. CODESYS writes and
    reads its lists in this form. PLCopen XML has no element for a list.
  - A global variable of a signal has the comment of the signal and the
    place of the signal in the schematic, for example
    `Start push button (-S1 at -A1 DI3)` (work item I4,
    `src/ioloom/seams/signal-export.ts`).
- What the importer reads besides its own dialect:
  - The dialect of CODESYS: TC6 2.00, text in an `<xhtml>` element, and the
    global variable lists in `addData`, in the project or in the resource.
  - The configuration of OpenPLC Editor v3 and Beremiz: more than one
    resource, and global variables in the configuration and in each
    resource. A block with a qualifier, for example `constant="true"`,
    becomes a global variable list, because a plain global has none.
  - An FBD in/out variable box.
- An SFC body goes out and comes back as SFC (see 4.10).
- An import loses no POU. A body that IOloom cannot read comes in as an ST
  body that is a comment with the original XML, and a warning names the
  POU.
- A folder with a `plc.xml` and no `project.json` is an OpenPLC Editor v3
  project. File, Open imports its `plc.xml`. The first save writes the
  IOloom files next to it and does not change the v3 files.
- Single elements (upstream issue 648): the project tree exports a POU or a
  data type as PLCopen XML, with each user POU and data type that it uses,
  or as Structured Text. File, Import POUs and Data Types adds the elements
  of a PLCopen file or of an ST file to the open project. The import skips
  an element with a name that the project has. The module is
  `src/frontend/utils/PLC/element-exchange.ts`.
- Limits: no test sends a file through a real CODESYS tool, because CODESYS
  runs only on Windows with a licence. The importer does not read an LD
  in/out variable, or the methods and actions of a CODESYS function block.

### 4.7 Schematic exchange and reports

- The modules are in `src/ioloom/exchange/` and `src/ioloom/reports/`. They
  have no dependency on Node, Electron, or React.
- QElectroTech project (`.qet`):
  - The export writes the format of QElectroTech 0.90, which later versions
    read too. Each sheet is a diagram, each placement an element, and each
    wire a conductor. The collection of the project holds the `.elmt` text
    of each symbol, so the project opens with no library.
  - QElectroTech saves a terminal at its dock point, 4 units inside the
    point of the definition. The export and the import use this rule.
  - The import reads the formats 0.80 and 0.90 (a conductor names terminal
    numbers, unique in their diagram) and 0.100 and later (a conductor names
    element and terminal UUIDs). It gives a UUID to each terminal of an old
    element. Two elements with one label are one device.
  - An import adds its sheets at the end of the schematic. A designation in
    use gets the next free number of its letter.
- DXF:
  - The export writes one sheet as AutoCAD R12 ASCII: LINE, CIRCLE, and
    TEXT, on the layers FRAME, SYMBOLS, WIRES, and TEXT. The y axis goes up.
    An ellipse and an arc become short lines.
  - The import reads LINE, CIRCLE, ARC, LWPOLYLINE, POLYLINE, TEXT, and
    MTEXT into one symbol with no terminal, on a new sheet. The drawing fits
    the area above the title block. The message names the entities that it
    skipped, for example INSERT.
- The PDF of the schematic starts with a table of contents: the number,
  title, date, revision, and PDF page of each sheet.
- Reports, as PDF, CSV, or XLSX: the parts list, the terminal plan, the wire
  list, the cable list, and the I/O cross-reference. The schematic has no
  cable object: a device with the letter W is a cable, and its terminals are
  its cores. A device with the letter X is a terminal strip.
- The exchange job of CI (`ci-exchange.yml`) is the exit test of P9:
  - It reads two projects that QElectroTech wrote.
  - It opens the Tank Fill export in QElectroTech, saves it there again, and
    reads that copy in IOloom with each device and wire.
  - It opens the DXF export in LibreCAD and prints it to PDF with the
    `dxf2pdf` command of LibreCAD.
- Limits: a DXF import is a drawing, not devices and wires. The export to
  QElectroTech writes no wire bends and no title block template.

### 4.8 Engineering exchange: AutomationML and FMU

- AutomationML (`.aml`, IEC 62714) is one CAEX 3.0 file. The modules are
  `src/ioloom/exchange/aml-export.ts` and `aml-import.ts`.
  - One InstanceHierarchy holds the project element, with the groups Devices,
    Sheets, Signals, and Plant. Each element has a role of
    `IOloomRoleClassLib`, for example `IOloomRoleClassLib/Signal`.
  - A placement is a child of its device. It refers to its symbol, a
    SystemUnitClass of `IOloomSymbolLib` that holds the `.elmt` text.
  - A signal has an ExternalInterface of the class `SignalInterface` of the
    AutomationML interface class library. An InternalLink joins it to the
    channel of the PLC card and to the field device. The export writes the
    PLC address of the signal.
  - A wire is an element with two ends. A tank has an interface for each
    fill device, each drain device, each level switch, each flow switch, and
    its transmitter. A feedback has two interfaces: `Feedback<n>` to its
    input device and `Feedback<n>Of` to the device that it reports. An
    InternalLink joins each one to its partner.
  - A level switch interface holds its level, and its kind (`Below`) and
    contact (`Contact`) when they are set. The transmitter interface holds
    its live zero (`Min`) and its full value (`Max`). The demand profile of a
    tank is a nested attribute, with `Repeat` and one `Step<n>` for each step.
  - The file holds the parts of the AutomationML libraries that it uses.
  - The import reads the elements with an IOloom role. It keeps the IDs of
    the file, so it goes only into an empty schematic. It names each element
    with another role in a warning.
- FMU (FMI 2.0 and 3.0, Model Exchange or Co-Simulation). The modules are
  `src/ioloom/model/fmu.ts`, `src/ioloom/exchange/fmu-import.ts`,
  `fmu-runner.ts`, and `src/ioloom/schematic/fmu-run.ts`.
  - The import reads `modelDescription.xml` from the zip file: the inputs,
    the outputs, and the parameters, and the platforms of the binaries.
  - An FMU input reads a PLC output, and an FMU output drives a PLC input. A
    Boolean links to BOOL, and a number to INT or REAL.
  - Each FMU of a project is one file, `ioloom/fmu/<id>.json`, with its
    variables and its links. The import also keeps a copy of the FMU,
    `ioloom/fmu/<id>.fmu`. A save removes the copy of an FMU that the project
    does not have.
  - While a debug session runs, a timer steps each FMU and forces the PLC
    inputs of its outputs, as the plant model does.
  - The app process does not load the binary of an FMU. Native code from a
    file can stop the app. Each FMU runs in the FMU helper,
    `ioloom-fmu-host` (`native/fmu-host/fmu-host.c`), in its own process:
    - The main process sends the requests to a utility process
      (`fmu-host-utility.js`). The utility process writes the library of
      this computer and the resources of the FMU into a temporary folder,
      and starts one helper for each FMU.
    - The helper loads the library and runs FMI 2.0 or 3.0 Co-Simulation.
      Each line on stdin is one command: `set`, `get`, `step`, or `quit`.
      Each command gives one line on stdout.
    - A tick sends the commands at once and waits 2 s for the answers. A
      crash or a hang stops only that helper, and the FMU page gives the
      reason. The FMU stays stopped until "Restart FMUs".
    - The main process checks each request. A command line holds only an
      FMI type, a value reference, and a number.
  - With no binary for this computer, a Reference FMU runs with its built-in
    model (`fmu-runner.ts`): BouncingBall, Dahlquist, VanDerPol, Stair, or
    Feedthrough. The page tells which way an FMU runs, and why.
  - The release builds the helper for its six targets
    (`build-fmu-host.yml`) and puts it into `resources/bin`. On macOS, only
    the helper has the entitlement to load a library that another vendor
    signed.
- The exchange job of CI is the exit test of P16:
  - It validates the AutomationML export against the CAEX 3.0 schema with
    xmllint.
  - It reads each Reference FMU of FMI 2.0 and 3.0, and runs each FMU that
    the runner knows. Each run agrees with the result file of the FMU.
  - It runs the Reference FMUs as native binaries in the helper. Each run
    agrees with the result file of the FMU. A test FMU that crashes and one
    that hangs stop only their own helper, and the next FMU runs.
  - The job of the helper builds it on the six targets, and runs the same
    tests on each runner that can run the helper.
- Limits:
  - The helper runs Co-Simulation only. A Model Exchange FMU with no
    Co-Simulation runs only when it is a Reference FMU with a built-in model.
  - The helper gets and sets numbers and Booleans, not strings or binary
    values.
  - The result file of the Reference FMU Roberts comes from a solver with a
    variable step. Its fixed-step Co-Simulation does not give the same
    numbers, so the test does not compare it.
  - Save As does not copy the `.fmu` files to the new folder. The FMU page
    then says to import the FMU again.
  - An FMU only for Scheduled Execution, for example Clocks, does not open.
  - An AutomationML file does not hold the FMUs of the project.
  - The import of AutomationML from another tool reads only the elements
    with an IOloom role.

### 4.9 Direct addresses and BCD in the code

- A body can name a direct address, as the class writes it in Machine
  Expert: `%QX0.0 := %IX0.0 AND %IX0.1;`. A ladder contact or coil and an
  FBD variable box can hold a direct address too.
- STruC++ reads a direct address only in a declaration. So the compile path
  changes the transpiler IR before it writes ST
  (`src/backend/shared/transpilers/direct-addresses.ts`). Each address gets
  one hidden global variable, for example `_IX0_0 AT %IX0.0 : BOOL`, and
  each POU that uses it gets a `VAR_EXTERNAL`. The body names the variable
  in place of the address. The name has the length of the address, so a
  compile error keeps the line and the column that the user typed.
- A variable that the user declares at the address wins over the hidden
  one: first a variable of the POU, then a global variable of the project.
  STruC++ refuses two variables at one address.
- The debugger shows the address: the key of its value is
  `Config0:%IX0.0`. A force of a contact on `%IX0.0` forces the input. The
  ST editor shows the value beside each address, and its diagnostics accept
  the addresses.
- The BCD functions of IEC 61131-3 (`INT_TO_BCD`, `BCD_TO_INT`, and the
  BYTE, WORD and DWORD forms) are in the library `ioloom-bcd`. Its ST
  sources are in `resources/plc-libraries/sources/`, and
  `npm run build:plc-libraries` makes the `.stlib` file. Each build uses
  it, as it uses the libraries of STruC++.
- Limits: an address in an SFC action is not rewritten. The ST editor shows
  the hidden name, for example `_IX0_0`, in a hover.

### 4.10 SFC

- An SFC POU holds a chart, in a `.sfc` file with a JSON body, as LD and FBD
  do. The chart has the elements of the TC6 SFC body: steps, transitions,
  jumps, selection and simultaneous divergences and convergences, and links
  between the handles of the elements. A step has a list of actions with the
  qualifiers N, S, R, P, L and D. The chart also holds named actions with an
  ST body. The schema is in `src/middleware/shared/utils/sfc/schema.ts`. A
  project of an older version can hold a string as the SFC body. It still
  loads, and it compiles as ST.
- The compiler does not read the IEC text form of SFC. So the transpiler
  turns each chart into ST before it compiles
  (`src/middleware/shared/utils/sfc/generate-st.ts`, called from
  `src/backend/shared/transpilers/st-transpiler/sfc.ts`). The POU gets local
  variables:
  - each step `<step> : IOLOOM_SFC_STEP`, a structure with `X` (active) and
    `T` (time active), as IEC 61131-3 says, and a TON for the time;
  - `_SFC_C<n>`, the condition of transition n, and `_SFC_T<n>`, TRUE in the
    scan where transition n fires;
  - the flags and the timers of the actions, `_SFC_A<n>`, `_SFC_L<n>`,
    `_SFC_D<n>` and `_SFC_P<n>`.
- One scan updates the step times, calculates the transitions, deactivates
  the steps before each transition that fires, activates the steps after it,
  and then calculates the actions. A chart moves at most one step for each
  scan. Branch 0 (the left branch) of a selection divergence has the highest
  priority. The transition after a simultaneous convergence fires only when
  all steps before it are active. S sets an action until an R resets it, and
  R wins when both are active in the same scan.
- A transition condition, a named action and an action target can name a
  direct address, for example `%IX0.0 AND NOT %IX0.1` or N `%QX0.0`. The
  rewrite of 4.9 runs on the generated ST, so it treats them as in any ST
  body.
- Each line of the generated ST names the element that it comes from. A
  compile error of the body selects that step or transition in the chart. A
  fault of the structure of the chart, for example a jump to a step that
  does not exist, is a compile error of the POU.
- In a debug session the chart shows each active step and each TRUE
  condition. The debug tree and the poller add the generated variables
  (`src/frontend/utils/sfc/debug.ts`). Force works on the variables of the
  POU, from the Variables panel.
- PLCopen XML: the export writes the TC6 SFC body, with an action block for
  each step that has actions, and the named actions in the `actions` element
  of the POU. A link from a divergence names its branch in `formalParameter`.
  The import reads this, and also the SFC of other tools: the branches of a
  file without branch names go from left to right.
- Limits: a transition condition is ST only. A ladder rung as a condition,
  a macro step, and the qualifiers P0, SD, DS, SL and DL are not supported.
  An import reads P1 as P. A named action does not run a last time when its step
  ends. A chart cannot be in a function. A self-loop of one step restarts
  its time but does not make a P action pulse again.

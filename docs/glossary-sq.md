# Albanian term list

IOloom shows its interface in Albanian (`sq`) when the user selects
**Display > Language > Shqip**. The Albanian text is in
`src/frontend/locales/sq`. This list gives the terms that the translation
uses. The terms come from the seminars of the automation course, not from a
word-for-word translation.

To change a term, change the row here and change the same word in the
`sq` files. The test `src/frontend/locales/__tests__/locales.test.ts` reads
this table. When an English text is equal to a term in the first column,
the test makes sure that the Albanian text is equal to the term in the
second column.

Do not translate these names. They are IEC 61131-3 names, and the course
uses them as they are:

- Languages: LD, FBD, ST, IL, SFC.
- Blocks: TON, TOF, TP, CTU, CTD, CTUD, R_TRIG, F_TRIG, SR, RS.
- Data types: BOOL, INT, DINT, REAL, TIME, WORD, STRING.
- Keywords and variable classes: VAR, VAR_INPUT, VAR_OUTPUT, VAR_IN_OUT,
  VAR_GLOBAL, VAR_EXTERNAL, VAR_TEMP, RETAIN, CONSTANT.
- Direct addresses: `%IX0.0`, `%QX0.0`, `%IW1`, `%MW0`.

## Terms

| English | Albanian | Note |
| --- | --- | --- |
| Ladder Diagram | Diagramë shkallë | LD. The seminars use this name. |
| Instruction List | Listë instruksionesh | IL. |
| Structured Text | Tekst i strukturuar | ST. |
| Function Block Diagram | Diagramë blloqesh funksionale | FBD. |
| Sequential Function Chart | Diagramë funksionale sekuenciale | SFC. |
| Step | Hap | An SFC step. The same word as Open: the context tells which. |
| Initial Step | Hapi fillestar | |
| Transition | Tranzicion | An SFC transition. |
| Jump | Kërcim | An SFC jump to a step. |
| Action | Veprim | An action of an SFC step. |
| Qualifier | Cilësori | N, S, R, P, L, D of an SFC action. |
| Logic gates | Porta logjike | |
| Truth Table | Tabela e vërtetësisë | |
| I/O Table | Tabela e hyrjeve dhe daljeve | |
| Input | Hyrje | Also a variable class (VAR_INPUT). |
| Output | Dalje | Also a variable class (VAR_OUTPUT). |
| Inputs | Hyrjet | |
| Outputs | Daljet | |
| Timer | Kohues | TON, TOF, TP. |
| Counter | Numërues | CTU, CTD, CTUD. |
| Internal Relay | Rele e brendshme | A memory bit, for example `%MX0.0`. |
| Contact | Kontakt | |
| Normally Open Contact | Kontakt normalisht i hapur | NO. |
| Normally Closed Contact | Kontakt normalisht i mbyllur | NC. |
| Negated Contact | Kontakt i mohuar | Ladder contact with a slash. The course calls it NC. |
| Rising Edge Contact | Kontakt i frontit në rritje | P contact. |
| Falling Edge Contact | Kontakt i frontit në rënie | N contact. |
| Coil | Bobinë | |
| Set Coil | Bobinë vendosjeje | S coil. |
| Reset Coil | Bobinë rivendosjeje | R coil. |
| Limit Switch | Çelës fundor | |
| Sensor | Sensor | |
| Actuator | Ekzekutues | |
| Sampling | Kampionim | |
| Analog Input | Hyrje analoge | |
| Scaled Value | Vlera e shkallëzuar | An analog value in the unit of the process. |
| Raw Value | Vlera e papërpunuar | The number that the converter gives. |
| Variable | Variabël | |
| Variables | Variablat | |
| Program | Program | |
| Function | Funksion | |
| Function Block | Bllok funksional | |
| Data Type | Tip të dhënash | |
| Block | Bllok | |
| Power Rail | Shina e furnizimit | |
| Rung | Shkallare | One line of a ladder diagram. |
| Network | Rrjet | One network of an FBD. |
| Comment | Koment | |
| Connector | Lidhës | |
| Continuation | Vazhdim | |
| Project | Projekt | |
| Schematic | Skemë elektrike | |
| Signal | Sinjal | |
| Simulator | Simulator | |
| Debugger | Korrigjuesi | |
| Compile | Kompilo | |
| Build | Ndërto | |
| Upload | Ngarko | To send a program to the PLC. |
| Force | Detyro | To force a value in a debug session. |
| Address | Adresë | |
| Location | Vendndodhja | The direct address of a variable. |
| Initial Value | Vlera fillestare | |
| Description | Përshkrimi | |
| Class | Klasa | Variable class, for example Local or Input. |
| Type | Tipi | |
| Name | Emri | |
| Language | Gjuha | |
| Settings | Cilësimet | |
| Examples | Shembuj | |
| Save | Ruaj | |
| Open | Hap | |
| Close | Mbyll | |
| Cancel | Anulo | |
| Delete | Fshi | |
| Undo | Zhbëj | |
| Redo | Ribëj | |

## Where the text is

- `src/frontend/locales/<language>/ui.json` holds the text of the upstream
  screens that IOloom translates (start screen, new project, project tree,
  variable table, ladder editor, activity bar, bottom panel).
- `src/frontend/locales/<language>/ioloom.json` holds the text of the IOloom
  parts (language menu, truth table, analog inputs, schematic tools).
- The other files hold the text that upstream OpenPLC Editor had already
  moved to i18n (menus, dialogs).

A component reads its text with `useTranslation('ui')` or
`useTranslation('ioloom')`, so it shows a new language at once. To add a
text, add the key to the `en` file and to the `sq` file. The locale test
fails when the two files do not have the same keys.

## What is still in English

The translation covers the screens that a student uses in seminars 5 to 8
and the traffic light. These parts still show English text:

- The findings of the signal checks (the wire check, the polarity check and
  the board check). The model makes these texts, not the signal table.
- The messages of the schematic exchange (imports, exports, reports) and the
  fault texts of the plant model.
- The device and board configuration, Modbus, EtherCAT, OPC UA, S7, and the
  servers.
- The HMI designer, the AI chat, the cloud account, and version control.
- The messages of the compiler and the runtime in the console, and most
  notifications (toasts).
- The names of the blocks and their descriptions in the libraries.
- The names of the course examples on the start screen.

# PLCopen XML from Machine Expert

The class uses Schneider Electric EcoStruxure Machine Expert. Machine Expert
uses CODESYS V3.5 inside, and it exports a project as PLCopen XML in the
CODESYS form. **File > Import PLCopen XML** reads this form (roadmap P7 and
P14).

No real export from the class was available. The test
`src/frontend/utils/PLC/xml-parser/__tests__/machine-expert-xml.test.ts`
uses a file in the CODESYS form. Replace it with a real export of the class
when one is available.

## What the import reads

| Part of the export | Result in IOloom |
| --- | --- |
| TC6 2.00 name space, text in `<xhtml>` | Read (P7) |
| POUs in ST, IL, LD, and FBD | Read (P7) |
| Variables with `address="%IX0.0"`, comments | Read (P7) |
| Global variable lists in `addData` | Read as global variable lists (P7) |
| Enum, structure, and array data types | Read (P7) |
| Task interval as an XML duration (`PT0.02S`) | Changed to IEC TIME (`T#20ms`) |
| Task with its interval only in `TaskSettings` | Read as a cyclic task |
| Program instance with an empty `typeName` | Calls the POU of the same name |
| `EXTENDS` and `IMPLEMENTS` of a function block | Kept in the POU |
| Methods and properties of a function block | Not imported. The import shows a warning |
| Actions and transitions of a POU | Not imported. The import shows a warning |
| SFC bodies | Kept as an ST comment (P7). The SFC editor of P13 changes this |
| Object IDs, attributes, project structure | Ignored |

## What was not tested

- A real export of Machine Expert. The 3S `addData` names come from the
  CODESYS form. Machine Expert can add its own entries. The import ignores
  an unknown entry, so the risk is a lost part, not a failed import.
- The task interval of a real export. CODESYS can write `PT0.02S` or
  `T#20ms`. The import reads both.
- Ladder and FBD bodies of a real export. CODESYS draws a ladder rung as a
  network, and the positions in the export can be zero. The import lays out
  each rung again, but nobody checked the result on a real file.
- The library references of Machine Expert (for example the `Standard` and
  `Util` libraries). IOloom has its own libraries. A block of a Schneider
  library that IOloom does not have stays in the program, and the build
  reports it.
- The hardware configuration (the M251 and its I/O modules). PLCopen XML
  does not hold it. The addresses of the variables stay as they are.

## How to test a real export

1. In Machine Expert, select the application in the device tree, then
   **Project > Export PLCopenXML**, and export all objects.
2. In IOloom, select **File > Import PLCopen XML** and open the file.
3. Read the warnings. Each method, action, and SFC body that the import
   could not take is in the list.
4. Copy the file to `src/frontend/utils/PLC/xml-parser/__tests__/fixtures/`
   and add a test that reads it, so that a later change cannot break it.

# Rockwell L5X and Siemens SimaticML import

**File > Import POUs and Data Types** reads a Rockwell L5X file and a Siemens
SimaticML file (roadmap P16). The import adds POUs and data types to the open
project, as it does for a PLCopen XML file. It replaces nothing: an element
with a name that the project has is skipped.

The import changes the vendor code to IEC 61131-3 Structured Text. It does not
copy the vendor instructions one to one. Read each warning after an import:
the console lists them, and the message gives their number.

The readers are in `src/ioloom/seams/l5x-import.ts` and
`src/ioloom/seams/simaticml-import.ts`. The tests use real exports from public
repositories. `src/ioloom/seams/__tests__/fixtures/vendor/NOTICE.md` gives the
source and the licence of each file.

## Rockwell L5X

An L5X file is an export of Studio 5000 Logix Designer or RSLogix 5000. Its
root element is `RSLogix5000Content`. The file name ends in `.L5X`.

| Part of the export | Result in IOloom |
| --- | --- |
| User-defined data type | STRUCT. A BIT member on a hidden SINT host becomes a BOOL member |
| Add-on instruction | FUNCTION_BLOCK. Input, Output and InOut parameters become VAR_INPUT, VAR_OUTPUT and VAR_IN_OUT. Local tags become VAR |
| Program | One PROGRAM. The main routine is the body. Program tags become VAR |
| ST routine | ST. A Logix comment becomes an IEC comment. A call of an add-on instruction gets named parameters |
| RLL (ladder) routine | ST. Each rung becomes statements, and its comment an ST comment |
| JSR without parameters | The code of the called routine, at the point of the JSR |
| TIMER, COUNTER | TON or TOF, and CTU. `.DN`, `.PRE` and `.ACC` become `.Q`, `.PT` and `.ET` (or `.PV` and `.CV`). A warning tells that the IEC blocks work slightly differently |
| Member named like an IEC keyword | Gets `_` at the end, also in the code |
| FBD and SFC routines | Not converted. The body is a comment, and a warning tells about it |
| Controller tags, tasks, modules | Not imported. A warning tells about them |
| Unknown instruction | An ST comment `(* L5X: ... *)` and a warning |

The RLL conversion knows the bit instructions (XIC, XIO, OTE, OTL, OTU, ONS),
branches, the compare instructions (EQU, NEQ, GRT, GEQ, LES, LEQ, LIM), the
math and move instructions (MOV, ADD, SUB, MUL, DIV, CPT, CLR), TON, TOF, CTU,
JSR, AFI and NOP.

## Siemens SimaticML

A SimaticML file is an XML export of one block from TIA Portal, through
TIA Portal Openness. Its root element is `Document`, with an `Engineering`
element. The file name ends in `.xml`. The import tells a SimaticML file from a
PLCopen XML file by its content.

| Part of the export | Result in IOloom |
| --- | --- |
| FC | FUNCTION. An FC with the return type Void returns BOOL, and a warning tells about it |
| FB | FUNCTION_BLOCK |
| OB | PROGRAM |
| PLC data type (UDT) | STRUCT |
| Input, Output, InOut sections | VAR_INPUT, VAR_OUTPUT, VAR_IN_OUT |
| Static, Temp, Constant sections | VAR, VAR_TEMP (VAR in a FUNCTION), VAR CONSTANT |
| SCL network | ST |
| LAD and FBD networks | ST. Contacts in series give AND, in parallel give OR. A negated contact gives NOT |
| Coils, boxes, timers, counters, calls | ST statements and calls |
| Literals | IEC literals, for example `W#16#FF` becomes `16#FF` and `S5T#` becomes `T#` |
| STL and GRAPH networks | Not converted. The body is a comment, and a warning tells about it |
| Global DB, instance DB | Not imported. A warning tells about them |
| Global tags in a body | Kept. A warning lists them, because the project does not declare them |
| Absolute addresses in a body | Not converted. A warning tells about them |
| Unknown part | An ST comment `(* SimaticML: ... *)` and a warning |

The LAD and FBD conversion knows contacts, coils (also set and reset), the
A, O and X boxes, the compare boxes, Move, Add, Sub, Mul, Div and Mod, TON,
TOF, TP, CTU, CTD, CTUD, R_TRIG and F_TRIG, and calls of FBs and FCs.

## Limits

- The import reads blocks and data types, not a full controller project. It
  makes no global variable list, task or hardware configuration.
- No real export from the class was available. The samples come from public
  repositories, and a real export from a lab PC can show more cases.

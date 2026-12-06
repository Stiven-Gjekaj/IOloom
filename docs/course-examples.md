# Course examples

The start screen of IOloom shows the examples of the automation course. Each
example opens as a copy, so a student can change it and save it in a new
folder. Each example runs on the OpenPLC Simulator.

| Example | Seminar | Language | What it shows |
| --- | --- | --- | --- |
| Seminar 5.4 Writing Light | 5, exercise 4 | IL | `LDN`, `AND`, `ST` |
| Seminar 5.5 Turbine Alarm | 5, exercise 5 | IL | `ORN` |
| Seminar 6.3 Four Switches | 6, exercise 3 | IL | `XOR` |
| Seminar 6.4 Reactor | 6, exercise 4 | IL | An internal relay |
| Seminar 7.1 Tunnel Fans | 7, exercise 1 | LD | Parallel branches, the truth table |
| Seminar 7.2 Safety Doors | 7, exercise 2 | LD | Parallel branches, the truth table |
| Seminar 8.1 Oil Pipe | 8, exercise 1 | LD | `TON` of 90 s |
| Seminar 8.2 Three LEDs | 8, exercise 2 | LD | Two `CTU` and two `TON` |
| Traffic Light | Class project | ST | A sequence with `CASE` and `TON` |
| Traffic Light HMI | Class project | ST | An operator screen |
| Pressure Sensor | Class project | ST | 4-20 mA on `%IW1`, scaled to 0-16 barg |

The SFC door example comes after the SFC editor (roadmap P13).

## Addresses

The slides use the addresses of the PLC in the lecture: Siemens Step 7
(`E 0.1`, `A 4.0`) or Allen-Bradley RSLogix (`I:1/0`). IOloom uses IEC
61131-3 addresses. The description of each variable in an example gives the
two forms of the slides. This table gives the rule.

| IEC (IOloom) | Step 7 | RSLogix | Meaning |
| --- | --- | --- | --- |
| `%IX0.0` to `%IX0.7` | `E 0.0` to `E 0.7` | `I:1/0` to `I:1/7` | Digital input |
| `%QX0.0` to `%QX0.7` | `A 4.0` to `A 4.7` | `O:2/0` to `O:2/7` | Digital output |
| `%MX0.0` to `%MX0.7` | `M 0.0` to `M 0.7` | `B3:0/0` to `B3:0/7` | Internal relay |
| `%IW1` | `EW 1` | `I:3.0` | Analog input word |
| `T1` (a `TON`) | `T1` | `T4:0` | Timer |
| `N1` (a `CTU`) | `Z1` | `C5:0` | Counter |

The Step 7 output byte 4 (`A 4.0`) becomes the IEC output byte 0
(`%QX0.0`). In RSLogix, the slot numbers (1 for the inputs, 2 for the outputs,
3 for the analog card) are the slots of the lecture rack. Check these rules
against the slides of your lecture: the author of the examples did not have
the slides.

### Seminar 5.4 Writing Light, 5.5 Turbine Alarm

| Variable | IEC | Step 7 | RSLogix |
| --- | --- | --- | --- |
| S1 | `%IX0.0` | `E 0.0` | `I:1/0` |
| S2 | `%IX0.1` | `E 0.1` | `I:1/1` |
| S3 | `%IX0.2` | `E 0.2` | `I:1/2` |
| P | `%QX0.0` | `A 4.0` | `O:2/0` |

### Seminar 6.3 Four Switches

| Variable | IEC | Step 7 | RSLogix |
| --- | --- | --- | --- |
| S1 to S4 | `%IX0.0` to `%IX0.3` | `E 0.0` to `E 0.3` | `I:1/0` to `I:1/3` |
| Q | `%QX0.0` | `A 4.0` | `O:2/0` |

### Seminar 6.4 Reactor

| Variable | IEC | Step 7 | RSLogix |
| --- | --- | --- | --- |
| S1 to S4 | `%IX0.0` to `%IX0.3` | `E 0.0` to `E 0.3` | `I:1/0` to `I:1/3` |
| V | `%QX0.0` | `A 4.0` | `O:2/0` |
| P | `%QX0.1` | `A 4.1` | `O:2/1` |
| Relay | `%MX0.0` | `M 0.0` | `B3:0/0` |

### Seminar 7.1 Tunnel Fans

| Variable | IEC | Step 7 | RSLogix |
| --- | --- | --- | --- |
| S1 to S3 | `%IX0.0` to `%IX0.2` | `E 0.0` to `E 0.2` | `I:1/0` to `I:1/2` |
| M1 | `%QX0.0` | `A 4.0` | `O:2/0` |
| M2 | `%QX0.1` | `A 4.1` | `O:2/1` |

Each smoke sensor gives 0 when it sees smoke. The row number of the table is
S3 S2 S1 as bits. Open **Truth Table** above the diagram, and type the table
of the seminar in the fields "Rows where M1 = 1" (`0, 3, 5, 6`) and "Rows
where M2 = 1" (`0, 1, 2, 4`). Then click **Check**.

### Seminar 7.2 Safety Doors

| Variable | IEC | Step 7 | RSLogix |
| --- | --- | --- | --- |
| S1 to S4 | `%IX0.0` to `%IX0.3` | `E 0.0` to `E 0.3` | `I:1/0` to `I:1/3` |
| P | `%QX0.0` | `A 4.0` | `O:2/0` |

### Seminar 8.1 Oil Pipe

| Variable | IEC | Step 7 | RSLogix |
| --- | --- | --- | --- |
| AUX5 | `%IX0.0` | `E 0.0` | `I:1/0` |
| TS1 | `%IX0.1` | `E 0.1` | `I:1/1` |
| MS3 | `%QX0.0` | `A 4.0` | `O:2/0` |
| MS4 | `%QX0.1` | `A 4.1` | `O:2/1` |
| Delay_done | memory | `M 0.0` | `B3:0/0` |
| T1 | `TON` | `T1` | `T4:0` |

### Seminar 8.2 Three LEDs

| Variable | IEC | Step 7 | RSLogix |
| --- | --- | --- | --- |
| S | `%IX0.0` | `E 0.0` | `I:1/0` |
| L1 to L3 | `%QX0.0` to `%QX0.2` | `A 4.0` to `A 4.2` | `O:2/0` to `O:2/2` |
| C1, Done | memory | `M 0.0`, `M 0.1` | `B3:0/0`, `B3:0/1` |
| N1, N2 | `CTU` | `Z1`, `Z2` | `C5:0`, `C5:1` |
| T1, T2 | `TON` | `T1`, `T2` | `T4:0`, `T4:1` |

### Traffic Light

| Variable | IEC | Step 7 | RSLogix |
| --- | --- | --- | --- |
| red | `%QX0.0` | `A 4.0` | `O:2/0` |
| yellow | `%QX0.1` | `A 4.1` | `O:2/1` |
| green | `%QX0.2` | `A 4.2` | `O:2/2` |

### Pressure Sensor

| Variable | IEC | Step 7 | RSLogix |
| --- | --- | --- | --- |
| Raw_AI0 | `%IW1` | `EW 1` | `I:3.0` |

The transmitter gives 4 to 20 mA. The analog card reads it as 4000 to 20000.
The program scales it to 0 to 16 barg. In a debug session, the debug panel
shows a slider for `%IW1`. Type the range `4000` .. `20000` = `0` .. `16`
`barg`, and the panel shows the scaled value next to the raw value.

## How to make and check the examples

`scripts/build-course-examples.ts` writes the examples of seminars 5 to 8 and
the pressure sensor. It makes the ladder rungs with the helpers that the
editor uses when a user drops an element. Run it again after a change:

    npx tsx scripts/build-course-examples.ts

`src/frontend/utils/PLC/__tests__/course-examples.test.ts` opens each example
as the editor does, transpiles it to ST, and checks the truth tables of
seminar 7.

`scripts/course-examples/seminars.st` holds the same logic as function
blocks, and `test_seminars.st` tests it with the STruC++ test runner:

    cd scripts/course-examples
    npx strucpp seminars.st --test test_seminars.st --cxx-flags "-std=c++17 -w"

The ST that the editor makes from each example also passes the same tests
(8 tests, 8 passed, on 2026-12-05).

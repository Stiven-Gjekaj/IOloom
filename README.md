<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
  <img src="assets/logo.svg" alt="IOloom" width="160">
</picture>

### Electrical schematics and PLC programs in one project

_A sensor that you wire to an input becomes a variable in the program. Rename it in one place, and it changes in both._

[![Downloads](https://img.shields.io/github/downloads/Stiven-Gjekaj/IOloom/total?style=for-the-badge&label=downloads&labelColor=082f49&color=67e8f9&logo=github&logoColor=67e8f9)](https://github.com/Stiven-Gjekaj/IOloom/releases)
![TypeScript](https://img.shields.io/badge/typescript-0e7490?style=for-the-badge&logo=typescript&logoColor=082f49)
![Electron](https://img.shields.io/badge/electron-0891b2?style=for-the-badge&logo=electron&logoColor=082f49)
![macOS](https://img.shields.io/badge/macos-06b6d4?style=for-the-badge&logo=apple&logoColor=082f49)
![Windows](https://img.shields.io/badge/windows-22d3ee?style=for-the-badge&logo=windows&logoColor=082f49)
![Linux](https://img.shields.io/badge/linux-67e8f9?style=for-the-badge&logo=linux&logoColor=082f49)
[![GPL-3.0](https://img.shields.io/badge/gpl--3.0-a5f3fc?style=for-the-badge&logoColor=082f49)](#licence)
[![Release](https://img.shields.io/github/v/release/Stiven-Gjekaj/IOloom?style=for-the-badge&label=release&labelColor=cffafe&color=cffafe&include_prereleases)](https://github.com/Stiven-Gjekaj/IOloom/releases/latest)

<p align="center">
  <a href="#overview"><b>Overview</b></a> |
  <a href="#install"><b>Install</b></a> |
  <a href="#scope"><b>Scope</b></a> |
  <a href="#formats"><b>Formats</b></a> |
  <a href="#foundation"><b>Foundation</b></a> |
  <a href="docs/roadmap.md"><b>Roadmap</b></a> |
  <a href="#documentation"><b>Docs</b></a>
</p>

</div>

---

> [!NOTE]
> **IOloom is stable from 1.0.0.** It holds the code of OpenPLC Editor 4.4.0
> and each IOloom feature of the phases P1 to P10, with more after them.
> [CHANGELOG.md](CHANGELOG.md) lists each release.
> [docs/roadmap.md](docs/roadmap.md) says what comes next: the upstream HMI
> screens, SFC, an Albanian interface, and course tools.

---

## Overview

**IOloom** puts the electrical schematic and the PLC program of a machine in
one project.

A control system has two parts.
The schematic shows the wires, the sensors, and the PLC inputs and outputs.
The PLC program reads the inputs and sets the outputs.

Most free tools do only one of these parts.
QElectroTech draws schematics.
OpenPLC Editor writes and simulates PLC programs.
No free tool links the two.
The commercial tools link them only through a pair of products, such as EPLAN
and TIA Portal.

IOloom keeps one shared list of signals.
A signal is one PLC input or output, for example a sensor or a lamp.

<table>
<tr>
<td width="50%" valign="top">

### What it does

- **Link the schematic and the program** through one signal list.
- **Rename in both directions**, with undo.
- **Cross-reference** a contact in a rung to its device on a sheet.
- **Run the program in the schematic**: click a push button, see the lamp.
- **Simulate a plant**, such as a tank or a conveyor, with no hardware.
- **Inject faults**: a broken wire, a stuck sensor, a tripped overload.

</td>
<td width="50%" valign="top">

### How it behaves

- The same app on macOS, on Windows, and on Linux.
- It works offline, on a laptop, with no PLC.
- It uses the IEC 61131-3 languages: LD, FBD, ST, and IL. SFC comes in
  phase P13.
- It uses the IEC symbol library of QElectroTech.
- It reads and writes the common formats of both worlds.
- It checks the wiring against the program, and names each difference.

</td>
</tr>
</table>

---

## Install

Download the file for your system from the
[latest release](https://github.com/Stiven-Gjekaj/IOloom/releases/latest):

| Operating system | File |
| :-- | :-- |
| macOS, Apple silicon | `IOloom_<version>-ARM.dmg` |
| macOS, Intel | `IOloom_<version>.dmg` |
| Windows x64 | `IOloom_<version>.exe` |
| Windows arm64 | `IOloom_<version>-ARM64.exe` |
| Linux x64 | `IOloom-<version>.AppImage` or `ioloom_<version>_amd64.deb` |
| Linux arm64 | `IOloom-<version>-ARM64.AppImage` or `ioloom_<version>_arm64.deb` |

Or install it with a package manager:

    brew trust stiven-gjekaj/tap
    brew install --cask stiven-gjekaj/tap/ioloom

    scoop bucket add stiven-gjekaj https://github.com/Stiven-Gjekaj/scoop-bucket
    scoop install stiven-gjekaj/ioloom

No paid certificate signs IOloom. On macOS, open the app one time with a
right-click and **Open**. On Windows, click **More info**, then **Run
anyway**. [docs/releasing.md](docs/releasing.md) says how to check a download
with `SHA256SUMS` and the build attestation.

---

## Scope

IOloom is for design and simulation on a laptop.
It runs each program on the built-in simulator, with no PLC.
The board, runtime, and fieldbus features of OpenPLC Editor are still in
IOloom, but course mode hides them, and IOloom does not test them on real
hardware yet (phase P15).

Course mode, in the Display menu, hides the features that are out of scope
for the course. It hides screens only, so a project keeps its settings.

Display > Zoom makes the whole window larger or smaller, from 50 % to 200 %.
Use it on a classroom projector or on a small laptop screen.
The keys are Ctrl+= (Zoom In), Ctrl+- (Zoom Out), and Ctrl+0 (Reset Zoom).
On macOS, use Cmd in place of Ctrl.
IOloom keeps the zoom after a restart.

Out of scope:

- The download of programs into Siemens, Schneider, or Rockwell PLCs. Their
  download protocols are closed. Use the PLCopen XML export for them.
- Vendor protocols and the configuration of vendor modules.
- Drives and motion control.
- DWG files, manufacturer catalogs, and cabinet layout.

---

## Formats

| Format | Import | Export |
| :-- | :-: | :-: |
| QElectroTech element (`.elmt`) and project (`.qet`) | yes | `.qet` |
| PLCopen XML (TC6), for CODESYS, Machine Expert, TwinCAT, Beremiz | yes | yes |
| Structured Text (`.st`) and OpenPLC Editor v3 projects | yes | `.st` |
| I/O list (CSV, XLSX) | yes | yes |
| PDF, SVG, PNG, DXF | DXF | yes |
| AutomationML (`.aml`, CAEX 3.0): devices, signals, PLC links, tanks | yes | yes |
| FMU (FMI 2.0 and 3.0): linked to signals, run in a helper process | yes | |
| Rockwell L5X and Siemens SimaticML: blocks and data types, as ST | yes | |
| Reports: parts list, terminal plan, wire list, I/O cross-reference | | yes |

[docs/roadmap.md](docs/roadmap.md#formats) says which phase brings each format.

---

## Foundation

IOloom is a fork of
[OpenPLC Editor](https://github.com/Autonomy-Logic/openplc-editor)
version 4, by Autonomy Logic.
It reads the element files of
[QElectroTech](https://qelectrotech.org).
[docs/milestones.md](docs/milestones.md) says why IOloom is a fork and not a
new program.

---

## Documentation

- [docs/research.md](docs/research.md): the research and the risks.
- [docs/architecture.md](docs/architecture.md): the architecture and the data model.
- [docs/roadmap.md](docs/roadmap.md): the phases, the formats, and the platforms.
- [docs/hardware.md](docs/hardware.md): real boards, the OpenPLC Runtime, and remote I/O over Modbus TCP.
- [docs/milestones.md](docs/milestones.md): the decisions and the reason for each one.
- [docs/releasing.md](docs/releasing.md): the versions, the codenames, and the release steps.
- [CHANGELOG.md](CHANGELOG.md): each release.
- [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md): the rules for the work.

---

## Licence

IOloom is GPL-3.0. See [LICENSE](LICENSE).
OpenPLC Editor is GPL-3.0.
The QElectroTech elements are free to use in a diagram. Outside a diagram,
they are under CC-BY 3.0, and IOloom gives the credit that it requires: the
installer holds the collection with its `ELEMENTS.LICENSE` and a
`CREDITS.txt` that names the source commit.

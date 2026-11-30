# Changelog

Each release of IOloom. [docs/releasing.md](docs/releasing.md) gives the rules
of the versions and the codenames.

## Unreleased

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

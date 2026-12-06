# Real hardware for courses

This page tells what IOloom can do with real hardware, what the tests check, and what still needs
a real board. It is the software part of phase P15 of the [roadmap](roadmap.md).

IOloom has the board, runtime and fieldbus features of OpenPLC Editor 4.4.0. Course mode hides most
of them. Nobody has tested them on real hardware for IOloom yet.

## What IOloom has from OpenPLC Editor

| Feature | Targets | Course mode | Tested for IOloom |
|---|---|---|---|
| OpenPLC Simulator (in the editor) | the computer of the student | shown | yes, in CI (unit and e2e tests) |
| OpenPLC Runtime v4 (Linux, for example a Raspberry Pi 4) | built-in target | shown | no |
| OpenPLC Runtime v3 | built-in target | shown | no |
| Boards of board packages (Arduino, other microcontrollers) | package manager | hidden | no |
| Modbus TCP remote devices (IOloom is the Modbus client) | Simulator, Runtime v4 | shown | yes, on the simulator, against a simulated server |
| Modbus TCP and RTU server (IOloom is the Modbus server) | Runtime v4, boards | hidden | no |
| EtherCAT | Runtime v4 on Linux | hidden | no |
| OPC UA server | Runtime v4, some boards | hidden | no |
| Siemens S7 protocol server | Runtime v4 | hidden | no |

IOloom cannot download a program into a Siemens, Schneider or Rockwell PLC. Their makers keep the
firmware and the download protocols closed. The way to them is the PLCopen XML export and Modbus or OPC UA.

## The link from the schematic to a real board

The PLC I/O cards of the schematic give each channel an IEC address. The digital cards of one kind
fill one address space in the order of the devices (`%IX0.0` to `%IX0.7`, then `%IX1.0`). The
analog cards take one word for each channel (`%IW0`, `%IW1`).

A board has a pin map: the IEC address of each of its terminals. Choose the board in the **Board**
list of the signal table. Then:

- The **Terminal** column shows the terminal of the board for the channel of each signal.
- The checks of the signal table compare the card channels with the pin map. A finding shows when:
  - the board has no terminal at the address of a channel, for example a sixteenth input on a
    board with fourteen inputs;
  - the terminal at the address is of another kind, for example an analog terminal for a digital
    channel;
  - the global variable of a signal has an address that is not the address of its channel. The
    wire then goes to one terminal, and the program uses another.

The schematic keeps the board in `ioloom/ioloom.json`.

The boards in the list:

- **Raspberry Pi (OpenPLC Runtime)**: the pin map of the Raspberry Pi hardware layer of the OpenPLC
  Runtime v3 (`webserver/core/hardware_layers/raspberrypi.cpp`). The table is below.
- Each board in `devices/pin-mapping.json` of the project that has pins. OpenPLC Editor writes this
  file for a board with a pin map, for example a board of a board package.

### Raspberry Pi pin map (OpenPLC Runtime v3)

| Address | Header pin | GPIO | Address | Header pin | GPIO |
|---|---|---|---|---|---|
| `%IX0.0` | 3 | 2 | `%QX0.0` | 8 | 14 |
| `%IX0.1` | 5 | 3 | `%QX0.1` | 10 | 15 |
| `%IX0.2` | 7 | 4 | `%QX0.2` | 16 | 23 |
| `%IX0.3` | 11 | 17 | `%QX0.3` | 18 | 24 |
| `%IX0.4` | 13 | 27 | `%QX0.4` | 22 | 25 |
| `%IX0.5` | 15 | 22 | `%QX0.5` | 24 | 8 |
| `%IX0.6` | 19 | 10 | `%QX0.6` | 26 | 7 |
| `%IX0.7` | 21 | 9 | `%QX0.7` | 32 | 12 |
| `%IX1.0` | 23 | 11 | `%QX1.0` | 36 | 16 |
| `%IX1.1` | 29 | 5 | `%QX1.1` | 38 | 20 |
| `%IX1.2` | 31 | 6 | `%QX1.2` | 40 | 21 |
| `%IX1.3` | 33 | 13 | `%QW0` (PWM) | 12 | 18 |
| `%IX1.4` | 35 | 19 | | | |
| `%IX1.5` | 37 | 26 | | | |

The hardware layer gives the pins as wiringPi numbers. IOloom changes them to header pins and BCM
GPIO numbers. The GPIO pins of a Raspberry Pi use 3.3 V and give little current. Do not connect
24 V signals of the course panel directly. Use an interface board with opto-couplers or relays.

The pin map of the OpenPLC Runtime v4 on a Raspberry Pi is not checked. Before a course uses v4,
compare its I/O map with this table.

## Remote I/O over Modbus TCP

A Modbus TCP remote device lets a program read and write the I/O of another device on the network,
for example the Schneider M251 (TM251MESE) of the class. The M251 is a Modbus TCP server, and
IOloom is the client.

Course mode shows the Modbus TCP remote devices and hides EtherCAT and the servers. A remote device
has IO groups. Each group has a function code, a start address, a cycle time, and IO points. Each IO
point has an IEC address. Give the program a global variable at the address of each IO point.

- **On the simulator**, IOloom runs the remote devices itself while a debug session runs. Each
  cycle time it reads the read groups (FC 1 to FC 4) and forces the global variables of their IO
  points through the debugger. It reads the global variables of the write groups (FC 5, 6, 15
  and 16) through the debugger and writes them to the device. The main process of the editor holds
  one Modbus TCP connection to each device. The console shows the messages of the remote I/O, for
  example a device that does not answer. A forced input shows as forced in the editor.
- **On the OpenPLC Runtime v4**, the runtime runs the remote devices, as in OpenPLC Editor. The
  editor does not run them.
- The simulator does not run Modbus RTU remote devices, because it has no serial port.

### What the tests check

- `src/ioloom/remote/__tests__/modbus-pdu.test.ts`: the requests and the responses of each
  function code, the exceptions of the server, and the MBAP header of Modbus TCP.
- `src/ioloom/remote/__tests__/modbus-tcp-client.test.ts`: the client against a simulated Modbus
  TCP server in Node (`src/ioloom/remote/test-server.ts`). It reads and writes the four tables,
  sends one request at a time, connects again after the server closes, and stops after a timeout.
- `src/ioloom/remote/__tests__/remote-io.test.ts`: the plan from the remote devices of a project,
  the cycle times, the signed registers, and the error handling ("Set to zero" and "Keep last
  value") when the device does not answer.
- `src/ioloom/seams/__tests__/remote-io-ipc.test.ts` and `remote-io-run.test.ts`: the IPC channel,
  and the remote I/O that runs on the simulator target only.
- `e2e/schematic-remote-io.spec.ts`: the course example Traffic Light Remote I/O runs on the
  simulator in the Electron app. A simulated Modbus TCP server in the test takes the place of the
  M251. The program reads coil 0 of the server and writes the lamps to coils 8, 9 and 10. CI runs
  it in the Schematic E2E job.

### The course example Traffic Light Remote I/O

The example opens from the start screen. It is the traffic light of the course, with its I/O on
the coils of the remote device M251:

| Global variable | Address | Device | Group |
|---|---|---|---|
| `Run` | `%IX0.0` | coil 0 | Inputs, FC 1 (Read Coils), "Set to zero" |
| `Red` | `%QX0.0` | coil 8 | Lamps, FC 15 (Write Multiple Coils) |
| `Yellow` | `%QX0.1` | coil 9 | Lamps |
| `Green` | `%QX0.2` | coil 10 | Lamps |

While `Run` is FALSE, the light stays red. When the device does not answer, "Set to zero" makes
`Run` FALSE, so the light goes back to red. Set the IP address of the device in the remote device
M251 before the debug session.

## What needs real hardware

These items stay open until the school has a board and the class M251 is on a network with the
computers:

- The exit test of P15: the traffic light runs on a real board and reads an input of the class
  M251 over Modbus TCP.
- A build, an upload and a debug session on each board of the course, for example a Raspberry Pi
  with the OpenPLC Runtime.
- The Modbus server map of the M251: which coils and registers it serves. The example uses coils
  0 and 8 to 10. The M251 program must copy its inputs and outputs to the Modbus addresses that
  the example uses, or the IO groups of the example must change.
- The pin map of the OpenPLC Runtime v4 on a Raspberry Pi.
- The time behaviour on a real network: the timeout, a cable that somebody pulls out, and a device that
  restarts.

## Set up a Raspberry Pi with the OpenPLC Runtime

Nobody has done these steps with IOloom yet. They come from the documents of the OpenPLC Runtime
and of OpenPLC Editor. Write down what works, and change this page.

### OpenPLC Runtime v4 (the target "OpenPLC Runtime v4")

1. Write Raspberry Pi OS Lite (64-bit) to the SD card with Raspberry Pi Imager. In the settings,
   set a user name, a password, and SSH with password login. A Raspberry Pi 4 or 5 is necessary:
   the runtime needs a 64-bit ARM processor, and IOloom refuses an ARMv6 board such as the
   Raspberry Pi B+.
2. Connect the Raspberry Pi to the network of the class, and find its IP address.
3. In IOloom, choose the target "OpenPLC Runtime v4" on the device screen, and type the IP address.
4. Click **Connect**. When no runtime answers, IOloom offers to install the runtime over SSH. Give
   the user name and the password of step 1. See [runtime-ssh-provisioning.md](runtime-ssh-provisioning.md).
5. Build and upload the program, then start the debug session.

### OpenPLC Runtime v3 (the pin map of the Board list)

1. Install the runtime on Raspberry Pi OS from its repository
   (`github.com/thiagoralves/OpenPLC_v3`) with `./install.sh rpi`.
2. Open the web page of the runtime on port 8080. In **Hardware**, choose the Raspberry Pi
   hardware layer.
3. In IOloom, choose the target "OpenPLC Runtime v3", and upload the program as the runtime
   documents tell.
4. Wire the I/O to the header pins of the pin map above, through an interface board.

## Set up the M251 as remote I/O

1. Put the M251 and the computers on the same network, and give the M251 a fixed IP address in
   EcoStruxure Machine Expert.
2. Make sure that the Modbus TCP server of the M251 is on, on port 502.
3. In the M251 program, copy the input of the run switch to the Modbus address that IOloom reads
   (coil 0 in the example), and copy the Modbus addresses that IOloom writes (coils 8 to 10) to the
   lamp outputs. Check the Modbus server map in the M251 programming guide. If the M251 serves
   registers and not coils, change the IO groups of the example to FC 3 (Read Holding Registers)
   and FC 16 (Write Multiple Registers). Each lamp is then one register with the value 0 or 1.
   IOloom has not tested this change.
4. In IOloom, open the example Traffic Light Remote I/O. Open the remote device M251, and type the
   IP address of the M251.
5. Start the debug session on the simulator. The console shows "Remote I/O: 2 IO groups run on the
   simulator." and a message for each group that does not run.

Use the M251 in a test network of the class. Modbus TCP has no authentication: each computer on
the network can write the outputs of the M251.

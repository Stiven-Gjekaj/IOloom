// The remote I/O of the simulator: IOloom is the Modbus TCP client of a remote device, for
// example the Schneider M251 of the class. The plan comes from the remote devices of the project
// (the IO groups of OpenPLC Editor). Each tick reads the read groups into the PLC variables at the
// addresses of the IO points, and writes the PLC variables of the write groups to the device.
// This file has no dependency on Node, Electron, or React.
import {
  checkWriteResponse,
  type FunctionCode,
  parseBits,
  parseRegisters,
  type ReadFunctionCode,
  readRequest,
  writeCoilsRequest,
  writeRegistersRequest,
} from './modbus-pdu'

/**
 * A remote device of the project, as OpenPLC Editor keeps it in devices/remote/. Only the fields
 * that the remote I/O of the simulator reads.
 */
export interface RemoteDeviceInput {
  name: string
  protocol: string
  modbusTcpConfig?: {
    transport?: string
    host?: string
    port?: number
    slaveId?: number
    timeout: number
    ioGroups: {
      id: string
      name: string
      functionCode: string
      cycleTime: number
      offset: string
      errorHandling: 'keep-last-value' | 'set-to-zero'
      ioPoints?: { iecLocation: string; type: string }[]
    }[]
  }
}

export interface RemoteEndpoint {
  host: string
  port: number
  timeoutMs: number
}

export interface RemotePoint {
  /** The IEC address of the PLC variable, for example "%IX0.0". */
  address: string
  /** The IEC type of the point, for example "BOOL" or "INT". */
  type: string
}

/** One IO group of a remote device, ready to run. */
export interface RemoteGroup {
  /** A key that is unique in the plan. */
  key: string
  /** The device and the group, for a message. */
  label: string
  endpoint: RemoteEndpoint
  unitId: number
  functionCode: FunctionCode
  offset: number
  length: number
  /** The time between two runs of the group, in milliseconds. */
  cycleTime: number
  errorHandling: 'keep-last-value' | 'set-to-zero'
  /** Point n is the element offset + n of the device. */
  points: RemotePoint[]
}

export interface RemotePlan {
  groups: RemoteGroup[]
  /** The groups that cannot run, with the reason. */
  problems: string[]
}

const READ_CODES = new Set<FunctionCode>([1, 2, 3, 4])
const isRead = (fc: FunctionCode): fc is ReadFunctionCode => READ_CODES.has(fc)
const isBitCode = (fc: FunctionCode): boolean => fc === 1 || fc === 2 || fc === 5 || fc === 15

/** The Modbus port of a remote device with no port. */
export const MODBUS_TCP_PORT = 502

function parseOffset(text: string): number | null {
  const t = text.trim()
  const n = /^0x[0-9a-f]+$/i.test(t) ? parseInt(t, 16) : /^\d+$/.test(t) ? Number(t) : NaN
  return Number.isInteger(n) && n >= 0 && n <= 0xffff ? n : null
}

/** Gives the plan of the Modbus TCP remote devices of a project. */
export function remoteIoPlan(devices: readonly RemoteDeviceInput[] | undefined): RemotePlan {
  const groups: RemoteGroup[] = []
  const problems: string[] = []
  for (const device of devices ?? []) {
    const config = device.modbusTcpConfig
    if (device.protocol !== 'modbus-tcp' || !config) continue
    if (config.transport === 'rtu') {
      problems.push(`${device.name}: the simulator has no serial port, so it does not run Modbus RTU.`)
      continue
    }
    const host = config.host?.trim() ?? ''
    if (host === '') {
      problems.push(`${device.name}: the device has no IP address.`)
      continue
    }
    const endpoint = {
      host,
      port: config.port ?? MODBUS_TCP_PORT,
      timeoutMs: config.timeout > 0 ? config.timeout : 1000,
    }
    for (const g of config.ioGroups) {
      const label = `${device.name}, ${g.name}`
      const fc = Number(g.functionCode) as FunctionCode
      const offset = parseOffset(g.offset)
      if (offset === null) {
        problems.push(`${label}: the start address "${g.offset}" is not a number from 0 to 65535.`)
        continue
      }
      const points = (g.ioPoints ?? []).map((p) => ({ address: p.iecLocation.trim().toUpperCase(), type: p.type }))
      if (points.length === 0) continue
      groups.push({
        key: `${device.name}/${g.id}`,
        label,
        endpoint,
        unitId: config.slaveId ?? 1,
        functionCode: fc,
        offset,
        length: points.length,
        cycleTime: g.cycleTime > 0 ? g.cycleTime : 100,
        errorHandling: g.errorHandling,
        points,
      })
    }
  }
  return { groups, problems }
}

/** The addresses of the PLC variables that the plan reads from the PLC: the points of the write groups. */
export const outputAddresses = (plan: RemotePlan): string[] =>
  plan.groups.filter((g) => !isRead(g.functionCode)).flatMap((g) => g.points.map((p) => p.address))

/** What the remote I/O needs from the PLC. The debugger gives it. */
export interface RemoteIoPort {
  /** The value of the PLC variable at an address, as the debugger gives it, or undefined. */
  read(address: string): string | undefined
  /** Forces the PLC variable at an address. Gives a message, or null on success. */
  force(address: string, value: string): Promise<string | null>
}

/** Sends a PDU to a unit of a Modbus TCP device, and gives the PDU of the response. */
export type ModbusTransact = (endpoint: RemoteEndpoint, unitId: number, pdu: Uint8Array) => Promise<Uint8Array>

export interface RemoteIoState {
  /** The time of the last run of each group, by key. */
  lastRun: ReadonlyMap<string, number>
  /** The values that the remote I/O forces now, by address. */
  forced: ReadonlyMap<string, string>
  /** The last error of each group, by key. A group that runs well has none. */
  errors: ReadonlyMap<string, string>
}

export const idleRemoteIo = (): RemoteIoState => ({ lastRun: new Map(), forced: new Map(), errors: new Map() })

const isTrue = (value: string): boolean => value === '1' || value.toUpperCase() === 'TRUE'

const SIGNED = new Set(['INT', 'SINT'])

/** The text of a register for a point of a type: INT is signed. */
function registerText(word: number, type: string): string {
  if (SIGNED.has(type.toUpperCase()) && word >= 0x8000) return String(word - 0x10000)
  return String(word)
}

/** The register of the value of a PLC variable. */
function registerOf(value: string): number {
  if (isTrue(value)) return 1
  const n = Number(value)
  return Number.isFinite(n) ? Math.trunc(n) & 0xffff : 0
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

async function readGroup(g: RemoteGroup, transact: ModbusTransact): Promise<string[]> {
  const fc = g.functionCode as ReadFunctionCode
  const pdu = await transact(g.endpoint, g.unitId, readRequest(fc, g.offset, g.length))
  if (fc === 1 || fc === 2) return parseBits(fc, g.length, pdu).map((b) => (b ? 'TRUE' : 'FALSE'))
  return parseRegisters(fc, g.length, pdu).map((w, i) => registerText(w, g.points[i].type))
}

async function writeGroup(g: RemoteGroup, values: string[], transact: ModbusTransact): Promise<void> {
  const fc = g.functionCode
  const single = fc === 5 || fc === 6
  const request = isBitCode(fc)
    ? writeCoilsRequest(g.offset, values.map(isTrue), single)
    : writeRegistersRequest(g.offset, values.map(registerOf), single)
  checkWriteResponse(fc as 5 | 6 | 15 | 16, await transact(g.endpoint, g.unitId, request))
}

/**
 * One tick of the remote I/O at the time now, in milliseconds. A group runs when its cycle time
 * is over. A read group forces each point that changed. When a read fails, a group with
 * "set-to-zero" forces its points to zero, and a group with "keep-last-value" keeps them.
 * A write group waits, with no error, until the debugger has a value for each point.
 */
export async function remoteIoTick(
  plan: RemotePlan,
  state: RemoteIoState,
  port: RemoteIoPort,
  transact: ModbusTransact,
  now: number,
): Promise<RemoteIoState> {
  const lastRun = new Map(state.lastRun)
  const forced = new Map(state.forced)
  const errors = new Map(state.errors)
  const force = async (address: string, value: string): Promise<string | null> => {
    if (forced.get(address) === value) return null
    const error = await port.force(address, value)
    if (!error) forced.set(address, value)
    return error
  }
  for (const g of plan.groups) {
    const last = lastRun.get(g.key)
    if (last !== undefined && now - last < g.cycleTime) continue
    lastRun.set(g.key, now)
    try {
      if (isRead(g.functionCode)) {
        let values: string[]
        try {
          values = await readGroup(g, transact)
        } catch (e) {
          if (g.errorHandling === 'set-to-zero') {
            const zero = isBitCode(g.functionCode) ? 'FALSE' : '0'
            for (const p of g.points) await force(p.address, zero)
          }
          throw e
        }
        let error: string | null = null
        for (let i = 0; i < g.points.length; i++) error = (await force(g.points[i].address, values[i])) ?? error
        if (error) throw new Error(error)
      } else {
        const values = g.points.map((p) => port.read(p.address))
        if (values.some((v) => v === undefined)) {
          // The debugger has not read each output yet, for example at the start of a session. The
          // group runs at the next tick, and its last error stays.
          if (last === undefined) lastRun.delete(g.key)
          else lastRun.set(g.key, last)
          continue
        }
        await writeGroup(g, values as string[], transact)
      }
      errors.delete(g.key)
    } catch (e) {
      errors.set(g.key, `${g.label}: ${message(e)}`)
    }
  }
  return { lastRun, forced, errors }
}

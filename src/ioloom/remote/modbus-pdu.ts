// The Modbus PDUs that IOloom sends as a Modbus client (the master), and the MBAP header of
// Modbus TCP. Only the function codes of the IO groups: read coils (1), read discrete inputs (2),
// read holding registers (3), read input registers (4), write single coil (5), write single
// register (6), write multiple coils (15) and write multiple registers (16).
// This file has no dependency on Node, Electron, or React.

export type ReadFunctionCode = 1 | 2 | 3 | 4
export type WriteFunctionCode = 5 | 6 | 15 | 16
export type FunctionCode = ReadFunctionCode | WriteFunctionCode

/** The server answered with a Modbus exception. */
export class ModbusException extends Error {
  constructor(
    readonly functionCode: number,
    readonly code: number,
  ) {
    super(
      `The Modbus server refused function ${functionCode} with exception ${code} (${EXCEPTIONS[code] ?? 'unknown'}).`,
    )
  }
}

const EXCEPTIONS: Record<number, string> = {
  1: 'illegal function',
  2: 'illegal data address',
  3: 'illegal data value',
  4: 'server device failure',
  6: 'server device busy',
  10: 'gateway path unavailable',
  11: 'gateway target device failed to respond',
}

/** The largest count of one read, from the PDU size of the protocol. */
export const MAX_READ: Record<ReadFunctionCode, number> = { 1: 2000, 2: 2000, 3: 125, 4: 125 }

const u16 = (n: number): [number, number] => [(n >> 8) & 0xff, n & 0xff]

function checkRange(address: number, count: number, max: number): void {
  if (!Number.isInteger(address) || address < 0 || address > 0xffff) {
    throw new RangeError(`The Modbus address ${address} is not in 0 to 65535.`)
  }
  if (!Number.isInteger(count) || count < 1 || count > max) {
    throw new RangeError(`The Modbus count ${count} is not in 1 to ${max}.`)
  }
  if (address + count > 0x10000) throw new RangeError(`The Modbus range ${address} + ${count} ends after 65535.`)
}

/** The request of a read: function code, start address, count. */
export function readRequest(fc: ReadFunctionCode, address: number, count: number): Uint8Array {
  checkRange(address, count, MAX_READ[fc])
  return new Uint8Array([fc, ...u16(address), ...u16(count)])
}

/** The request of a write of coils: FC 5 for one coil with single, else FC 15. */
export function writeCoilsRequest(address: number, values: readonly boolean[], single = false): Uint8Array {
  if (single) {
    checkRange(address, values.length, 1)
    return new Uint8Array([5, ...u16(address), values[0] ? 0xff : 0x00, 0x00])
  }
  checkRange(address, values.length, 1968)
  const bytes = new Uint8Array(Math.ceil(values.length / 8))
  values.forEach((v, i) => {
    if (v) bytes[i >> 3] |= 1 << (i & 7)
  })
  return new Uint8Array([15, ...u16(address), ...u16(values.length), bytes.length, ...bytes])
}

/** The request of a write of registers: FC 6 for one register with single, else FC 16. */
export function writeRegistersRequest(address: number, values: readonly number[], single = false): Uint8Array {
  const words = values.map((v) => v & 0xffff)
  if (single) {
    checkRange(address, words.length, 1)
    return new Uint8Array([6, ...u16(address), ...u16(words[0])])
  }
  checkRange(address, words.length, 123)
  return new Uint8Array([16, ...u16(address), ...u16(words.length), words.length * 2, ...words.flatMap(u16)])
}

function checkException(fc: number, pdu: Uint8Array): void {
  if (pdu.length === 0) throw new Error('The Modbus response is empty.')
  if (pdu[0] === (fc | 0x80)) throw new ModbusException(fc, pdu[1] ?? 0)
  if (pdu[0] !== fc) throw new Error(`The Modbus response has function ${pdu[0]}, not ${fc}.`)
}

/** The bits of the response of FC 1 or FC 2. */
export function parseBits(fc: 1 | 2, count: number, pdu: Uint8Array): boolean[] {
  checkException(fc, pdu)
  const n = pdu[1]
  if (pdu.length < 2 + n || n < Math.ceil(count / 8)) throw new Error('The Modbus response has too few bits.')
  return Array.from({ length: count }, (_, i) => ((pdu[2 + (i >> 3)] >> (i & 7)) & 1) === 1)
}

/** The registers of the response of FC 3 or FC 4, as unsigned 16-bit values. */
export function parseRegisters(fc: 3 | 4, count: number, pdu: Uint8Array): number[] {
  checkException(fc, pdu)
  const n = pdu[1]
  if (pdu.length < 2 + n || n < count * 2) throw new Error('The Modbus response has too few registers.')
  return Array.from({ length: count }, (_, i) => (pdu[2 + 2 * i] << 8) | pdu[3 + 2 * i])
}

/** Checks the response of a write. */
export function checkWriteResponse(fc: WriteFunctionCode, pdu: Uint8Array): void {
  checkException(fc, pdu)
  if (pdu.length < 5) throw new Error('The Modbus response of the write is too short.')
}

/** A Modbus TCP frame: the MBAP header, then the unit ID and the PDU. */
export function mbapFrame(transactionId: number, unitId: number, pdu: Uint8Array): Uint8Array {
  return new Uint8Array([...u16(transactionId), 0, 0, ...u16(pdu.length + 1), unitId & 0xff, ...pdu])
}

export interface MbapMessage {
  transactionId: number
  unitId: number
  pdu: Uint8Array
  /** The bytes of the frame, with the header. */
  size: number
}

/** Reads the first frame of a buffer. Gives null while the frame is not complete. */
export function parseMbap(buffer: Uint8Array): MbapMessage | null {
  if (buffer.length < 7) return null
  const length = (buffer[4] << 8) | buffer[5]
  if (buffer[2] !== 0 || buffer[3] !== 0) throw new Error('The frame is not Modbus: the protocol ID is not 0.')
  if (length < 2 || length > 254) throw new Error(`The Modbus frame has a length of ${length}.`)
  const size = 6 + length
  if (buffer.length < size) return null
  return {
    transactionId: (buffer[0] << 8) | buffer[1],
    unitId: buffer[6],
    pdu: buffer.slice(7, size),
    size,
  }
}

import {
  checkWriteResponse,
  mbapFrame,
  ModbusException,
  parseBits,
  parseMbap,
  parseRegisters,
  readRequest,
  writeCoilsRequest,
  writeRegistersRequest,
} from '../modbus-pdu'

const bytes = (u: Uint8Array) => [...u]

describe('the Modbus requests', () => {
  it('encodes a read with the start address and the count, high byte first', () => {
    expect(bytes(readRequest(1, 0x0013, 0x0025))).toEqual([0x01, 0x00, 0x13, 0x00, 0x25])
    expect(bytes(readRequest(4, 8, 1))).toEqual([0x04, 0x00, 0x08, 0x00, 0x01])
  })

  it('refuses a count or an address out of range', () => {
    expect(() => readRequest(3, 0, 126)).toThrow(/count 126/)
    expect(() => readRequest(1, 0, 0)).toThrow(/count 0/)
    expect(() => readRequest(1, 70000, 1)).toThrow(/address 70000/)
    expect(() => readRequest(1, 65535, 2)).toThrow(/ends after 65535/)
  })

  it('encodes the coils of FC 15 from the low bit of the first byte', () => {
    // The example of the Modbus specification: ten coils from address 19.
    const values = [true, false, true, true, false, false, true, true, true, false]
    expect(bytes(writeCoilsRequest(19, values))).toEqual([0x0f, 0x00, 0x13, 0x00, 0x0a, 0x02, 0xcd, 0x01])
    expect(bytes(writeCoilsRequest(172, [true], true))).toEqual([0x05, 0x00, 0xac, 0xff, 0x00])
    expect(bytes(writeCoilsRequest(172, [false], true))).toEqual([0x05, 0x00, 0xac, 0x00, 0x00])
  })

  it('encodes the registers of FC 16 and FC 6', () => {
    expect(bytes(writeRegistersRequest(1, [0x000a, 0x0102]))).toEqual([
      0x10, 0x00, 0x01, 0x00, 0x02, 0x04, 0x00, 0x0a, 0x01, 0x02,
    ])
    expect(bytes(writeRegistersRequest(1, [-1], true))).toEqual([0x06, 0x00, 0x01, 0xff, 0xff])
  })
})

describe('the Modbus responses', () => {
  it('decodes the bits and the registers', () => {
    expect(parseBits(1, 10, new Uint8Array([0x01, 0x02, 0xcd, 0x01]))).toEqual([
      true,
      false,
      true,
      true,
      false,
      false,
      true,
      true,
      true,
      false,
    ])
    expect(parseRegisters(3, 2, new Uint8Array([0x03, 0x04, 0x02, 0x2b, 0xff, 0xff]))).toEqual([0x022b, 0xffff])
  })

  it('gives the exception of the server', () => {
    const run = () => parseRegisters(3, 1, new Uint8Array([0x83, 0x02]))
    expect(run).toThrow(ModbusException)
    expect(run).toThrow('exception 2 (illegal data address)')
    expect(() => checkWriteResponse(5, new Uint8Array([0x85, 0x04]))).toThrow(/exception 4/)
  })

  it('refuses a response of another function or with too few values', () => {
    expect(() => parseBits(2, 1, new Uint8Array([0x01, 0x01, 0x00]))).toThrow(/function 1, not 2/)
    expect(() => parseRegisters(4, 2, new Uint8Array([0x04, 0x02, 0x00, 0x01]))).toThrow(/too few/)
  })
})

describe('the MBAP header of Modbus TCP', () => {
  it('frames a PDU and reads it back', () => {
    const frame = mbapFrame(0x1234, 7, new Uint8Array([3, 0, 0, 0, 2]))
    expect(bytes(frame)).toEqual([0x12, 0x34, 0, 0, 0, 6, 7, 3, 0, 0, 0, 2])
    expect(parseMbap(frame)).toEqual({
      transactionId: 0x1234,
      unitId: 7,
      pdu: new Uint8Array([3, 0, 0, 0, 2]),
      size: 12,
    })
  })

  it('waits for the rest of a frame, and refuses a frame that is not Modbus', () => {
    const frame = mbapFrame(1, 1, new Uint8Array([1, 0, 0, 0, 1]))
    expect(parseMbap(frame.slice(0, 5))).toBeNull()
    expect(parseMbap(frame.slice(0, 10))).toBeNull()
    expect(() => parseMbap(new Uint8Array([0, 1, 0, 9, 0, 6, 1, 1]))).toThrow(/protocol ID/)
  })
})

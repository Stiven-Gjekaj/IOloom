/**
 * A plain write of a debug variable: DEBUG_SET with flag 2 and the value, so the firmware writes the value without a
 * force (`openplc_debug_write`). An HMI on the simulator writes its setpoints and commands this way.
 */
import { EventEmitter } from 'node:events'

import { ModbusRtuClient } from '../modbus-rtu-client'

const DEBUG_SET = 0x42
const STATUS_SUCCESS = 0x7e
const SLAVE_ID = 1

/** A fake serial port that keeps each request and answers it with `reply`. */
class FakeSerialPort extends EventEmitter {
  isOpen = true
  written: Buffer[] = []
  reply: Buffer = Buffer.from([SLAVE_ID, DEBUG_SET, STATUS_SUCCESS, 0, 0])

  write(data: Uint8Array, callback?: (err?: Error | null) => void) {
    this.written.push(Buffer.from(data))
    callback?.(null)
    setTimeout(() => this.emit('data', Buffer.from(this.reply)), 0)
  }

  flush(callback?: (err?: Error | null) => void) {
    callback?.(null)
  }
}

function clientOn(port: FakeSerialPort): ModbusRtuClient {
  const client = new ModbusRtuClient({ port: 'x', baudRate: 115200, slaveId: SLAVE_ID, timeout: 500 })
  ;(client as unknown as { serialPort: unknown }).serialPort = port
  return client
}

describe('ModbusRtuClient.writeVariable', () => {
  it('sends DEBUG_SET with flag 2 and the whole value', async () => {
    const port = new FakeSerialPort()
    const result = await clientOn(port).writeVariable((3 << 16) | 0x0102, Buffer.from([0x1e, 0x00]))

    expect(result).toEqual({ success: true })
    expect(port.written).toHaveLength(1)
    const frame = port.written[0]
    // [id][FC][arr][elem:u16][flag][len:u16][value...][crc:2]
    expect([...frame.subarray(0, 10)]).toEqual([SLAVE_ID, DEBUG_SET, 3, 0x01, 0x02, 2, 0, 2, 0x1e, 0x00])
    expect(frame).toHaveLength(12)
  })

  it('keeps flag 1 for a force', async () => {
    const port = new FakeSerialPort()
    await clientOn(port).setVariable(5, true, Buffer.from([1]))

    expect(port.written[0][5]).toBe(1)
  })

  it('reports a refusal of the target', async () => {
    const port = new FakeSerialPort()
    port.reply = Buffer.from([SLAVE_ID, DEBUG_SET, 0x81, 0, 0])

    expect(await clientOn(port).writeVariable(5, Buffer.from([1]))).toEqual({
      success: false,
      error: 'ERROR_OUT_OF_BOUNDS',
    })
  })
})

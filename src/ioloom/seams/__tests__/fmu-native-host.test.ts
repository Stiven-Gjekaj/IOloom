import type { FmuSetup } from '../../model/fmu'
import { schematicStore } from '../../schematic/store'
import { FMU_HOST_CHANNELS } from '../fmu-host-channels'
import { createFmuNativeHost } from '../fmu-native-host'
import { createSchematicBridge } from '../schematic-preload'

const setup = { id: 'f1', fileName: 'Tank.fmu' } as FmuSetup

describe('the FMU helper of the schematic editor', () => {
  it('sends each request on the channels of the FMU helper, with the folder of the project', async () => {
    const invoke = jest.fn(async () => ({ status: 'ready' }))
    const bridge = createSchematicBridge({ invoke, on: jest.fn(), removeListener: jest.fn() } as never).fmu!
    schematicStore.getState().open('/project', {})
    const host = createFmuNativeHost(bridge)
    const data = new Uint8Array([1])
    await host.store('f1', data)
    expect(await host.start(setup)).toEqual({ status: 'ready' })
    await host.tick('f1', [{ type: 'Real', vr: 1, value: '2' }], 0.2, [{ type: 'Real', vr: 2 }])
    await host.stop('f1')
    expect(invoke.mock.calls).toEqual([
      [FMU_HOST_CHANNELS.store, '/project', 'f1', data],
      [FMU_HOST_CHANNELS.start, '/project', setup],
      [FMU_HOST_CHANNELS.tick, 'f1', [{ type: 'Real', vr: 1, value: '2' }], 0.2, [{ type: 'Real', vr: 2 }]],
      [FMU_HOST_CHANNELS.stop, 'f1'],
    ])
  })

  it('runs no binary for a project with no folder', async () => {
    const invoke = jest.fn()
    const host = createFmuNativeHost(
      createSchematicBridge({ invoke, on: jest.fn(), removeListener: jest.fn() } as never).fmu!,
    )
    schematicStore.getState().close()
    expect(await host.start(setup)).toEqual({
      status: 'unavailable',
      reason: 'The project has no folder for a copy of the FMU.',
    })
    await host.store('f1', new Uint8Array())
    expect(invoke).not.toHaveBeenCalled()
  })
})

// Seam: the entry of the utility process of the FMU helper. The main process starts it with
// utilityProcess.fork. It holds one helper process for each FMU that runs. If it stops, only
// the FMUs stop: the main process gives a message and starts a new one on the next start.
import type { FmuHostRequest } from './fmu-host-channels'
import { createFmuHostService } from './fmu-host-service'

interface ParentPort {
  on(event: 'message', listener: (e: { data: FmuHostRequest }) => void): void
  postMessage(message: unknown): void
}

const port = (process as unknown as { parentPort: ParentPort }).parentPort
const service = createFmuHostService()
port.on('message', (e) => {
  void service.handle(e.data).then((reply) => port.postMessage(reply))
})
// When this process stops, the stdin of each helper closes, and the helper stops too.

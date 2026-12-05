// Seam: the client of the FMU helper (`ioloom-fmu-host`, native/fmu-host/fmu-host.c). The helper
// runs one FMU in its own process. This client starts it, sends the commands of one tick, and
// stops it when it crashes or hangs. A fault of the FMU stops only its helper. This file uses Node.
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, normalize, sep } from 'node:path'

import JSZip from 'jszip'

/** The time that the helper has to load and initialize the FMU, in milliseconds. */
export const START_TIMEOUT_MS = 10_000
/** The time that the helper has for the commands of one tick, in milliseconds. */
export const TICK_TIMEOUT_MS = 2_000

/** A value to set: the FMI type, the value reference, and the value as text. */
export interface FmuSet {
  type: string
  vr: number
  value: string
}
/** A value to get. */
export interface FmuGet {
  type: string
  vr: number
}
/** The result of a tick: the time after the step, true at the end of the model, and the values. */
export interface FmuTickResult {
  time: number
  end: boolean
  values: string[]
}

/**
 * The folders of the binaries of the FMU that this computer can load, in the order of preference.
 * FMI 3.0 names a folder by architecture and system. FMI 2.0 has only the names darwin64,
 * linux64, win64, and win32, and the Reference FMUs add the FMI 3.0 names for ARM.
 */
export function binaryFolders(platform: NodeJS.Platform, arch: string): string[] {
  const cpu = arch === 'arm64' ? 'aarch64' : arch === 'x64' ? 'x86_64' : arch
  const system = platform === 'win32' ? 'windows' : platform
  const fmi2 =
    arch !== 'x64'
      ? []
      : platform === 'darwin'
        ? ['darwin64']
        : platform === 'linux'
          ? ['linux64']
          : platform === 'win32'
            ? ['win64']
            : []
  return [`${cpu}-${system}`, ...fmi2]
}

/** The extension of a shared library on a platform. */
export const libraryExtension = (platform: NodeJS.Platform): string =>
  platform === 'win32' ? '.dll' : platform === 'darwin' ? '.dylib' : '.so'

export interface ExtractedFmu {
  /** The folder that holds the files of the FMU. Remove it when the FMU stops. */
  dir: string
  library: string
  resources: string
}

/**
 * Writes the library of this computer and the resources of an FMU into a new temporary folder.
 * Gives null when the FMU has no binary for this computer. A path that goes out of its folder is
 * an error: a zip file can hold a name such as `../x`.
 */
export async function extractFmu(
  data: Uint8Array,
  modelIdentifier: string,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): Promise<ExtractedFmu | null> {
  const zip = await JSZip.loadAsync(data)
  const folder = binaryFolders(platform, arch).find((f) =>
    zip.file(`binaries/${f}/${modelIdentifier}${libraryExtension(platform)}`),
  )
  if (!folder) return null
  const dir = await mkdtemp(join(tmpdir(), 'ioloom-fmu-'))
  const wanted = Object.values(zip.files).filter(
    (f) => !f.dir && (f.name.startsWith(`binaries/${folder}/`) || f.name.startsWith('resources/')),
  )
  for (const f of wanted) {
    const target = normalize(join(dir, f.name))
    if (!target.startsWith(dir + sep)) {
      await rm(dir, { recursive: true, force: true })
      throw new Error(`The FMU has a file outside its folder: ${f.name}.`)
    }
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, await f.async('uint8array'))
  }
  await mkdir(join(dir, 'resources'), { recursive: true })
  return {
    dir,
    library: join(dir, 'binaries', folder, `${modelIdentifier}${libraryExtension(platform)}`),
    resources: join(dir, 'resources'),
  }
}

/** The description of the end of a process, for a message to the user. */
function exitText(code: number | null, signal: NodeJS.Signals | null): string {
  if (signal) return `the helper stopped with the signal ${signal}`
  if (code !== null && code > 255) return `the helper stopped with the code 0x${code.toString(16)}`
  return `the helper stopped with the code ${code ?? '?'}`
}

/** One FMU in one helper process. */
export class FmuHostSession {
  private readonly child: ChildProcessWithoutNullStreams
  private buffer = ''
  private readonly lines: string[] = []
  private waiter: (() => void) | null = null
  private stderr: string[] = []
  private exited: string | null = null

  private constructor(child: ChildProcessWithoutNullStreams) {
    this.child = child
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      this.buffer += chunk
      let n = this.buffer.indexOf('\n')
      while (n >= 0) {
        this.lines.push(this.buffer.slice(0, n).replace(/\r$/, ''))
        this.buffer = this.buffer.slice(n + 1)
        n = this.buffer.indexOf('\n')
      }
      this.wake()
    })
    child.stderr.setEncoding('utf8')
    // The messages of the FMU. The last lines go into the message of a fault.
    child.stderr.on('data', (chunk: string) => {
      this.stderr = [...this.stderr, ...chunk.split(/\r?\n/).filter(Boolean)].slice(-5)
    })
    child.on('error', (e) => {
      this.exited ??= `the helper did not start (${e.message})`
      this.wake()
    })
    // 'close' comes after the last output of the helper, so a last error line is not lost.
    child.on('close', (code, signal) => {
      this.exited ??= exitText(code, signal)
      this.wake()
    })
    // A write to a helper that stopped is not a fault of the app.
    child.stdin.on('error', () => undefined)
  }

  private wake(): void {
    const w = this.waiter
    this.waiter = null
    w?.()
  }

  /** The last messages of the FMU, for a message to the user. */
  private detail(): string {
    return this.stderr.length > 0 ? ` The last message of the FMU: ${this.stderr[this.stderr.length - 1]}` : ''
  }

  /** Reads n lines, or fails when the helper stops or the time ends. A timeout stops the helper. */
  private async read(n: number, timeoutMs: number): Promise<string[]> {
    const deadline = Date.now() + timeoutMs
    while (this.lines.length < n) {
      if (this.exited) throw new Error(`The FMU stopped: ${this.exited}.${this.detail()}`)
      const left = deadline - Date.now()
      if (left <= 0) {
        this.kill()
        throw new Error(`The FMU did not answer in ${timeoutMs / 1000} s, so IOloom stopped it.${this.detail()}`)
      }
      await new Promise<void>((done) => {
        const timer = setTimeout(done, left)
        this.waiter = () => {
          clearTimeout(timer)
          done()
        }
      })
    }
    return this.lines.splice(0, n)
  }

  /** Starts the helper and waits until the FMU is ready. */
  static async start(
    helper: string,
    args: { fmiVersion: '2.0' | '3.0'; library: string; modelIdentifier: string; token: string; resources: string },
    timeoutMs = START_TIMEOUT_MS,
  ): Promise<FmuHostSession> {
    const child = spawn(
      helper,
      [args.fmiVersion === '2.0' ? '2' : '3', args.library, args.modelIdentifier, args.token, args.resources],
      { stdio: 'pipe', windowsHide: true },
    )
    const session = new FmuHostSession(child)
    const [first] = await session.read(1, timeoutMs)
    if (first !== 'ready') {
      session.kill()
      throw new Error(first.startsWith('error ') ? first.slice('error '.length) : `The helper gave "${first}".`)
    }
    return session
  }

  /** Sets the inputs, does one step of h seconds, and gets the outputs. */
  async tick(sets: FmuSet[], h: number, gets: FmuGet[], timeoutMs = TICK_TIMEOUT_MS): Promise<FmuTickResult> {
    if (this.exited) throw new Error(`The FMU stopped: ${this.exited}.`)
    const commands = [
      ...sets.map((s) => `set ${s.type} ${s.vr} ${s.value}`),
      `step ${h}`,
      ...gets.map((g) => `get ${g.type} ${g.vr}`),
    ]
    // All commands go at once, and the answers come in the same order.
    this.child.stdin.write(commands.map((c) => `${c}\n`).join(''))
    const answers = await this.read(commands.length, timeoutMs)
    const fault = answers.find((a) => a.startsWith('error '))
    if (fault) throw new Error(fault.slice('error '.length))
    const step = answers[sets.length].split(' ')
    return {
      time: Number(step[1]),
      end: step[0] === 'end',
      values: answers.slice(sets.length + 1).map((a) => a.slice('value '.length)),
    }
  }

  /** Stops the helper. */
  kill(): void {
    if (!this.exited) this.child.kill('SIGKILL')
  }

  /** Asks the helper to stop, and stops it after a short time. */
  async stop(): Promise<void> {
    if (this.exited) return
    this.child.stdin.write('quit\n')
    try {
      await this.read(1, 1000)
    } catch {
      // The helper stopped, or it did not answer and read() stopped it.
    }
    this.kill()
  }
}

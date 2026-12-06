#!/usr/bin/env node
// Builds the FMU helper (native/fmu-host/fmu-host.c) into resources/bin/<platform>/<arch>/, where
// electron-builder takes the tool binaries from. The release workflow and CI run it on each target.
//
// Usage:
//   node scripts/build-fmu-host.js [--arch x64|arm64] [--crash-fmu <out-folder>]
//
// With --crash-fmu, it also builds the test FMU of native/fmu-host/test/crash-fmu.c as a library
// in that folder, for the tests of the helper.
const { execFileSync } = require('node:child_process')
const { mkdirSync, mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')

const root = resolve(__dirname, '..')
const args = process.argv.slice(2)
const option = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const arch = option('--arch') ?? process.arch
if (arch !== 'x64' && arch !== 'arm64') throw new Error(`The architecture must be x64 or arm64, not ${arch}.`)
const platform = process.platform

/** The compiler and its options for a target. */
function compile(source, output, shared) {
  const run = (cmd, cmdArgs) => {
    console.log([cmd, ...cmdArgs].join(' '))
    execFileSync(cmd, cmdArgs, { stdio: 'inherit' })
  }
  if (platform === 'darwin') {
    const target = arch === 'x64' ? 'x86_64' : 'arm64'
    run('clang', [
      '-O2',
      '-Wall',
      '-arch',
      target,
      '-mmacosx-version-min=11.0',
      ...(shared ? ['-dynamiclib'] : []),
      '-o',
      output,
      source,
    ])
  } else if (platform === 'linux') {
    run('cc', [
      '-O2',
      '-Wall',
      ...(shared ? ['-shared', '-fPIC'] : []),
      '-o',
      output,
      source,
      ...(shared ? [] : ['-ldl']),
    ])
  } else if (platform === 'win32') {
    // MSVC of the runner. vcvarsall.bat sets the tools of the target: x64, arm64, or the x64 tools
    // that build for ARM64. /MT links the C runtime into the helper, so the installer needs no
    // Visual C++ runtime.
    const vswhere = join(
      process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)',
      'Microsoft Visual Studio',
      'Installer',
      'vswhere.exe',
    )
    const vs = execFileSync(vswhere, ['-latest', '-products', '*', '-property', 'installationPath'], {
      encoding: 'utf8',
    }).trim()
    const vcvars = join(vs, 'VC', 'Auxiliary', 'Build', 'vcvarsall.bat')
    const host = process.arch === 'arm64' ? 'arm64' : 'x64'
    const tools = host === arch ? arch : `${host}_${arch}`
    const work = mkdtempSync(join(tmpdir(), 'fmu-host-'))
    const cl = [
      'cl',
      '/nologo',
      '/O2',
      '/W3',
      '/MT',
      ...(shared ? ['/LD'] : []),
      `/Fe:"${output}"`,
      `"${source}"`,
    ].join(' ')
    const command = `call "${vcvars}" ${tools} >nul && ${cl}`
    console.log(command)
    execFileSync('cmd.exe', ['/d', '/s', '/c', `"${command}"`], {
      stdio: 'inherit',
      cwd: work,
      windowsVerbatimArguments: true,
    })
  } else {
    throw new Error(`The FMU helper does not build on ${platform}.`)
  }
}

const exe = platform === 'win32' ? '.exe' : ''
const binDir = join(root, 'resources', 'bin', platform, arch)
mkdirSync(binDir, { recursive: true })
compile(join(root, 'native', 'fmu-host', 'fmu-host.c'), join(binDir, `ioloom-fmu-host${exe}`), false)

const crashDir = option('--crash-fmu')
if (crashDir) {
  mkdirSync(crashDir, { recursive: true })
  const ext = platform === 'win32' ? '.dll' : platform === 'darwin' ? '.dylib' : '.so'
  compile(join(root, 'native', 'fmu-host', 'test', 'crash-fmu.c'), join(resolve(crashDir), `Crash${ext}`), true)
}

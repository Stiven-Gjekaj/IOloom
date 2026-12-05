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
const { mkdirSync } = require('node:fs')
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
    // clang finds the MSVC tools and the Windows SDK of the runner. The target names the architecture.
    const target = arch === 'x64' ? 'x86_64-pc-windows-msvc' : 'aarch64-pc-windows-msvc'
    run('clang', ['-O2', '-Wall', `--target=${target}`, ...(shared ? ['-shared'] : ['-static']), '-o', output, source])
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

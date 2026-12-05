/* Run with: npm run test:scripts */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

const { readSums, writeManifests } = require('../packaging/manifests')

const hash = (c) => c.repeat(64)
const sums = [
  `${hash('a')}  IOloom_1.2.3-ARM.dmg`,
  `${hash('b')}  IOloom_1.2.3.dmg`,
  `${hash('c')}  IOloom_1.2.3.exe`,
  `${hash('d')}  IOloom_1.2.3-ARM64.exe`,
  `${hash('e')}  ioloom_1.2.3_amd64.deb`,
].join('\n')

function written() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'manifests-'))
  const paths = writeManifests('1.2.3', sums, out)
  const read = (rel) => fs.readFileSync(path.join(out, rel), 'utf8')
  return { paths, read }
}

test('readSums reads the hash of each file, with or without the binary mark', () => {
  const m = readSums(`${hash('A')}  a.dmg\n${hash('b')} *b.exe\n\nnot a line`)
  assert.deepStrictEqual(
    [...m.entries()],
    [
      ['a.dmg', hash('a')],
      ['b.exe', hash('b')],
    ],
  )
})

test('the Homebrew cask names both Mac files with their hashes, and the URL of the release', () => {
  const { read } = written()
  const cask = read('homebrew-tap/Casks/ioloom.rb')
  assert.match(cask, /version "1\.2\.3"/)
  assert.match(cask, new RegExp(`arm:   "${hash('a')}"`))
  assert.match(cask, new RegExp(`intel: "${hash('b')}"`))
  assert.match(cask, /releases\/download\/v#\{version\}\/IOloom_#\{version\}#\{arch\}\.dmg/)
  assert.match(cask, /app "IOloom\.app"/)
})

test('the Scoop manifest names both Windows installers, and installs with no question into the Scoop folder', () => {
  const { read } = written()
  const m = JSON.parse(read('scoop-bucket/bucket/ioloom.json'))
  assert.strictEqual(m.version, '1.2.3')
  assert.deepStrictEqual(m.architecture['64bit'], {
    url: 'https://github.com/Stiven-Gjekaj/IOloom/releases/download/v1.2.3/IOloom_1.2.3.exe',
    hash: hash('c'),
  })
  assert.strictEqual(m.architecture.arm64.hash, hash('d'))
  assert.deepStrictEqual(m.installer.args, ['/S', '/currentuser', '/D=$dir'])
  assert.strictEqual(m.checkver, 'github')
})

test('the winget manifests have the three files, with the hashes in capitals', () => {
  const { paths, read } = written()
  const dir = 'winget-pkgs/manifests/s/StivenGjekaj/IOloom/1.2.3'
  assert.deepStrictEqual(
    paths
      .filter((p) => p.startsWith(dir))
      .map((p) => path.basename(p))
      .sort(),
    ['StivenGjekaj.IOloom.installer.yaml', 'StivenGjekaj.IOloom.locale.en-US.yaml', 'StivenGjekaj.IOloom.yaml'],
  )
  const installer = read(`${dir}/StivenGjekaj.IOloom.installer.yaml`)
  assert.match(installer, new RegExp(`InstallerSha256: ${hash('C')}`))
  assert.match(installer, /Architecture: arm64/)
  assert.match(installer, /InstallerType: nullsoft/)
})

test('a file that SHA256SUMS does not list stops the script', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'manifests-'))
  assert.throws(
    () => writeManifests('1.2.3', sums.split('\n').slice(1).join('\n'), out),
    /no line for IOloom_1\.2\.3-ARM\.dmg/,
  )
})

test('a release candidate gets no manifests', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'manifests-'))
  assert.throws(() => writeManifests('1.0.0-rc.1', sums, out), /release candidate/)
})

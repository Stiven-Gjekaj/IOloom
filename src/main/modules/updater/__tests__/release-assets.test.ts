import { installerArchs, isReleaseDownload, pickInstaller, type ReleaseAsset, sha256Of } from '../release-assets'

/** The asset names of the real v4.3.2 release (GitHub turned the spaces into dots). */
const ASSETS: ReleaseAsset[] = [
  'OpenPLC.Editor-4.3.2-ARM64.AppImage',
  'OpenPLC.Editor-4.3.2.AppImage',
  'OpenPLC.Editor_4.3.2-ARM64.exe',
  'OpenPLC.Editor_4.3.2.exe',
  'OpenPLC_Editor_4.3.2-ARM.dmg',
  'OpenPLC_Editor_4.3.2.dmg',
].map((name) => ({
  name,
  url: `https://github.com/ZeroWarnings/IOloom/releases/download/v4.3.2/${name}`,
  size: 1,
  digest: undefined,
}))

describe('pickInstaller', () => {
  it.each([
    ['win32', 'x64', 'OpenPLC.Editor_4.3.2.exe'],
    ['win32', 'arm64', 'OpenPLC.Editor_4.3.2-ARM64.exe'],
    ['darwin', 'x64', 'OpenPLC_Editor_4.3.2.dmg'],
    ['darwin', 'arm64', 'OpenPLC_Editor_4.3.2-ARM.dmg'],
    ['linux', 'x64', 'OpenPLC.Editor-4.3.2.AppImage'],
    ['linux', 'arm64', 'OpenPLC.Editor-4.3.2-ARM64.AppImage'],
  ] as const)('%s %s gets %s', (platform, arch, name) => {
    expect(pickInstaller(ASSETS, platform, arch)?.name).toBe(name)
  })

  it('finds nothing for a platform the editor does not ship', () => {
    expect(pickInstaller(ASSETS, 'freebsd', 'x64')).toBeNull()
  })

  it('picks the installer when the release names the owner from before the move', () => {
    const before = ASSETS.map((asset) => ({
      ...asset,
      url: `https://github.com/Stiven-Gjekaj/IOloom/releases/download/v4.3.2/${asset.name}`,
    }))
    expect(pickInstaller(before, 'linux', 'x64')?.url).toBe(before[1].url)
  })

  it('never picks an installer of the upstream OpenPLC Editor', () => {
    const upstream = ASSETS.map((asset) => ({
      ...asset,
      url: `https://github.com/Autonomy-Logic/openplc-editor/releases/download/v4.3.2/${asset.name}`,
    }))
    expect(pickInstaller(upstream, 'linux', 'x64')).toBeNull()
  })

  it('never picks a file hosted anywhere else', () => {
    const elsewhere = ASSETS.map((asset) => ({ ...asset, url: `https://example.com/${asset.name}` }))
    expect(pickInstaller(elsewhere, 'linux', 'x64')).toBeNull()
  })
})

describe('isReleaseDownload', () => {
  it.each(['Stiven-Gjekaj', 'ZeroWarnings'])('accepts a release file of %s/IOloom', (owner) => {
    expect(isReleaseDownload(`https://github.com/${owner}/IOloom/releases/download/v1.5.1/IOloom.dmg`)).toBe(true)
  })

  it.each([
    ['a different owner', 'https://github.com/someone/IOloom/releases/download/v1/a.exe'],
    ['an owner that starts the same', 'https://github.com/ZeroWarnings2/IOloom/releases/download/v1/a.exe'],
    ['an owner that ends the same', 'https://github.com/x-Stiven-Gjekaj/IOloom/releases/download/v1/a.exe'],
    ['an owner with a zero for the letter o', 'https://github.com/Zer0Warnings/IOloom/releases/download/v1/a.exe'],
    ['a different repository', 'https://github.com/ZeroWarnings/burnout/releases/download/v1/a.exe'],
    ['a repository that starts the same', 'https://github.com/ZeroWarnings/IOloom-x/releases/download/v1/a.exe'],
    ['a different host', 'https://example.com/ZeroWarnings/IOloom/releases/download/v1/a.exe'],
    ['a host that starts the same', 'https://github.com.example.com/ZeroWarnings/IOloom/releases/download/v1/a.exe'],
    ['a subdomain', 'https://raw.github.com/ZeroWarnings/IOloom/releases/download/v1/a.exe'],
    ['a different port', 'https://github.com:8443/ZeroWarnings/IOloom/releases/download/v1/a.exe'],
    ['a user name before the host', 'https://github.com@example.com/ZeroWarnings/IOloom/releases/download/v1/a.exe'],
    ['a user name on the correct host', 'https://user@github.com/ZeroWarnings/IOloom/releases/download/v1/a.exe'],
    ['http', 'http://github.com/ZeroWarnings/IOloom/releases/download/v1/a.exe'],
    [
      'a path that leaves the repository',
      'https://github.com/ZeroWarnings/IOloom/releases/download/../../../../someone/evil/releases/download/v1/a.exe',
    ],
    [
      'an encoded path that leaves the repository',
      'https://github.com/ZeroWarnings/IOloom/releases/download/%2e%2e/%2e%2e/%2e%2e/%2e%2e/someone/evil/a.exe',
    ],
    ['a file that is not in a release', 'https://github.com/ZeroWarnings/IOloom/raw/main/a.exe'],
    ['a release with no file', 'https://github.com/ZeroWarnings/IOloom/releases/download/v1/'],
    ['text that is not a URL', 'ZeroWarnings/IOloom/releases/download/v1/a.exe'],
  ])('refuses %s', (_reason, url) => {
    expect(isReleaseDownload(url)).toBe(false)
  })
})

describe('sha256Of', () => {
  it('reads a GitHub digest', () => {
    expect(sha256Of(`sha256:${'AB'.repeat(32)}`)).toBe('ab'.repeat(32))
  })

  it.each([undefined, '', 'sha512:abc', `sha256:${'a'.repeat(63)}`])('refuses %p', (digest) => {
    expect(sha256Of(digest)).toBeNull()
  })
})

describe('installerArchs', () => {
  it('a Mac running the Intel build under Rosetta prefers Apple silicon, then Intel', () => {
    expect(installerArchs('darwin', 'x64', true)).toEqual(['arm64', 'x64'])
  })

  it.each([
    ['darwin', 'x64', false, ['x64']],
    ['darwin', 'arm64', false, ['arm64']],
    ['win32', 'x64', true, ['x64']],
    ['win32', 'arm64', false, ['arm64']],
    ['linux', 'x64', false, ['x64']],
  ] as const)('%s %s (translated: %s) keeps %p', (platform, arch, translated, expected) => {
    expect(installerArchs(platform, arch, translated)).toEqual(expected)
  })
})

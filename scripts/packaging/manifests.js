/*
 * Writes the package manifests of a release of IOloom from its SHA256SUMS file:
 * - the Homebrew cask (Casks/ioloom.rb in Stiven-Gjekaj/homebrew-tap),
 * - the Scoop manifest (bucket/ioloom.json in Stiven-Gjekaj/scoop-bucket),
 * - the winget manifests (manifests/s/StivenGjekaj/IOloom/<version>/ for microsoft/winget-pkgs).
 *
 * Usage: node scripts/packaging/manifests.js <version> <SHA256SUMS> <out-dir>
 *
 * The manifests point at the files of the GitHub release. Change this script, and not the files
 * that it writes.
 */
const fs = require('fs')
const path = require('path')

const REPO = 'Stiven-Gjekaj/IOloom'
const HOMEPAGE = `https://github.com/${REPO}`
const DESCRIPTION = 'PLC editor and simulator for courses, with electrical schematics'

/** The file names of a release, by package and architecture. */
function releaseFiles(version) {
  return {
    macArm: `IOloom_${version}-ARM.dmg`,
    macIntel: `IOloom_${version}.dmg`,
    winX64: `IOloom_${version}.exe`,
    winArm64: `IOloom_${version}-ARM64.exe`,
  }
}

/** The hash of each file in a SHA256SUMS text, by file name. */
function readSums(text) {
  const sums = new Map()
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim())
    if (m) sums.set(m[2], m[1].toLowerCase())
  }
  return sums
}

function hashOf(sums, file) {
  const h = sums.get(file)
  if (!h) throw new Error(`SHA256SUMS has no line for ${file}.`)
  return h
}

const download = (version, file) => `${HOMEPAGE}/releases/download/v${version}/${file}`

/** A release candidate, such as 1.0.0-rc.1, is not for the package managers. */
function isPrerelease(version) {
  return version.includes('-')
}

function homebrewCask(version, sums) {
  const f = releaseFiles(version)
  return `# scripts/packaging/manifests.js in the IOloom repository writes this file from the
# SHA256SUMS of the release. Change the script, and not this file.
cask "ioloom" do
  arch arm: "-ARM", intel: ""

  version "${version}"
  sha256 arm:   "${hashOf(sums, f.macArm)}",
         intel: "${hashOf(sums, f.macIntel)}"

  url "${HOMEPAGE}/releases/download/v#{version}/IOloom_#{version}#{arch}.dmg"
  name "IOloom"
  desc "${DESCRIPTION}"
  homepage "${HOMEPAGE}"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: ">= :monterey"

  app "IOloom.app"

  zap trash: "~/Library/Application Support/IOloom"

  caveats <<~EOS
    No paid certificate signed IOloom, so macOS asks before it opens the
    app the first time. If macOS says that it cannot check the app, open
    System Settings, then Privacy & Security, and choose Open Anyway. Or take
    the mark off after the install:

      xattr -dr com.apple.quarantine #{appdir}/IOloom.app

    The projects stay where you save them. An uninstall does not remove them.
  EOS
end
`
}

function scoopManifest(version, sums) {
  const f = releaseFiles(version)
  const installer = { args: ['/S', '/currentuser', '/D=$dir'] }
  return `${JSON.stringify(
    {
      version,
      description: DESCRIPTION,
      homepage: HOMEPAGE,
      license: 'GPL-3.0-only',
      notes: 'No paid certificate signed IOloom, so Windows SmartScreen can ask before it opens the app.',
      architecture: {
        '64bit': { url: download(version, f.winX64), hash: hashOf(sums, f.winX64) },
        arm64: { url: download(version, f.winArm64), hash: hashOf(sums, f.winArm64) },
      },
      installer,
      uninstaller: { file: 'Uninstall IOloom.exe', args: ['/S'] },
      shortcuts: [['IOloom.exe', 'IOloom']],
      checkver: 'github',
      autoupdate: {
        architecture: {
          '64bit': { url: `${HOMEPAGE}/releases/download/v$version/IOloom_$version.exe` },
          arm64: { url: `${HOMEPAGE}/releases/download/v$version/IOloom_$version-ARM64.exe` },
        },
      },
    },
    null,
    4,
  )}\n`
}

const WINGET_ID = 'StivenGjekaj.IOloom'
const WINGET_SCHEMA = '1.6.0'

function wingetManifests(version, sums) {
  const f = releaseFiles(version)
  const head = (type) =>
    `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${type}.${WINGET_SCHEMA}.schema.json\n\n` +
    `PackageIdentifier: ${WINGET_ID}\nPackageVersion: ${version}\n`
  const installer = (arch, file) =>
    `- Architecture: ${arch}\n  InstallerUrl: ${download(version, file)}\n  InstallerSha256: ${hashOf(sums, file).toUpperCase()}\n`
  return {
    [`${WINGET_ID}.yaml`]: `${head('version')}DefaultLocale: en-US\nManifestType: version\nManifestVersion: ${WINGET_SCHEMA}\n`,
    [`${WINGET_ID}.installer.yaml`]:
      `${head('installer')}InstallerType: nullsoft\nScope: user\nUpgradeBehavior: install\nInstallers:\n` +
      installer('x64', f.winX64) +
      installer('arm64', f.winArm64) +
      `ManifestType: installer\nManifestVersion: ${WINGET_SCHEMA}\n`,
    [`${WINGET_ID}.locale.en-US.yaml`]:
      `${head('defaultLocale')}PackageLocale: en-US\nPublisher: Stiven Gjekaj\nPublisherUrl: https://github.com/Stiven-Gjekaj\n` +
      `PackageName: IOloom\nPackageUrl: ${HOMEPAGE}\nLicense: GPL-3.0-only\nLicenseUrl: ${HOMEPAGE}/blob/main/LICENSE\n` +
      `ShortDescription: ${DESCRIPTION}\nReleaseNotesUrl: ${HOMEPAGE}/releases/tag/v${version}\n` +
      `ManifestType: defaultLocale\nManifestVersion: ${WINGET_SCHEMA}\n`,
  }
}

/** Writes the manifests into the folder, in the layout of the three repositories. Gives the paths. */
function writeManifests(version, sumsText, outDir) {
  if (isPrerelease(version))
    throw new Error(`${version} is a release candidate; the package managers get stable releases only.`)
  const sums = readSums(sumsText)
  const files = {
    'homebrew-tap/Casks/ioloom.rb': homebrewCask(version, sums),
    'scoop-bucket/bucket/ioloom.json': scoopManifest(version, sums),
  }
  for (const [name, text] of Object.entries(wingetManifests(version, sums))) {
    files[`winget-pkgs/manifests/s/StivenGjekaj/IOloom/${version}/${name}`] = text
  }
  for (const [rel, text] of Object.entries(files)) {
    const out = path.join(outDir, rel)
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, text)
  }
  return Object.keys(files)
}

if (require.main === module) {
  const [version, sumsPath, outDir] = process.argv.slice(2)
  if (!version || !sumsPath || !outDir) {
    console.error('Usage: node scripts/packaging/manifests.js <version> <SHA256SUMS> <out-dir>')
    process.exit(2)
  }
  for (const p of writeManifests(version, fs.readFileSync(sumsPath, 'utf8'), outDir)) console.log(p)
}

module.exports = { homebrewCask, isPrerelease, readSums, releaseFiles, scoopManifest, wingetManifests, writeManifests }

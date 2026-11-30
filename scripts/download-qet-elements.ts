/**
 * Download the QElectroTech element collection for the installer.
 *
 * The symbol library of IOloom shows this collection with no network. The
 * collection is under CC-BY 3.0, so the installer also holds its license file.
 *
 * Usage:
 *   ts-node scripts/download-qet-elements.ts [--force]
 *
 * The commit comes from binary-versions.json ("qet-elements").
 * The result goes into resources/qet-elements: the .elmt files, the license
 * file, the credit file, the index file, and a file with the commit.
 */

import { execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'

import { makeCollection } from '../src/ioloom/library/collection'

const ROOT_DIR = path.resolve(__dirname, '..')
const TARGET_DIR = path.join(ROOT_DIR, 'resources', 'qet-elements')
const COMMIT_FILE = path.join(TARGET_DIR, '.commit')

interface Pin {
  repository: string
  commit: string
}

function pinned(): Pin {
  const versions = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'binary-versions.json'), 'utf-8'))
  const pin = versions['qet-elements'] as Pin | undefined
  if (!pin?.repository || !/^[0-9a-f]{40}$/.test(pin.commit ?? '')) {
    throw new Error('binary-versions.json has no "qet-elements" repository and full commit')
  }
  return pin
}

async function main(): Promise<void> {
  const force = process.argv.includes('--force')
  const pin = pinned()
  if (!force && fs.existsSync(COMMIT_FILE) && fs.readFileSync(COMMIT_FILE, 'utf-8').trim() === pin.commit) {
    console.log(`The QElectroTech elements at ${pin.commit} are already there.`)
    return
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ioloom-qet-'))
  try {
    const url = `https://codeload.github.com/${pin.repository}/tar.gz/${pin.commit}`
    console.log(`Download ${url}`)
    const response = await fetch(url)
    if (!response.ok) throw new Error(`The download failed: HTTP ${response.status}`)
    const archive = path.join(work, 'elements.tar.gz')
    fs.writeFileSync(archive, new Uint8Array(await response.arrayBuffer()))

    const extracted = path.join(work, 'extracted')
    fs.mkdirSync(extracted)
    execFileSync('tar', ['-xzf', archive, '-C', extracted], { stdio: 'inherit' })
    // The archive has one top folder: <repository name>-<commit>.
    const [top] = fs.readdirSync(extracted)
    if (!top) throw new Error('The archive is empty')

    fs.rmSync(TARGET_DIR, { recursive: true, force: true })
    const count = await makeCollection(path.join(extracted, top), TARGET_DIR, pin)
    fs.writeFileSync(COMMIT_FILE, `${pin.commit}\n`)
    console.log(`${count} elements are in ${path.relative(ROOT_DIR, TARGET_DIR)}.`)
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})

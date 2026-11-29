/* Run with: node --test scripts/__tests__ */

const { test } = require('node:test')
const assert = require('node:assert')

const notarizeMacos = require('../notarize').default

const context = {
  electronPlatformName: 'darwin',
  appOutDir: '/no/such/dir',
  packager: { appInfo: { productFilename: 'X' } },
}

function withEnv(env, run) {
  const saved = {}
  for (const key of Object.keys(env)) {
    saved[key] = process.env[key]
    if (env[key] === undefined) delete process.env[key]
    else process.env[key] = env[key]
  }
  return run().finally(() => {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
  })
}

test('an unsigned build in CI skips the notarization', () =>
  withEnv({ CI: 'true', IOLOOM_UNSIGNED_MAC: 'true', APPLE_ID: undefined, APPLE_ID_PASSWORD: undefined }, () =>
    assert.doesNotReject(notarizeMacos(context)),
  ))

test('a signed build in CI with no Apple ID still stops', () =>
  withEnv({ CI: 'true', IOLOOM_UNSIGNED_MAC: undefined, APPLE_ID: undefined, APPLE_ID_PASSWORD: undefined }, () =>
    assert.rejects(notarizeMacos(context), /APPLE_ID/),
  ))

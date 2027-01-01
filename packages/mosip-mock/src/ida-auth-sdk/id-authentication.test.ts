/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * OpenCRVS is also distributed under the terms of the Civil Registration
 * & Healthcare Disclaimer located at http://opencrvs.org/license.
 *
 * Copyright (C) The OpenCRVS Authors located at https://github.com/opencrvs/opencrvs-core/blob/master/AUTHORS.
 */
import test from 'node:test'
import assert from 'node:assert'
import crypto from 'node:crypto'
import Fastify from 'fastify'
import { PRIVATE_KEY } from '../constants'
import { idAuthenticationHandler } from './id-authentication'

/** Encrypts the way that mosip-api does, so that the handler can decrypt it. */
function encryptAuthData(authData: unknown) {
  const aesKey = crypto.randomBytes(32)
  const nonce = crypto.randomBytes(16)
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, nonce)
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(authData)),
    cipher.final()
  ])

  return {
    request: Buffer.concat([encrypted, cipher.getAuthTag(), nonce]).toString(
      'base64url'
    ),
    requestSessionKey: crypto
      .publicEncrypt(
        {
          key: crypto.createPublicKey(PRIVATE_KEY),
          padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: 'sha256'
        },
        aesKey
      )
      .toString('base64url')
  }
}

test('ID authentication with an age', async (t) => {
  // Jenny Doe in mock-identities.json was born on 2002-02-01
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-31') })

  const app = Fastify()
  app.post('/auth', idAuthenticationHandler)

  const authenticate = async (demographics: { dob?: string; age?: string }) => {
    const response = await app.inject({
      method: 'POST',
      url: '/auth',
      body: {
        transactionID: '1',
        individualId: '1234567891',
        ...encryptAuthData({
          demographics: {
            name: [{ language: 'eng', value: 'Jenny Doe' }],
            ...demographics
          }
        })
      }
    })
    return response.json().response.authStatus
  }

  await t.test('accepts the current age', async () => {
    assert.strictEqual(await authenticate({ age: '23' }), true)
  })

  await t.test('accepts a lower age, from an event in the past', async () => {
    assert.strictEqual(await authenticate({ age: '20' }), true)
  })

  await t.test('rejects an age that the person has not reached', async () => {
    assert.strictEqual(await authenticate({ age: '24' }), false)
  })

  await t.test('rejects age 0, as MOSIP does', async () => {
    assert.strictEqual(await authenticate({ age: '0' }), false)
  })

  await t.test('still compares the date of birth', async () => {
    assert.strictEqual(await authenticate({ dob: '2002/02/01' }), true)
    assert.strictEqual(await authenticate({ dob: '2002/02/02' }), false)
  })

  await t.test(
    'rejects a request with no date of birth and no age',
    async () => {
      assert.strictEqual(await authenticate({}), false)
    }
  )

  await t.test('compares both when both are sent', async () => {
    const age = '23'
    assert.strictEqual(await authenticate({ dob: '2002/02/01', age }), true)
    assert.strictEqual(await authenticate({ dob: '2002/02/02', age }), false)
  })

  await app.close()
})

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
import Fastify from 'fastify'
import {
  serializerCompiler,
  validatorCompiler
} from 'fastify-type-provider-zod'
import MOSIPAuthenticator from '@mosip/ida-auth-sdk'
import { verifyHandler, VerifySchema } from './verify'

test('POST /verify', async (t) => {
  const auth = t.mock.method(MOSIPAuthenticator.prototype, 'auth', async () =>
    Response.json({ response: { authStatus: true, authToken: 'token' } })
  )

  const app = Fastify()
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  app.post('/verify', { schema: { body: VerifySchema } }, verifyHandler)

  const verify = (fields: Record<string, unknown>) => {
    auth.mock.resetCalls()
    return app.inject({
      method: 'POST',
      url: '/verify',
      body: {
        nid: '1000011254',
        name: { firstname: 'Grace', surname: 'Nkhata' },
        ...fields
      }
    })
  }

  const sentDemographics = () =>
    auth.mock.calls[0]?.arguments[0]?.demographicData

  await t.test('sends the date of birth to MOSIP', async () => {
    const response = await verify({ dob: '1990-01-31' })

    assert.strictEqual(response.body, 'verified')
    assert.strictEqual(sentDemographics()?.dob, '1990/01/31')
    assert.strictEqual(sentDemographics()?.age, undefined)
  })

  await t.test('sends the age to MOSIP as a string', async () => {
    const response = await verify({
      age: { age: 36, asOfDateRef: 'child.dob' }
    })

    assert.strictEqual(response.body, 'verified')
    assert.strictEqual(sentDemographics()?.age, '36')
    assert.strictEqual(sentDemographics()?.dob, undefined)
  })

  await t.test(
    'rejects a request with no date of birth and no age',
    async () => {
      const response = await verify({})

      assert.strictEqual(response.statusCode, 400)
      assert.strictEqual(auth.mock.callCount(), 0)
    }
  )

  await app.close()
})

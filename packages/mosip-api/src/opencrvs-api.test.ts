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
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

// Must be set before ./constants (imported via ./opencrvs-api) reads the
// environment, hence the dynamic imports inside the tests
process.env.OPENCRVS_CLIENT_ID = 'test-client-id'
process.env.OPENCRVS_CLIENT_SECRET = 'test-client-secret'

const AUTH_URL = 'http://localhost:4040' // devDefault of OPENCRVS_AUTH_URL

test('system client authentication with OpenCRVS', async (t) => {
  const opencrvs = await import('./opencrvs-api')

  await t.test('obtains a token via the client_credentials grant', async () => {
    const requests: URLSearchParams[] = []
    const mswServer = setupServer(
      http.post(`${AUTH_URL}/token`, async ({ request }) => {
        // Parameters belong in the body — the query string leaks the secret.
        assert.strictEqual(new URL(request.url).search, '')
        const params = new URLSearchParams(await request.text())
        requests.push(params)

        assert.strictEqual(params.get('grant_type'), 'client_credentials')
        assert.strictEqual(params.get('client_id'), 'test-client-id')
        assert.strictEqual(params.get('client_secret'), 'test-client-secret')
        return HttpResponse.json({ access_token: 'system-token' })
      })
    )
    mswServer.listen()

    try {
      const token = await opencrvs.getSystemToken()
      assert.strictEqual(token, 'system-token')
      assert.strictEqual(requests.length, 1)
    } finally {
      mswServer.close()
    }
  })

  await t.test('throws when authentication is rejected', async () => {
    const mswServer = setupServer(
      http.post(`${AUTH_URL}/token`, () =>
        HttpResponse.json({ error: 'invalid_client' }, { status: 401 })
      )
    )
    mswServer.listen()

    try {
      await assert.rejects(opencrvs.getSystemToken(), opencrvs.OpenCRVSError)
    } finally {
      mswServer.close()
    }
  })
})

test('confirms a death registration without the birth-only child.nid', async () => {
  const { confirmRegistration } = await import('./opencrvs-api')
  const { env } = await import('./constants')
  let body = ''

  const mswServer = setupServer(
    http.post(
      `${env.OPENCRVS_GATEWAY_URL}/events/event.actions.register.accept`,
      async ({ request }) => {
        body = await request.text()
        return HttpResponse.json([{ result: { data: { json: {} } } }])
      }
    )
  )
  mswServer.listen()

  try {
    await confirmRegistration(
      { eventId: 'event', actionId: 'action', registrationNumber: 'B123' },
      { token: 'system-token' }
    )
    assert.match(body, /B123/)
    assert.doesNotMatch(body, /child\.nid/)
  } finally {
    mswServer.close()
  }
})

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

process.env.OPENCRVS_CLIENT_ID = 'test-client-id'
process.env.OPENCRVS_CLIENT_SECRET = 'test-client-secret'

test('token redirect_uri keeps backTo and drops the authorize response params', async () => {
  const { getAuthorizeRedirectUri } = await import('./esignet-api')

  assert.strictEqual(
    getAuthorizeRedirectUri(
      'http://localhost:3000/events/request/abc/review?backTo=%2Fworkqueue&code=Y29kZQ%3D%3D&state=fetch-user-info'
    ),
    'http://localhost:3000/events/request/abc/review?backTo=%2Fworkqueue'
  )
})

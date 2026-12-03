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
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'

vi.mock('node-fetch', () => ({
  default: vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({}),
    text: async () => ''
  })
}))

const transaction = { id: 'analytics-transaction' }

vi.mock('./postgres', () => ({
  getClient: () => ({
    transaction: () => ({
      execute: async (run: (trx: unknown) => Promise<unknown>) =>
        run(transaction)
    })
  })
}))

vi.mock('./analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./analytics')>()),
  importEvents: vi.fn()
}))

// Tests have no core API token, so syncLocations logs a warning and skips the locations.
vi.mock('@countryconfig/api/core-api-token', () => ({
  getCoreApiToken: vi.fn().mockRejectedValue(new Error('No token in tests'))
}))

import { importEvents } from './analytics'
import { createServer } from '../index'
import { coreKey } from '../tests/core-request'
import { informantNotificationTestData } from '../api/notification/testData'

const [{ eventDocument }] = informantNotificationTestData

describe('POST /reindex', () => {
  let server: any

  beforeEach(async () => {
    // Serve the test key as auth's key list before the server starts.
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(coreKey.jwks))
    )
    server = await createServer()
  })

  afterEach(() => {
    vi.mocked(global.fetch).mockRestore()
    vi.mocked(importEvents).mockReset()
  })

  it('writes a batch of records that core signed to the analytics database', async () => {
    const response = await server.server.inject(
      coreKey.request('POST', '/reindex', [eventDocument])
    )

    expect(response.statusCode).toBe(200)
    expect(importEvents).toHaveBeenCalledWith([eventDocument], transaction)
  })

  it('does not write a batch of records that core did not sign', async () => {
    const response = await server.server.inject({
      method: 'POST',
      url: '/reindex',
      payload: [eventDocument]
    })

    expect(response.statusCode).toBe(403)
    expect(importEvents).not.toHaveBeenCalled()
  })
})

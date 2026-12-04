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

const locations = [
  {
    id: '9e069dda-0d83-4f67-a4f2-9adbf5658e2e',
    name: 'Ibombo District Office',
    administrativeAreaId: '62a0ccb4-880d-4f30-8882-f256007dfff9',
    locationType: 'CRVS_OFFICE'
  }
]
const administrativeAreas = [
  {
    id: '62a0ccb4-880d-4f30-8882-f256007dfff9',
    name: 'Ibombo',
    parentId: null,
    validUntil: null
  }
]
const listLocations = vi.fn()

vi.mock('@opencrvs/toolkit/api', () => ({
  createClient: () => ({
    locations: { list: { query: listLocations } },
    administrativeAreas: {
      list: { query: async () => administrativeAreas }
    }
  })
}))

vi.mock('../api/core-api-token', () => ({
  getCoreApiToken: async () => 'country-config-system-token'
}))

vi.mock('./postgres', () => ({
  getClient: () => ({
    transaction: () => ({
      execute: async (run: (trx: unknown) => Promise<unknown>) => run({})
    })
  })
}))

vi.mock('./analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./analytics')>()),
  importEvent: vi.fn(),
  importLocations: vi.fn(),
  importAdministrativeAreas: vi.fn()
}))

import { importAdministrativeAreas, importLocations } from './analytics'
import { createServer } from '../index'
import { coreKey } from '../tests/core-request'
import { informantNotificationTestData } from '../api/notification/testData'
import { Event } from '../events/utils'
import { ActionType } from '@opencrvs/toolkit/events'

const birthNotification = informantNotificationTestData.find(
  ({ eventType, actionType }) =>
    eventType === Event.Birth && actionType === ActionType.NOTIFY
)
if (!birthNotification) {
  throw new Error('The test data has no birth notification.')
}
const { eventType, actionType, eventDocument } = birthNotification
const confirmationUrl = `/trigger/events/${eventType}/actions/${actionType}`

describe('Sync of locations into the analytics database', () => {
  let server: Awaited<ReturnType<typeof createServer>>

  beforeEach(async () => {
    // Serve the test key as auth's key list before the server starts.
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(coreKey.jwks))
    )
    listLocations.mockResolvedValue(locations)
    server = await createServer()
  })

  afterEach(() => {
    vi.mocked(global.fetch).mockRestore()
    vi.mocked(importLocations).mockReset()
    vi.mocked(importAdministrativeAreas).mockReset()
    listLocations.mockReset()
  })

  it('writes the locations after an action confirmation, with no reindex', async () => {
    const response = await server.server.inject(
      coreKey.request('POST', confirmationUrl, eventDocument)
    )

    expect(response.statusCode).toBe(200)
    expect(importAdministrativeAreas).toHaveBeenCalledWith(administrativeAreas)
    expect(importLocations).toHaveBeenCalledWith(locations)
  })

  it('does not write the locations again within an hour of the last sync', async () => {
    await server.server.inject(
      coreKey.request('POST', confirmationUrl, eventDocument)
    )
    await server.server.inject(
      coreKey.request('POST', confirmationUrl, eventDocument)
    )

    expect(importLocations).toHaveBeenCalledTimes(1)
  })

  it('writes the locations again more than an hour after the last sync', async () => {
    const lastSyncAt = Date.now()
    const now = vi.spyOn(Date, 'now').mockReturnValue(lastSyncAt)
    await server.server.inject(
      coreKey.request('POST', confirmationUrl, eventDocument)
    )

    now.mockReturnValue(lastSyncAt + 61 * 60 * 1000)
    await server.server.inject(
      coreKey.request('POST', confirmationUrl, eventDocument)
    )
    now.mockRestore()

    expect(importLocations).toHaveBeenCalledTimes(2)
  })

  it('accepts the action confirmation when the sync fails, and tries again on the next one', async () => {
    listLocations.mockRejectedValueOnce(new Error('events is not ready'))

    const first = await server.server.inject(
      coreKey.request('POST', confirmationUrl, eventDocument)
    )
    expect(first.statusCode).toBe(200)
    expect(importLocations).not.toHaveBeenCalled()

    const second = await server.server.inject(
      coreKey.request('POST', confirmationUrl, eventDocument)
    )
    expect(second.statusCode).toBe(200)
    expect(importLocations).toHaveBeenCalledWith(locations)
  })
})

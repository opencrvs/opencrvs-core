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
  importEvents: vi.fn(),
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

  function confirmAction() {
    return server.server.inject(
      coreKey.request('POST', confirmationUrl, eventDocument)
    )
  }

  function reindex() {
    return server.server.inject(
      coreKey.request('POST', '/reindex', [eventDocument])
    )
  }

  /**
   * The sync runs in the background. The mocks resolve as microtasks, so the
   * sync is complete when the next macrotask runs. Use this only to check
   * that something did not happen. A mock that waits for a timer or for I/O
   * breaks this rule.
   */
  function backgroundSyncCompleted() {
    return new Promise((resolve) => setImmediate(resolve))
  }

  it('writes the locations after an action confirmation, with no reindex', async () => {
    const response = await confirmAction()

    expect(response.statusCode).toBe(200)
    await vi.waitFor(() => {
      expect(importAdministrativeAreas).toHaveBeenCalledWith(
        administrativeAreas
      )
      expect(importLocations).toHaveBeenCalledWith(locations)
    })
  })

  it('answers the action confirmation before the sync completes', async () => {
    listLocations.mockReturnValue(new Promise(() => {}))

    const response = await confirmAction()

    expect(response.statusCode).toBe(200)
    expect(importLocations).not.toHaveBeenCalled()
  })

  it('starts one sync for action confirmations that arrive during a sync', async () => {
    let releaseLocations = () => {}
    listLocations.mockReturnValue(
      new Promise((resolve) => {
        releaseLocations = () => resolve(locations)
      })
    )

    await Promise.all([confirmAction(), confirmAction()])
    releaseLocations()
    await backgroundSyncCompleted()

    expect(listLocations).toHaveBeenCalledTimes(1)
    expect(importLocations).toHaveBeenCalledTimes(1)
  })

  it('does not write the locations again within an hour of the last sync', async () => {
    await confirmAction()
    await backgroundSyncCompleted()
    await confirmAction()
    await backgroundSyncCompleted()

    expect(importLocations).toHaveBeenCalledTimes(1)
  })

  it('writes the locations again more than an hour after the last sync', async () => {
    const lastSyncAt = Date.now()
    const now = vi.spyOn(Date, 'now').mockReturnValue(lastSyncAt)
    await confirmAction()
    await backgroundSyncCompleted()

    now.mockReturnValue(lastSyncAt + 61 * 60 * 1000)
    await confirmAction()

    await vi.waitFor(() => expect(importLocations).toHaveBeenCalledTimes(2))
    now.mockRestore()
  })

  it('accepts the action confirmation when the sync fails, and tries again on the next one', async () => {
    listLocations.mockRejectedValueOnce(new Error('events is not ready'))

    const first = await confirmAction()
    await backgroundSyncCompleted()
    expect(first.statusCode).toBe(200)
    expect(importLocations).not.toHaveBeenCalled()

    const second = await confirmAction()
    expect(second.statusCode).toBe(200)
    await vi.waitFor(() =>
      expect(importLocations).toHaveBeenCalledWith(locations)
    )
  })

  it('accepts a reindex batch when the sync fails, and tries again on the next one', async () => {
    listLocations.mockRejectedValueOnce(new Error('events is not ready'))

    const first = await reindex()
    await backgroundSyncCompleted()
    expect(first.statusCode).toBe(200)
    expect(importLocations).not.toHaveBeenCalled()

    const second = await reindex()
    expect(second.statusCode).toBe(200)
    await vi.waitFor(() =>
      expect(importLocations).toHaveBeenCalledWith(locations)
    )
  })

  it('starts one sync for reindex batches that arrive during a sync', async () => {
    let releaseLocations = () => {}
    listLocations.mockReturnValue(
      new Promise((resolve) => {
        releaseLocations = () => resolve(locations)
      })
    )

    const responses = await Promise.all([reindex(), reindex(), reindex()])
    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      200, 200, 200
    ])
    releaseLocations()
    await backgroundSyncCompleted()

    expect(listLocations).toHaveBeenCalledTimes(1)
    expect(importLocations).toHaveBeenCalledTimes(1)
  })
})

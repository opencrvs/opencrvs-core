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

// Core's requests carry no token; country config uses its own system client.
vi.mock('../core-api-token', () => ({
  getCoreApiToken: vi.fn().mockResolvedValue('mock-token')
}))

vi.mock('node-fetch', () => {
  return {
    default: vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => 'mock-public-key'
    })
  }
})

const locationGetMock = vi.hoisted(() => vi.fn())

vi.mock('@opencrvs/toolkit/api', () => ({
  createClient: vi.fn(() => ({
    locations: {
      get: {
        query: locationGetMock
      }
    }
  }))
}))

vi.mock('nanoid', () => {
  return {
    customAlphabet: vi.fn(() => {
      return vi.fn(() => 'P4JPMNEW3ZM3')
    })
  }
})
const sendMailMock = vi.fn().mockResolvedValue({ messageId: 'mocked-id' })
vi.mock('nodemailer', () => {
  return {
    createTransport: vi.fn(() => ({
      sendMail: sendMailMock
    }))
  }
})

import { createServer } from '../../index'
import { coreKey } from '../../tests/core-request'

import { informantNotificationTestData } from './testData'

const OFFICE_ID = '9e069dda-0d83-4f67-a4f2-9adbf5658e2e'
const OFFICE_NAME = 'Windmill village registrar office'

describe('Informant notification - Email', () => {
  let server: any

  beforeEach(async () => {
    vi.resetModules()
    sendMailMock.mockClear()
    locationGetMock.mockReset()
    locationGetMock.mockResolvedValue({
      id: OFFICE_ID,
      name: OFFICE_NAME
    })
    // Serve the test key as auth's key list before the server starts.
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(coreKey.jwks))
    )
    server = await createServer()
  })

  afterEach(() => {
    vi.mocked(global.fetch).mockRestore()
  })

  informantNotificationTestData.forEach(
    ({ eventType, actionType, eventDocument }) =>
      it(`${eventType} - ${actionType}`, async () => {
        await server.server.inject(
          coreKey.request(
            'POST',
            `/trigger/events/${eventType}/actions/${actionType}`,
            eventDocument
          )
        )

        expect(sendMailMock).toHaveBeenCalledTimes(1)
        expect(sendMailMock.mock.calls[0][0]).toMatchSnapshot()
      })
  )

  const [{ eventType, actionType, eventDocument }] =
    informantNotificationTestData

  function trigger(payload: unknown) {
    return server.server.inject(
      coreKey.request(
        'POST',
        `/trigger/events/${eventType}/actions/${actionType}`,
        payload
      )
    )
  }

  it('notifies with an empty office name when the office lookup fails', async () => {
    locationGetMock.mockRejectedValue(new Error('Location not found'))

    await trigger(eventDocument)

    expect(sendMailMock).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(sendMailMock.mock.calls[0][0])).not.toContain(
      OFFICE_NAME
    )
  })

  it('skips the office lookup when the action has no location', async () => {
    await trigger({
      ...eventDocument,
      actions: eventDocument.actions.map((action) => ({
        ...action,
        createdAtLocation: null
      }))
    })

    expect(locationGetMock).not.toHaveBeenCalled()
    expect(sendMailMock).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(sendMailMock.mock.calls[0][0])).not.toContain(
      OFFICE_NAME
    )
  })
})

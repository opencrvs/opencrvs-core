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
import { describe, expect, it } from 'vitest'
import { hasPersistedEventGet } from './persisted-queries'

const eventId = '9c52ac15-0e3d-4a6f-9a2b-5d3f1c7e8b10'
const otherEventId = 'f285c47c-7b1d-4c39-8e0a-2a6d4b9f1c33'

function persistedCache(
  ...queries: { queryKey: unknown[]; state: { status: string } }[]
) {
  return { clientState: { queries } }
}

function eventGetQuery(id: string, status = 'success') {
  return {
    queryKey: [['event', 'get'], { input: { eventId: id }, type: 'query' }],
    state: { status }
  }
}

function potentialDuplicatesQuery(id: string) {
  return {
    queryKey: ['event', 'potentialDuplicates', id],
    state: { status: 'success' }
  }
}

describe('hasPersistedEventGet', () => {
  it('returns false when the only query key does not start with a tRPC path', () => {
    const entries = [persistedCache(potentialDuplicatesQuery(eventId))]

    expect(hasPersistedEventGet(entries, eventId)).toBe(false)
  })

  it('finds event.get after a query key that does not start with a tRPC path', () => {
    const entries = [
      persistedCache(
        potentialDuplicatesQuery(otherEventId),
        eventGetQuery(eventId)
      )
    ]

    expect(hasPersistedEventGet(entries, eventId)).toBe(true)
  })

  it('returns true for a successful event.get query of the event', () => {
    const entries = [persistedCache(eventGetQuery(eventId))]

    expect(hasPersistedEventGet(entries, eventId)).toBe(true)
  })

  it('returns false when event.get is for another event', () => {
    const entries = [persistedCache(eventGetQuery(otherEventId))]

    expect(hasPersistedEventGet(entries, eventId)).toBe(false)
  })

  it('returns false when event.get has not succeeded', () => {
    const entries = [persistedCache(eventGetQuery(eventId, 'pending'))]

    expect(hasPersistedEventGet(entries, eventId)).toBe(false)
  })

  it('returns false for null entries and entries without a client state', () => {
    const entries = [null, { draft: 'local-drafts' }]

    expect(hasPersistedEventGet(entries, eventId)).toBe(false)
  })
})

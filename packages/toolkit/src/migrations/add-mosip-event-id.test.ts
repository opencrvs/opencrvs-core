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
import { Project } from 'ts-morph'
import { describe, expect, it, vi } from 'vitest'
import { addMosipEventId, EVENT_ID_TODO } from './add-mosip-event-id'

describe('addMosipEventId', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)

  it('adds the id of the record to each MOSIP registration payload, once', () => {
    const project = new Project({ useInMemoryFileSystem: true })
    const sourceFile = project.createSourceFile(
      'registration.ts',
      `import { createMosipInteropClient } from '@opencrvs/mosip/api'

async function register(event, trackingId) {
  await client.register({
    trackingId: event.trackingId,
    requestFields: {}
  })
  await client.register({ trackingId, requestFields: {} })
  await client.register({ eventId: event.id, trackingId: event.trackingId, requestFields: {} })
  await server.register({ plugin })
}
`
    )

    expect(addMosipEventId(sourceFile)).toBe(1)
    expect(addMosipEventId(sourceFile)).toBe(0)
    expect(sourceFile.getFullText())
      .toBe(`import { createMosipInteropClient } from '@opencrvs/mosip/api'

async function register(event, trackingId) {
  await client.register({
    eventId: event.id,
    trackingId: event.trackingId,
    requestFields: {}
  })
  // ${EVENT_ID_TODO}
  await client.register({ trackingId, requestFields: {} })
  await client.register({ eventId: event.id, trackingId: event.trackingId, requestFields: {} })
  await server.register({ plugin })
}
`)
  })
})

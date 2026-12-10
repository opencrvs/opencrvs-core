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
import { renderHook } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import React, { PropsWithChildren } from 'react'
import { vi } from 'vitest'
import {
  ActionType,
  generateEventDocument,
  tennisClubMembershipEvent,
  versionedTennisClubMembershipEvent
} from '@opencrvs/commons/client'
import {
  addLocalEventConfig,
  setEventData
} from '@client/v2-events/features/events/useEvents/api'
import { queryClient, TRPCProvider } from '@client/v2-events/trpc'
import { createTemporaryId } from '@client/v2-events/utils'
import { useFileUpload } from './useFileUpload'

const uploadedPaths: string[] = []

/*
 * Do not use `request.formData()` here. In Node.js 26, the undici multipart parser
 * creates file entries with the global `File`, which is the jsdom `File` in this
 * environment, and then rejects them. Read the `path` field from the raw body instead.
 */
async function readPathField(request: Request) {
  const body = await request.text()
  return /name="path"\r\n\r\n([^\r]*)\r\n/.exec(body)?.[1]
}

const server = setupServer(
  http.post('/api/upload', async ({ request }) => {
    const path = String(await readPathField(request))
    uploadedPaths.push(path)
    return HttpResponse.text(path)
  })
)

beforeAll(() => {
  /*
   * `cacheFile` writes to the service worker cache, which does not exist in jsdom.
   * An empty cache listing makes it a no-op.
   */
  vi.stubGlobal('caches', { keys: () => [] })
  server.listen()
})
afterEach(() => {
  server.resetHandlers()
  queryClient.clear()
  uploadedPaths.length = 0
})
afterAll(() => server.close())

function wrapper({ children }: PropsWithChildren) {
  return <TRPCProvider waitForClientRestored={false}>{children}</TRPCProvider>
}

const file = new File(['test'], 'photo.jpg', { type: 'image/jpeg' })

describe('uploading a file for an event that only has a temporary id', () => {
  test('uploads to the canonical event path once the event has been created', async () => {
    const event = generateEventDocument({
      configuration: tennisClubMembershipEvent,
      actions: [{ type: ActionType.CREATE }]
    })
    const temporaryId = createTemporaryId()

    addLocalEventConfig(versionedTennisClubMembershipEvent)

    /*
     * Mimics what the event creation mutation does when the backend responds:
     * the event is stored under its temporary id, pointing to the canonical document.
     */
    setEventData(temporaryId, event)

    const { result } = renderHook(
      () => useFileUpload(`events/${temporaryId}/`, 'my-field'),
      { wrapper }
    )

    await result.current.uploadFileAsync(file)

    expect(uploadedPaths).toEqual([`events/${event.id}/`])
  })

  test('does not upload to the temporary event path while the event is unsynced', async () => {
    const temporaryId = createTemporaryId()

    const { result } = renderHook(
      () => useFileUpload(`events/${temporaryId}/`, 'my-field'),
      { wrapper }
    )

    result.current.uploadFile(file)

    /*
     * The mutation is expected to keep retrying instead of storing the file under a
     * path the backend will never be able to resolve.
     */
    await new Promise((resolve) => setTimeout(resolve, 1000))

    expect(uploadedPaths).toEqual([])
  })
})

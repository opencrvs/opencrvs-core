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
import React, { PropsWithChildren } from 'react'
import { IntlProvider } from 'react-intl'
import { act, render, waitFor } from '@testing-library/react'
import { focusManager, onlineManager } from '@tanstack/react-query'
import { createTRPCMsw, httpLink } from '@vafanassieff/msw-trpc'
import { setupServer } from 'msw/node'
import {
  Location,
  toClientLocation,
  UUID,
  V2_DEFAULT_MOCK_LOCATIONS
} from '@opencrvs/commons/client'
import {
  AppRouter,
  queryClient,
  trpcOptionsProxy,
  TRPCProvider
} from '@client/v2-events/trpc'
import { buildInactiveLocation } from '@client/tests/v2-events/location.utils'
import { OfficeStatusWatcher } from './config'

/*
 * https://github.com/opencrvs/opencrvs-core/issues/14727
 *
 * A user whose office is deactivated while they are logged in must see the
 * "office inactive" overlay as soon as the client can learn about it. The
 * office is cached with a 24-hour stale time, so today the client only learns
 * about it from the 5-minute poll, which runs only while the app stays in the
 * foreground. On a phone that rarely happens, so the overlay never shows.
 *
 * Each test below starts with the office cached as active and fresh (as it is
 * after login, or after the persisted cache is restored), while the server
 * already has it as inactive.
 */

// `setupTests` mocks this module for all tests. These tests need the real
// query defaults, so they unmock it.
vi.unmock('@client/v2-events/hooks/useLocations')

const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [httpLink({ url: '/api/events' })]
})

const activeOffice = V2_DEFAULT_MOCK_LOCATIONS.find(
  (l) => l.locationType === 'CRVS_OFFICE'
)
if (!activeOffice) {
  throw new Error('V2_DEFAULT_MOCK_LOCATIONS must contain an office')
}

const inactiveOffice = buildInactiveLocation({
  id: activeOffice.id,
  name: activeOffice.name,
  locationType: activeOffice.locationType,
  administrativeAreaId: activeOffice.administrativeAreaId as UUID
})

let serverOffice: Location = inactiveOffice
let officeRequests = 0

const server = setupServer(
  tRPCMsw.locations.get.query(() => {
    officeRequests++
    return serverOffice
  })
)

beforeAll(async () => {
  // When the module loads, it registers the query defaults of `locations.get`.
  await import('@client/v2-events/hooks/useLocations')
  server.listen()
})
afterAll(() => server.close())

beforeEach(() => {
  queryClient.clear()
  onlineManager.setOnline(true)
  officeRequests = 0
  serverOffice = inactiveOffice
  // The office as the client cached it before it was deactivated. Setting it
  // here marks it as fetched just now, so it is fresh for the 24-hour stale time.
  queryClient.setQueryData(
    trpcOptionsProxy.locations.get.queryKey({ id: activeOffice.id }),
    toClientLocation(activeOffice) as never
  )
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
})

let caughtError: string | null = null

class CatchError extends React.Component<PropsWithChildren> {
  state = { failed: false }
  static getDerivedStateFromError(error: Error) {
    caughtError = error.message
    return { failed: true }
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

function renderWatcher() {
  caughtError = null
  return render(
    <IntlProvider locale="en" onError={() => undefined}>
      <TRPCProvider waitForClientRestored={false}>
        <CatchError>
          <OfficeStatusWatcher officeId={activeOffice!.id} />
        </CatchError>
      </TRPCProvider>
    </IntlProvider>
  )
}

const OVERLAY_TITLE = 'Your assigned office has been made inactive'

async function expectOverlay() {
  await waitFor(() => expect(caughtError).toContain(OVERLAY_TITLE))
}

test('shows the overlay at app start when the office was deactivated after the cache was filled', async () => {
  renderWatcher()

  await expectOverlay()
  expect(officeRequests).toBeGreaterThan(0)
})

test('shows the overlay when the app comes back online', async () => {
  // The office is still active while the app starts.
  serverOffice = activeOffice
  renderWatcher()
  await act(async () => undefined)
  expect(caughtError).toBeNull()

  // It is deactivated while the device is offline.
  act(() => onlineManager.setOnline(false))
  serverOffice = inactiveOffice
  act(() => onlineManager.setOnline(true))

  await expectOverlay()
})

test('shows the overlay when the app returns to the foreground', async () => {
  serverOffice = activeOffice
  renderWatcher()
  await act(async () => undefined)
  expect(caughtError).toBeNull()

  // The office is deactivated while the app is in the background.
  act(() => focusManager.setFocused(false))
  serverOffice = inactiveOffice
  act(() => focusManager.setFocused(true))

  await expectOverlay()
})

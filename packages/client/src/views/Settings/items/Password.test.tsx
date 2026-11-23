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
import * as React from 'react'
import { vi } from 'vitest'
import { setupServer } from 'msw/node'
import { createTRPCMsw, httpLink } from '@vafanassieff/msw-trpc'
import superjson from 'superjson'
import { createStore } from '@client/store'
import { createTestComponent, userDetails } from '@client/tests/util'
import { setUserDetails } from '@client/profile/profileActions'
import { AppRouter, queryClient, TRPCProvider } from '@client/v2-events/trpc'
import { usePassword } from '@client/views/Settings/items/Password'

const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [httpLink({ url: '/api/events' })],
  transformer: { input: superjson, output: superjson }
})

const server = setupServer(
  tRPCMsw.user.changePassword.mutation(() => {
    return
  })
)

beforeAll(() => server.listen())
afterEach(() => {
  server.resetHandlers()
  queryClient.clear()
  vi.unstubAllGlobals()
})
afterAll(() => server.close())

function PasswordRow() {
  const { item, overlay } = usePassword()
  return (
    <>
      {item.actions}
      {overlay}
    </>
  )
}

describe('Password settings item', () => {
  it('logs the user out after the password changes', async () => {
    vi.stubGlobal('location', { ...window.location, assign: vi.fn() })
    const { store } = await createStore()
    store.dispatch(setUserDetails(userDetails))
    const { component } = await createTestComponent(
      <TRPCProvider waitForClientRestored={false}>
        <PasswordRow />
      </TRPCProvider>,
      { store }
    )

    component.find('#btnChangePassword').hostNodes().simulate('click')
    component
      .find('input#currentPassword')
      .simulate('change', { target: { value: 'OldPassword123' } })
    component
      .find('input#newPassword')
      .simulate('change', { target: { value: 'NewPassword123' } })
    component
      .find('input#confirmPassword')
      .simulate('change', { target: { value: 'NewPassword123' } })
    component.find('button#confirm-button').simulate('click')

    await vi.waitFor(() =>
      expect(window.location.assign).toHaveBeenCalledWith(
        '/login?lang=en&reason=password-changed'
      )
    )
  })
})

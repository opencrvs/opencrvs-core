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
import { gql } from '@apollo/client'
import { vi } from 'vitest'
import { waitFor } from '@testing-library/react'
import { createStore } from '@client/store'
import { createTestComponent, userDetails } from '@client/tests/util'
import { getStorageUserDetailsSuccess } from '@client/profile/profileActions'
import { Password } from '@client/views/Settings/items/Password'

// The same mutation as in PasswordChangeModal, so that the mock matches it
const changePasswordMutation = gql`
  mutation changePassword(
    $userId: String!
    $existingPassword: String!
    $password: String!
  ) {
    changePassword(
      userId: $userId
      existingPassword: $existingPassword
      password: $password
    )
  }
`

const graphqlMocks = [
  {
    request: {
      query: changePasswordMutation,
      variables: {
        userId: userDetails.userMgntUserID,
        existingPassword: 'OldPassword123',
        password: 'NewPassword123'
      }
    },
    result: { data: { changePassword: 'true' } }
  }
]

describe('Password settings item', () => {
  it('logs the user out after the password changes', async () => {
    const originalLocation = window.location
    vi.stubGlobal('location', { ...originalLocation, assign: vi.fn() })
    const { store } = createStore()
    store.dispatch(getStorageUserDetailsSuccess(JSON.stringify(userDetails)))
    const { component } = await createTestComponent(<Password />, {
      store,
      graphqlMocks
    })

    component.find('#BtnChangePassword').hostNodes().first().simulate('click')
    component
      .find('input#CurrentPassword')
      .simulate('change', { target: { value: 'OldPassword123' } })
    component
      .find('input#NewPassword')
      .simulate('change', { target: { value: 'NewPassword123' } })
    component
      .find('input#ConfirmPassword')
      .simulate('change', { target: { value: 'NewPassword123' } })
    component.find('button#confirm-button').simulate('click')

    await waitFor(() =>
      expect(window.location.assign).toHaveBeenCalledWith(
        `${window.config.LOGIN_URL}?lang=en`
      )
    )
    window.location = originalLocation as string & Location
  })
})

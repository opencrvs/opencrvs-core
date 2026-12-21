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
import { ReactWrapper } from 'enzyme'
import { StepOneContainer } from '@login/views/StepOne/StepOneContainer'
import { createTestComponent, createTestApp } from '@login/tests/util'
import { applicationConfigLoadedAction } from '@login/login/actions'
import { STEP_ONE } from '@login/navigation/routes'

describe('Login app step one', () => {
  describe('Step One Container', () => {
    let component: ReactWrapper

    beforeEach(() => {
      ;({ component } = createTestComponent(<StepOneContainer />, {
        initialEntries: [STEP_ONE],
        path: STEP_ONE
      }))
    })
    it('renders successfully', () => {
      expect(component.find('form#STEP_ONE')).toHaveLength(1)
    })

    it('does not show the password change message', () => {
      expect(
        component.find('#password-changed-toast').hostNodes()
      ).toHaveLength(0)
    })
  })

  describe('After the client logs out the user because the password changed', () => {
    it('shows the password change message', () => {
      const { component } = createTestComponent(<StepOneContainer />, {
        initialEntries: [`${STEP_ONE}?reason=password-changed`],
        path: STEP_ONE
      })

      expect(component.find('#password-changed-toast').hostNodes().text()).toBe(
        'Your password changed. Log in with your new password.'
      )
    })
  })

  describe('After the client logs out the user because the office is inactive', () => {
    it('shows the office inactive message', () => {
      const { component } = createTestComponent(<StepOneContainer />, {
        initialEntries: [`${STEP_ONE}?reason=office-inactive`],
        path: STEP_ONE
      })

      expect(component.find('#office-inactive-toast').hostNodes().text()).toBe(
        'Your assigned office has been made inactive. Please contact your administrator to be reassigned'
      )
    })
  })

  describe('Step One Form', () => {
    let component: ReactWrapper

    beforeEach(async () => {
      const testApp = await createTestApp()
      component = testApp.app
      testApp.store.dispatch(
        applicationConfigLoadedAction({
          config: {
            APPLICATION_NAME: 'Dummy App',
            COUNTRY: 'dum',
            COUNTRY_LOGO: {
              fileName: 'dummy-file-name',
              file: 'dummy-logo'
            },
            USER_NOTIFICATION_DELIVERY_METHOD: 'sms',
            INFORMANT_NOTIFICATION_DELIVERY_METHOD: 'sms'
          }
        })
      )
      component.update()
    })
    it('loads country logo properly', () => {
      expect(component.find('img').prop('src')).toBe('dummy-logo')
    })
  })
})

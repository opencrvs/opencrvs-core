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
import { expect, test } from '@playwright/test'
import { createClient } from '@opencrvs/toolkit/api'
import { faker } from '@faker-js/faker'
import {
  AUTH_URL,
  CREDENTIALS,
  GATEWAY_HOST,
  LOGIN_URL
} from '@e2e/support/constants'
import {
  ensureLoginPageReady,
  getToken,
  NEW_USER_PASSWORD
} from '@e2e/support/helpers'
import { getIdByName, getLocations } from '@e2e/support/birth/helpers'
import { loginAsNewUser } from '@e2e/support/team/helpers'

test('A deactivated user loses an active session within 10 minutes', async ({
  page
}) => {
  const name = {
    firstname: faker.person.firstName(),
    surname: faker.person.lastName()
  }
  const username = `${name.firstname[0]}.${name.surname}`.toLowerCase()

  const adminToken = await getToken(CREDENTIALS.NATIONAL_SYSTEM_ADMIN)
  const admin = createClient(GATEWAY_HOST + '/events', `Bearer ${adminToken}`)

  let userId = ''

  await test.step('Create and activate a new user through API', async () => {
    const offices = await getLocations('CRVS_OFFICE', adminToken)
    const user = await admin.user.create.mutate({
      name,
      role: 'COMMUNITY_LEADER',
      primaryOfficeId: getIdByName(offices, 'Quanza Village Office'),
      mobile: `07${faker.string.numeric(8)}`,
      email: faker.internet.email(),
      fullHonorificName: `${name.firstname} ${name.surname}`,
      device: 'web',
      data: {}
    })
    userId = user.id

    const response = await fetch(`${AUTH_URL}/authenticate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: 'test' })
    })
    const { token } = await response.json()
    await createClient(
      GATEWAY_HOST + '/events',
      `Bearer ${token}`
    ).user.activate.mutate({
      userId,
      password: NEW_USER_PASSWORD,
      securityQNAs: [
        { questionKey: 'HOME_TOWN', answer: 'Chittagong' },
        { questionKey: 'FIRST_SCHOOL', answer: 'Quanza' },
        { questionKey: 'FAVORITE_COLOR', answer: 'Blue' }
      ]
    })
  })

  await test.step('The user logs in', async () => {
    await page.clock.install()
    await loginAsNewUser(page, { username, password: NEW_USER_PASSWORD })
  })

  await test.step('An admin deactivates the user', async () => {
    await admin.user.update.mutate({ id: userId, status: 'deactivated' })
  })

  await test.step('After 10 minutes, the app sends the user to the login page', async () => {
    await page.clock.fastForward('10:01')
    await page.waitForURL((url) => url.origin === LOGIN_URL)
  })

  await test.step('Login shows that the user is deactivated', async () => {
    await ensureLoginPageReady(page)
    await page.fill('#username', username)
    await page.fill('#password', NEW_USER_PASSWORD)
    await page.click('#login-mobile-submit')
    await expect(page.getByText('User is currently deactivated')).toBeVisible()
  })
})

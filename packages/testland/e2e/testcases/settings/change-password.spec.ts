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
import {
  CLIENT_URL,
  CREDENTIALS,
  GATEWAY_HOST,
  LOGIN_URL
} from '@e2e/support/constants'
import {
  createPIN,
  getToken,
  getAuthTokens,
  NEW_USER_PASSWORD,
  waitForAuthenticatedLanding
} from '@e2e/support/helpers'
import { createClient } from '@opencrvs/toolkit/api'
import { faker } from '@faker-js/faker'
import { getIdByName, getLocations } from '@e2e/support/birth/helpers'
import {
  activateUserViaApi,
  getExpectedUsername
} from '@e2e/support/test-data/api-actions'

test('Changing the password from settings logs the user out', async ({
  browser
}) => {
  // The test changes the password, so it uses its own user. The seeded users
  // are shared with the tests that run in parallel.
  const page = await browser.newPage()

  const name = {
    firstname: faker.person.firstName(),
    surname: faker.person.lastName()
  }
  const username = getExpectedUsername(name)
  const changedPassword = 'Changed2Password'

  await test.step('Create a new user through API', async () => {
    const token = await getToken(CREDENTIALS.NATIONAL_SYSTEM_ADMIN)
    const client = createClient(GATEWAY_HOST + '/events', `Bearer ${token}`)

    const offices = await getLocations('CRVS_OFFICE', token)
    const quanzaVillageOfficeId = getIdByName(offices, 'Quanza Village Office')

    await client.user.create.mutate({
      name,
      role: 'COMMUNITY_LEADER',
      primaryOfficeId: quanzaVillageOfficeId,
      mobile: `07${faker.string.numeric(8)}`,
      email: faker.internet.email(),
      fullHonorificName: `${name.firstname} ${name.surname}`,
      device: 'web',
      data: {}
    })
  })

  await test.step('Complete account setup for the new user (via API)', async () => {
    await activateUserViaApi(username)
  })

  await test.step('Log in to the client as the new user', async () => {
    const { refreshToken } = await getAuthTokens(username, NEW_USER_PASSWORD)
    expect(refreshToken).toBeDefined()

    await waitForAuthenticatedLanding(page, refreshToken)
    await createPIN(page)
    await page.goto(CLIENT_URL)
  })

  await test.step('Change the password from settings', async () => {
    await page.getByRole('button', { name: 'Profile' }).click()
    await page
      .locator('#ProfileMenu-Dropdown-Content')
      .waitFor({ state: 'visible' })
    await page.locator('li').filter({ hasText: 'Settings' }).click()

    await page.locator('#btnChangePassword').first().click()
    await page.locator('input#currentPassword').fill(NEW_USER_PASSWORD)
    await page.locator('input#newPassword').fill(changedPassword)
    await page.locator('input#confirmPassword').fill(changedPassword)
    await page.locator('#confirm-button').click()
  })

  await test.step('The login page opens and shows that the password changed', async () => {
    await page.waitForURL(
      (url) =>
        url.origin === new URL(LOGIN_URL).origin &&
        url.searchParams.get('reason') === 'password-changed'
    )

    await expect(page.locator('#password-changed-toast')).toContainText(
      'Your password changed. Log in with your new password.'
    )
  })

  await test.step('The client does not open without a new login', async () => {
    await page.goto(CLIENT_URL)

    await page.waitForURL((url) => url.origin === new URL(LOGIN_URL).origin)
  })

  await test.step('The new password works', async () => {
    const { refreshToken } = await getAuthTokens(username, changedPassword)

    expect(refreshToken).toBeDefined()
  })

  await page.close()
})

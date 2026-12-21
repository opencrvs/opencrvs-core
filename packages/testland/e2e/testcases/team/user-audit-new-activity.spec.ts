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
import { v4 as uuidv4 } from 'uuid'
import { expect, test } from '@playwright/test'
import { createClient } from '@opencrvs/toolkit/api'
import { getTokenPayload } from '@opencrvs/toolkit/authentication'
import { CLIENT_URL, CREDENTIALS, GATEWAY_HOST } from '@e2e/support/constants'
import { getToken, login } from '@e2e/support/helpers'

test('User audit history shows new activity without a reload', async ({
  page
}) => {
  const officerToken = await getToken(CREDENTIALS.REGISTRATION_OFFICER)
  const officerId = getTokenPayload(officerToken).sub
  const officer = createClient(
    GATEWAY_HOST + '/events',
    `Bearer ${officerToken}`
  )
  const history = page.locator('#user-audit-list')

  async function createEvent() {
    const event = await officer.event.create.mutate({
      type: 'birth',
      transactionId: uuidv4()
    })
    return event.trackingId
  }

  await test.step("Admin opens the officer's user audit page with a clock one minute behind", async () => {
    const trackingId = await createEvent()
    await page.clock.install({ time: Date.now() - 60_000 })
    await login(page, CREDENTIALS.NATIONAL_SYSTEM_ADMIN)
    await page.goto(`${CLIENT_URL}/settings/users/${officerId}/view`)
    await expect(history.getByText(trackingId)).toBeVisible({
      timeout: 30_000
    })
  })

  await test.step('Officer creates a record while the page is open', async () => {
    const trackingId = await createEvent()
    await page.clock.fastForward('00:20')
    await expect(history.getByText(trackingId)).toBeVisible()
  })
})

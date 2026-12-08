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
import { CLIENT_URL, CREDENTIALS, GATEWAY_HOST } from '@e2e/support/constants'
import { getToken, login } from '@e2e/support/helpers'

test('User audit history shows new activity when the browser clock is behind the server', async ({
  page
}) => {
  const officerToken = await getToken(CREDENTIALS.REGISTRATION_OFFICER)
  const officerId = JSON.parse(
    Buffer.from(officerToken.split('.')[1], 'base64').toString()
  ).sub
  let trackingId = ''

  await test.step('Officer creates a record', async () => {
    const client = createClient(
      GATEWAY_HOST + '/events',
      `Bearer ${officerToken}`
    )
    const event = await client.event.create.mutate({
      type: 'birth',
      transactionId: uuidv4()
    })
    trackingId = event.trackingId
  })

  await test.step("Admin opens the officer's user audit page with a clock one minute behind", async () => {
    await page.clock.install({ time: Date.now() - 60_000 })
    await login(page, CREDENTIALS.NATIONAL_SYSTEM_ADMIN)
    await page.goto(`${CLIENT_URL}/settings/users/${officerId}/view`)
    await expect(page.locator('#user-audit-list #row_0')).toBeVisible()
    await expect(
      page.locator('#user-audit-list').getByText(trackingId)
    ).toBeVisible()
  })
})

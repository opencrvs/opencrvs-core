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
import { faker } from '@faker-js/faker'
import { getToken, login } from '@e2e/support/helpers'
import {
  createDeclaration,
  getChildNameFromRecord
} from '@e2e/support/test-data/birth-declaration-with-father-brother'
import { CREDENTIALS } from '@e2e/support/constants'

test('Quick search ignores leading and trailing spaces', async ({ page }) => {
  const token = await getToken(CREDENTIALS.REGISTRAR)
  const record = await createDeclaration(
    token,
    { 'informant.email': faker.internet.email() },
    'REGISTER',
    'HEALTH_FACILITY'
  )
  const childName = getChildNameFromRecord(record)

  const terms = [
    `${record.trackingId} `,
    ` ${record.trackingId}`,
    `${record.declaration['informant.nid']} `,
    `${record.declaration['informant.phoneNo']} `,
    `${record.declaration['informant.email']} `
  ]

  await login(page)

  for (const term of terms) {
    await test.step(`Search for "${term}"`, async () => {
      await page.locator('#searchText').fill(term)
      await page.locator('#searchIconButton').click()
      await expect(page.getByText(childName)).toBeVisible()
    })
  }
})

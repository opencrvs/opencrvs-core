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
import {
  goToSection,
  login,
  triggerDeclarationAction
} from '@e2e/support/helpers'
import { CREDENTIALS } from '@e2e/support/constants'
import { REQUIRED_VALIDATION_ERROR } from '@e2e/support/birth/helpers'

test('Hospital Official notifies a death with only the first name of the deceased', async ({
  page
}) => {
  const firstname = faker.person.firstName('male')

  await test.step('Start a death notification and fill only the first name', async () => {
    await login(page, CREDENTIALS.HOSPITAL_OFFICIAL)

    await page.click('#header-new-event')
    await page.getByLabel('Death').click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()

    await page.locator('#firstname').fill(firstname)
    await goToSection(page, 'review')
  })

  await test.step('Review page does not require the surname', async () => {
    const name = page.getByTestId('deceased.name-value')

    await expect(name).not.toContainText(REQUIRED_VALIDATION_ERROR)
    await expect(name).toContainText(firstname)
  })

  await test.step('Notify the death', async () => {
    await triggerDeclarationAction(page, 'Notify')
    await expect(page.getByText('Farajaland CRS')).toBeVisible()
  })
})

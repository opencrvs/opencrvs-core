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
  continueForm,
  goToSection,
  login,
  triggerDeclarationAction
} from '@e2e/support/helpers'
import { CREDENTIALS } from '@e2e/support/constants'
import { fillDate, REQUIRED_VALIDATION_ERROR } from '@e2e/support/birth/helpers'

const INVALID_DATE_ERROR = 'Must be a valid date'

test('Hospital Official notifies a partial death after correcting an invalid date of death', async ({
  page
}) => {
  const firstname = faker.person.firstName('male')
  const year = new Date().getFullYear()

  await test.step('Start a death notification with only the first name of the deceased', async () => {
    await login(page, CREDENTIALS.HOSPITAL_OFFICIAL)

    await page.click('#header-new-event')
    await page.getByLabel('Death').click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()

    await page.locator('#firstname').fill(firstname)
    await continueForm(page)
  })

  await test.step('Fill a date of death in the future', async () => {
    await fillDate(page, { dd: '01', mm: '01', yyyy: String(year + 1) })
    await goToSection(page, 'review')
  })

  await test.step('Review page shows the date error, but does not require the surname', async () => {
    const name = page.getByTestId('deceased.name-value')
    await expect(name).not.toContainText(REQUIRED_VALIDATION_ERROR)
    await expect(name).toContainText(firstname)

    await expect(page.getByTestId('eventDetails.date-value')).toContainText(
      INVALID_DATE_ERROR
    )
  })

  await test.step('Notify is disabled while the date of death is invalid', async () => {
    await page.getByRole('button', { name: 'Action', exact: true }).click()

    // Disabled dropdown items are marked with tabindex="-1", `disabled` on an <li> has no ARIA semantics
    await expect(
      page
        .locator('#action-Dropdown-Content li')
        .filter({ hasText: /^Notify$/ })
    ).toHaveAttribute('tabindex', '-1')

    await page.keyboard.press('Escape')
  })

  await test.step('Correct the date of death and notify', async () => {
    await page.getByTestId('change-button-eventDetails.date').click()
    await fillDate(page, { dd: '01', mm: '01', yyyy: String(year - 1) })
    await page.getByRole('button', { name: 'Go to review' }).click()

    await expect(page.getByTestId('eventDetails.date-value')).not.toContainText(
      INVALID_DATE_ERROR
    )

    await triggerDeclarationAction(page, 'Notify')
    await expect(page.getByText('Farajaland CRS')).toBeVisible()
  })
})
